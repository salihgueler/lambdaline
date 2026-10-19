/**
 * Ship a new build: upload the zip, create a revision, then route traffic.
 *   first run: creates the web function with a HomeRegion "dev" endpoint
 *              (auto-deploys every revision) and a MultiRegion "global" endpoint.
 *   later:     the dev endpoint picks the revision up by itself; the global
 *              endpoint moves only when you pass CANARY=<percent> or PROMOTE=1.
 *
 *   npm run package
 *   AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import {
  CreateWebFunctionCommand,
  CreateWebFunctionEndpointCommand,
  CreateWebFunctionRevisionCommand,
  GetWebFunctionCommand,
  GetWebFunctionEndpointCommand,
  GetWebFunctionRevisionCommand,
  LambdaWebClient,
  UpdateWebFunctionEndpointCommand,
  type BuildConfig,
  type GetWebFunctionEndpointCommandOutput,
  type RevisionWeight,
  type ServiceConfig,
} from '@aws-sdk/client-lambda-web';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { isNotFound, loadConfig, poll, required } from './config.ts';

const cfg = await loadConfig();
const { name: functionName, homeRegion } = cfg;
const key = `${functionName}/function.zip`;
const version = gitVersion();
const canary = canaryPercent(process.env.CANARY);
const promote = process.env.PROMOTE === '1';

// 1. Upload the package. The bucket is versioned, so the revision can pin this exact upload.
const s3 = new S3Client({ region: homeRegion });
const upload = await s3.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: key, Body: await readFile('dist/function.zip') }));
const versionId = required(upload.VersionId, 'object version; is the bucket versioned? Run setup.ts');
console.log(`uploaded ${key} version ${versionId} (build ${version})`);

// 2. Describe the revision: what to run, and how to run it.
const buildConfig: BuildConfig = {
  codeConfig: { s3Object: { bucket: cfg.bucket, key, versionId } },
  runtimeConfig: { runtime: 'nodejs24.x' },
};
const serviceConfig: ServiceConfig = {
  executionRoleArn: cfg.roleArn,
  timeoutSeconds: 300,
  maxConcurrencyPerEnvironment: 96,
  environmentVariables: { TABLE_NAME: cfg.table, LAMBDALINE_VERSION: version, NODE_OPTIONS: '--enable-source-maps' },
  telemetryConfig: { loggingConfig: { applicationLogLevel: 'INFO', systemLogLevel: 'INFO' } },
};

// 3. Create the function on the first run, otherwise add a revision to it.
const lambdaWeb = new LambdaWebClient({ region: homeRegion });
let revisionId: string;
if (!(await functionExists())) {
  const created = await lambdaWeb.send(
    new CreateWebFunctionCommand({
      functionName,
      revisionConfig: { buildConfig, serviceConfig },
      endpointConfig: { endpointName: 'dev', endpointType: 'HomeRegion', authType: 'ApplicationManaged', autoDeploymentMode: 'LatestRevision' },
    }),
  );
  revisionId = required(created.revision?.revisionId, 'revision id');
  console.log(`created web function ${functionName}`);
} else {
  const created = await lambdaWeb.send(new CreateWebFunctionRevisionCommand({ functionName, buildConfig, serviceConfig }));
  revisionId = required(created.revisionId, 'revision id');
  console.log('created revision');
}

const revision = await poll(
  `revision ${revisionId}`,
  () => lambdaWeb.send(new GetWebFunctionRevisionCommand({ functionName, revisionId })),
  (r) => r.state === 'Active' || (r.state === 'Failed' ? `failed: ${r.stateReason} ${JSON.stringify(r.errors ?? [])}` : false),
);
console.log(`revision ${revisionId} is ${revision.state}`);

// 4. dev follows the latest revision on its own. Wait until it serves this one.
const dev = await settle('dev', [{ revisionId, weight: 100 }]);

// 5. The global endpoint serves every Region and only moves when asked.
let global = await getEndpoint('global');
if (!global) {
  await lambdaWeb.send(
    new CreateWebFunctionEndpointCommand({
      functionName,
      endpointName: 'global',
      endpointType: 'MultiRegion',
      regions: cfg.regions,
      authType: 'ApplicationManaged',
      revisionWeights: [{ revisionId, weight: 100 }],
    }),
  );
  console.log('created global endpoint');
  global = await settle('global', [{ revisionId, weight: 100 }]);
} else if (canary !== null || promote) {
  const current = [...(global.revisionWeights ?? [])].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]?.revisionId;
  const weights: RevisionWeight[] =
    canary !== null && current !== undefined && current !== revisionId
      ? [
          { revisionId: current, weight: 100 - canary },
          { revisionId, weight: canary },
        ]
      : [{ revisionId, weight: 100 }];
  await lambdaWeb.send(new UpdateWebFunctionEndpointCommand({ functionName, endpointName: 'global', revisionWeights: weights }));
  console.log(`global: ${weights.map((w) => `${w.weight}% ${w.revisionId}`).join(', ')}`);
  global = await settle('global', weights);
} else {
  console.log('global: unchanged (pass CANARY=<percent> or PROMOTE=1 to move it)');
}

console.log(`dev:    https://${dev.domainName}`);
console.log(`global: https://${global.domainName}`);
for (const [region, endpoint] of Object.entries(global.regionalEndpoints ?? {})) {
  console.log(`  ${region} ${endpoint.state} ${endpoint.updateStatus ?? ''}`);
}

async function functionExists(): Promise<boolean> {
  try {
    await lambdaWeb.send(new GetWebFunctionCommand({ functionName }));
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

async function getEndpoint(endpointName: string): Promise<GetWebFunctionEndpointCommandOutput | null> {
  try {
    return await lambdaWeb.send(new GetWebFunctionEndpointCommand({ functionName, endpointName }));
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Wait until an endpoint is active, done updating, and routes the given weights. */
function settle(endpointName: string, weights: RevisionWeight[]): Promise<GetWebFunctionEndpointCommandOutput> {
  const want = weights.map((w) => `${w.revisionId}=${w.weight}`).sort().join(',');
  return poll(
    `endpoint ${endpointName}`,
    () => lambdaWeb.send(new GetWebFunctionEndpointCommand({ functionName, endpointName })),
    (e) => {
      if (e.state === 'Failed' || e.updateStatus === 'Failed') return `failed: ${e.stateReason ?? ''} ${e.updateStatusReason ?? ''}`;
      const routed = (e.revisionWeights ?? []).map((w) => `${w.revisionId}=${w.weight}`).sort().join(',');
      return e.state === 'Active' && e.updateStatus !== 'InProgress' && routed === want;
    },
  );
}

function gitVersion(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return String(Math.floor(Date.now() / 1000));
  }
}

function canaryPercent(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const percent = Number(value);
  if (!Number.isInteger(percent) || percent < 1 || percent > 99) throw new Error('CANARY must be a whole percent from 1 to 99');
  return percent;
}
