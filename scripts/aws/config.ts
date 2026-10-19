/**
 * Names, Regions and small helpers shared by setup.ts, deploy.ts and teardown.ts.
 * Every value can be overridden with an environment variable; see the README.
 * Importing this file has no side effects, so the tests can use its helpers.
 */
import { join } from 'node:path';
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import type { RevisionWeight } from '@aws-sdk/client-lambda-web';

export interface Config {
  homeRegion: string;
  /** Regions that get a table replica, besides the home Region. */
  replicas: string[];
  /** Regions the global endpoint serves from. */
  regions: string[];
  name: string;
  table: string;
  account: string;
  bucket: string;
  role: string;
  roleArn: string;
}

/** The repository root, so the scripts work from any working directory. */
export const ROOT = join(import.meta.dirname, '..', '..');

/** Split "us-east-1 ap-northeast-1" or "us-east-1,ap-northeast-1" into Regions. */
export function list(value: string): string[] {
  return value.split(/[\s,]+/).filter((r) => r.length > 0);
}

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value !== undefined && value !== '' ? value : fallback;
}

export async function loadConfig(): Promise<Config> {
  if (!process.env.AWS_PROFILE) throw new Error('set AWS_PROFILE to the AWS CLI profile you want to use');
  const homeRegion = env('HOME_REGION', 'eu-west-1');
  const replicas = list(env('REPLICAS', 'us-east-1 ap-northeast-1'));
  const regions = list(env('REGIONS', [homeRegion, ...replicas].join(' ')));
  // The AWS resources keep their original "ghostline" names: renaming the
  // function would mean a new global endpoint URL.
  const name = env('FUNCTION_NAME', 'ghostline');
  const table = env('TABLE_NAME', 'ghostline-runs');
  const identity = await new STSClient({ region: homeRegion }).send(new GetCallerIdentityCommand({}));
  const account = required(identity.Account, 'account id');
  const role = `${name}-web-role`;
  return {
    homeRegion,
    replicas,
    regions,
    name,
    table,
    account,
    bucket: env('CODE_BUCKET', `${name}-code-${account}-${homeRegion}`),
    role,
    roleArn: `arn:aws:iam::${account}:role/${role}`,
  };
}

export function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`AWS returned no ${what}`);
  return value;
}

/** True for the "it doesn't exist" error of any of the AWS services these scripts call. */
export function isNotFound(err: unknown): boolean {
  return (
    err instanceof Error &&
    ['ResourceNotFoundException', 'NoSuchEntityException', 'NotFound', 'NoSuchBucket'].includes(err.name)
  );
}

/** Run an AWS call and return null if the resource doesn't exist. Other errors still throw. */
export async function orNull<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Call `read` until `check` says the result is done, or throw after `timeoutMs`.
 * `check` returns true when done, false to keep waiting, or a string to fail with.
 */
export async function poll<T>(
  what: string,
  read: () => Promise<T>,
  check: (value: T) => boolean | string,
  { intervalMs = 5_000, timeoutMs = 10 * 60_000 } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    const verdict = check(value);
    if (verdict === true) return value;
    if (typeof verdict === 'string') throw new Error(`${what}: ${verdict}`);
    if (Date.now() > deadline) throw new Error(`${what} did not settle within ${timeoutMs / 1000} s`);
    await sleep(intervalMs);
  }
}

/** What to do with the global endpoint, from the CANARY and PROMOTE variables. */
export type GlobalMove = { kind: 'stay' } | { kind: 'promote' } | { kind: 'canary'; percent: number };

export function globalMove(canary: string | undefined, promote: string | undefined): GlobalMove {
  const wantsCanary = canary !== undefined && canary !== '';
  const wantsPromote = promote !== undefined && promote !== '';
  if (wantsCanary && wantsPromote) throw new Error('set CANARY or PROMOTE, not both');
  if (wantsPromote) {
    if (promote !== '1') throw new Error('PROMOTE must be 1');
    return { kind: 'promote' };
  }
  if (!wantsCanary) return { kind: 'stay' };
  const percent = Number(canary);
  if (!Number.isInteger(percent) || percent < 1 || percent > 99) throw new Error('CANARY must be a whole percent from 1 to 99');
  return { kind: 'canary', percent };
}

/** The global endpoint's new weights. A canary splits with whichever revision serves the most traffic now. */
export function nextWeights(current: RevisionWeight[], revisionId: string, move: GlobalMove): RevisionWeight[] {
  if (move.kind !== 'canary') return [{ revisionId, weight: 100 }];
  const serving = [...current].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]?.revisionId;
  if (serving === undefined || serving === revisionId) {
    throw new Error(`can't canary ${revisionId}: the global endpoint has no other revision to split traffic with`);
  }
  return [
    { revisionId: serving, weight: 100 - move.percent },
    { revisionId, weight: move.percent },
  ];
}
