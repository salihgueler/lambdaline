/**
 * One-time AWS setup for LambdaLine: execution role, versioned code bucket and
 * a DynamoDB global table in every Region the web function serves from.
 * Safe to re-run: every step skips what already exists.
 *
 *   AWS_PROFILE=<your-profile> npx tsx scripts/aws/setup.ts
 */
import {
  CreateTableCommand,
  DescribeTableCommand,
  DescribeTimeToLiveCommand,
  DynamoDBClient,
  UpdateTableCommand,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
  type DescribeTableCommandOutput,
} from '@aws-sdk/client-dynamodb';
import { CreateRoleCommand, GetRoleCommand, IAMClient, PutRolePolicyCommand, waitUntilRoleExists } from '@aws-sdk/client-iam';
import {
  BucketLocationConstraint,
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutBucketVersioningCommand,
  PutPublicAccessBlockCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { loadConfig, orNull, poll, type Config } from './config.ts';

const cfg = await loadConfig();
console.log(`account=${cfg.account} home=${cfg.homeRegion} replicas=[${cfg.replicas.join(' ')}] bucket=${cfg.bucket} table=${cfg.table}`);

await setupRole(cfg);
await setupBucket(cfg);
await setupTable(cfg);
console.log('setup done');

async function setupRole({ account, name, role, table }: Config): Promise<void> {
  const iam = new IAMClient({ region: 'us-east-1' });
  if (!(await orNull(() => iam.send(new GetRoleCommand({ RoleName: role }))))) {
    const trust = {
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
    };
    await iam.send(new CreateRoleCommand({ RoleName: role, AssumeRolePolicyDocument: JSON.stringify(trust) }));
    await waitUntilRoleExists({ client: iam, maxWaitTime: 60 }, { RoleName: role });
    console.log(`created role ${role}`);
  }
  // Logs for this function and read/write on the runs table. Nothing else.
  const policy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'Logs',
        Effect: 'Allow',
        Action: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: [
          `arn:aws:logs:*:${account}:log-group:/aws/lambda/web/${name}:*`,
          `arn:aws:logs:*:${account}:log-group:/aws/lambda/web/${name}.local:*`,
        ],
      },
      {
        Sid: 'Runs',
        Effect: 'Allow',
        Action: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'],
        Resource: [`arn:aws:dynamodb:*:${account}:table/${table}`, `arn:aws:dynamodb:*:${account}:table/${table}/index/byTime`],
      },
    ],
  };
  await iam.send(new PutRolePolicyCommand({ RoleName: role, PolicyName: `${name}-runtime`, PolicyDocument: JSON.stringify(policy) }));
  console.log('role policy ok');
}

function isLocationConstraint(region: string): region is BucketLocationConstraint {
  return Object.values(BucketLocationConstraint).some((known: string) => known === region);
}

async function setupBucket({ account, bucket, homeRegion, name }: Config): Promise<void> {
  const s3 = new S3Client({ region: homeRegion });
  if (!(await orNull(() => s3.send(new HeadBucketCommand({ Bucket: bucket }))))) {
    if (homeRegion === 'us-east-1') {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    } else {
      if (!isLocationConstraint(homeRegion)) throw new Error(`S3 doesn't know the Region ${homeRegion}`);
      await s3.send(new CreateBucketCommand({ Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: homeRegion } }));
    }
    console.log(`created bucket ${bucket}`);
  }
  await s3.send(
    new PutPublicAccessBlockCommand({
      Bucket: bucket,
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true },
    }),
  );
  // Versioning lets every revision pin the exact package it was created from.
  await s3.send(new PutBucketVersioningCommand({ Bucket: bucket, VersioningConfiguration: { Status: 'Enabled' } }));
  // Only Lambda may read the packages, and only for this function's revisions.
  const policy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'AllowLambdaWebFunctionCodeAccess',
        Effect: 'Allow',
        Principal: { Service: 'lambda.amazonaws.com' },
        Action: ['s3:GetObject', 's3:GetObjectVersion'],
        Resource: `arn:aws:s3:::${bucket}/*`,
        Condition: { ArnLike: { 'aws:SourceArn': `arn:aws:lambda:${homeRegion}:${account}:web-function/${name}/revision/*` } },
      },
    ],
  };
  await s3.send(new PutBucketPolicyCommand({ Bucket: bucket, Policy: JSON.stringify(policy) }));
  console.log('bucket ok');
}

async function setupTable({ homeRegion, replicas, table }: Config): Promise<void> {
  const ddb = new DynamoDBClient({ region: homeRegion });
  const describe = (): Promise<DescribeTableCommandOutput> => ddb.send(new DescribeTableCommand({ TableName: table }));

  const existing = await orNull(describe);
  if (existing?.Table?.TableStatus === 'DELETING') throw new Error(`table ${table} is still being deleted; run setup again in a minute`);
  if (!existing) {
    await ddb.send(
      new CreateTableCommand({
        TableName: table,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
          { AttributeName: 'ticks', AttributeType: 'N' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: 'byTime',
            KeySchema: [
              { AttributeName: 'pk', KeyType: 'HASH' },
              { AttributeName: 'ticks', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['playerId', 'name', 'region', 'createdAt'] },
          },
        ],
        StreamSpecification: { StreamEnabled: true, StreamViewType: 'NEW_AND_OLD_IMAGES' },
      }),
    );
    console.log(`creating table ${table}`);
    await waitUntilTableExists({ client: ddb, maxWaitTime: 300 }, { TableName: table });
    await ddb.send(new UpdateTimeToLiveCommand({ TableName: table, TimeToLiveSpecification: { Enabled: true, AttributeName: 'expiresAt' } }));
  }

  // A global table takes one replica change at a time. Right after a change the
  // table can report ACTIVE before the new replica is listed, so wait for every
  // replica we expect to be present as well as idle.
  const settled = (expected: string[]): Promise<DescribeTableCommandOutput> =>
    poll(
      `table ${table}`,
      describe,
      ({ Table }) => {
        const listed = Table?.Replicas ?? [];
        if (!expected.every((region) => listed.some((r) => r.RegionName === region))) return false;
        const states = [Table?.TableStatus, ...listed.map((r) => r.ReplicaStatus)];
        return !states.some((s) => s === 'CREATING' || s === 'UPDATING');
      },
      { intervalMs: 10_000, timeoutMs: 20 * 60_000 },
    );

  const present: string[] = [];
  for (const region of replicas) {
    const { Table } = await describe();
    if ((Table?.Replicas ?? []).some((r) => r.RegionName === region)) {
      present.push(region);
      continue;
    }
    await settled(present);
    await ddb.send(new UpdateTableCommand({ TableName: table, ReplicaUpdates: [{ Create: { RegionName: region } }] }));
    console.log(`adding replica ${region}`);
    present.push(region);
  }
  const { Table } = await settled(replicas);
  console.log(`table: ${[Table?.TableStatus, ...(Table?.Replicas ?? []).map((r) => `${r.RegionName}=${r.ReplicaStatus}`)].join(', ')}`);

  for (const region of replicas) {
    const replica = new DynamoDBClient({ region });
    const ttl = await replica.send(new DescribeTimeToLiveCommand({ TableName: table }));
    if (ttl.TimeToLiveDescription?.TimeToLiveStatus === 'DISABLED') {
      await replica.send(new UpdateTimeToLiveCommand({ TableName: table, TimeToLiveSpecification: { Enabled: true, AttributeName: 'expiresAt' } }));
      console.log(`ttl enabled in ${region}`);
    }
  }
}
