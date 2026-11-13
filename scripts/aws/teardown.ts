/**
 * Remove everything setup.ts and deploy.ts created. Asks before deleting.
 *
 *   AWS_PROFILE=<your-profile> npx tsx scripts/aws/teardown.ts
 */
import { createInterface } from 'node:readline/promises';
import {
  DeleteTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  UpdateTableCommand,
  waitUntilTableNotExists,
  type DescribeTableCommandOutput,
} from '@aws-sdk/client-dynamodb';
import { DeleteRoleCommand, DeleteRolePolicyCommand, IAMClient } from '@aws-sdk/client-iam';
import {
  DeleteWebFunctionCommand,
  DeleteWebFunctionEndpointCommand,
  LambdaWebClient,
  ListWebFunctionEndpointsCommand,
  waitUntilWebFunctionDeleted,
  waitUntilWebFunctionEndpointDeleted,
} from '@aws-sdk/client-lambda-web';
import { DeleteBucketCommand, DeleteObjectsCommand, ListObjectVersionsCommand, S3Client, type ObjectIdentifier } from '@aws-sdk/client-s3';
import { isNotFound, loadConfig, orNull, poll, protectedReason } from './config.ts';

const cfg = await loadConfig();
const { name: functionName, homeRegion, table, bucket, role } = cfg;
const lambdaWeb = new LambdaWebClient({ region: homeRegion });

// Never touch the live game, even if the environment points here by mistake.
const endpoints = await orNull(() => lambdaWeb.send(new ListWebFunctionEndpointsCommand({ functionName })));
const domains = (endpoints?.endpoints ?? []).map((e) => e.domainName ?? '');
const refusal = protectedReason(cfg, domains);
if (refusal !== null) {
  console.error(`refusing to tear down: ${refusal}. Set FUNCTION_NAME to the copy you want removed.`);
  process.exit(1);
}

console.log(`This deletes web function ${functionName}, table ${table} (all replicas, all runs), bucket ${bucket} and role ${role} in account ${cfg.account}.`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const answer = (await rl.question('Type the function name to confirm: ')).trim();
rl.close();
if (answer !== functionName) {
  console.log('aborted');
  process.exit(1);
}

/** Run a delete and treat "already gone" as success. */
async function gone(what: string, del: () => Promise<unknown>): Promise<boolean> {
  if ((await orNull(del)) === null) return false;
  console.log(`deleted ${what}`);
  return true;
}

// Web function: endpoints first, then the function and its revisions.
for (const endpointName of ['global', 'dev']) {
  if (await gone(`endpoint ${endpointName}`, () => lambdaWeb.send(new DeleteWebFunctionEndpointCommand({ functionName, endpointName })))) {
    await waitUntilWebFunctionEndpointDeleted({ client: lambdaWeb, maxWaitTime: 600 }, { functionName, endpointName });
  }
}
if (await gone('function', () => lambdaWeb.send(new DeleteWebFunctionCommand({ functionName })))) {
  await waitUntilWebFunctionDeleted({ client: lambdaWeb, maxWaitTime: 600 }, { functionName });
}

// Table: one replica removal at a time, then the home table once it's idle.
const ddb = new DynamoDBClient({ region: homeRegion });
const describe = (): Promise<DescribeTableCommandOutput | null> => orNull(() => ddb.send(new DescribeTableCommand({ TableName: table })));
for (const region of cfg.replicas) {
  const current = await describe();
  if (!current?.Table?.Replicas?.some((r) => r.RegionName === region)) continue;
  await poll(`table ${table}`, describe, (d) => d?.Table?.TableStatus === 'ACTIVE', { intervalMs: 10_000, timeoutMs: 20 * 60_000 });
  await ddb.send(new UpdateTableCommand({ TableName: table, ReplicaUpdates: [{ Delete: { RegionName: region } }] }));
  console.log(`removing replica ${region}`);
  await poll(`replica ${region}`, describe, (d) => !d?.Table?.Replicas?.some((r) => r.RegionName === region), {
    intervalMs: 10_000,
    timeoutMs: 20 * 60_000,
  });
}
if (await describe()) {
  await poll(`table ${table}`, describe, (d) => d === null || d.Table?.TableStatus === 'ACTIVE', { intervalMs: 10_000, timeoutMs: 20 * 60_000 });
  if (await gone(`table ${table}`, () => ddb.send(new DeleteTableCommand({ TableName: table })))) {
    // DeleteTable returns while the table is still DELETING. Wait, so setup.ts can run straight after.
    await waitUntilTableNotExists({ client: ddb, maxWaitTime: 600 }, { TableName: table });
  }
}

// Bucket: delete every object version and delete marker, then the bucket.
const s3 = new S3Client({ region: homeRegion });
try {
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;
  for (;;) {
    const page = await s3.send(new ListObjectVersionsCommand({ Bucket: bucket, KeyMarker: keyMarker, VersionIdMarker: versionIdMarker }));
    const objects: ObjectIdentifier[] = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].map((v) => ({ Key: v.Key, VersionId: v.VersionId }));
    if (objects.length > 0) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects, Quiet: true } }));
    if (!page.IsTruncated) break;
    keyMarker = page.NextKeyMarker;
    versionIdMarker = page.NextVersionIdMarker;
  }
  await gone(`bucket ${bucket}`, () => s3.send(new DeleteBucketCommand({ Bucket: bucket })));
} catch (err) {
  if (!isNotFound(err)) throw err;
}

// Role: the inline policy has to go before the role.
const iam = new IAMClient({ region: 'us-east-1' });
await gone('role policy', () => iam.send(new DeleteRolePolicyCommand({ RoleName: role, PolicyName: `${functionName}-runtime` })));
await gone(`role ${role}`, () => iam.send(new DeleteRoleCommand({ RoleName: role })));

console.log(`Log groups /aws/lambda/web/${functionName}* are kept; delete them in CloudWatch if you want them gone.`);
