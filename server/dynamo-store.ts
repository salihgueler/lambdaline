/**
 * DynamoDB store. The table is a global table with replicas in every Region
 * the Web Function serves from, so each Region reads and writes its local
 * replica.
 *
 * Table:  pk (S) = circuit date, sk (S) = player id
 * GSI:    byTime, pk (S) + ticks (N), projects name/region/createdAt/playerId
 */
import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { LeaderboardEntry, RunStore, StoredRun } from './store.ts';

const RETENTION_DAYS = 30;

export class DynamoStore implements RunStore {
  readonly kind = 'dynamodb';
  private readonly doc: DynamoDBDocumentClient;

  constructor(
    private readonly table: string,
    region: string,
  ) {
    this.doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async putIfFaster(run: StoredRun): Promise<boolean> {
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            pk: run.date,
            sk: run.playerId,
            playerId: run.playerId,
            name: run.name,
            ticks: run.ticks,
            lapTicks: run.lapTicks,
            inputs: run.inputs,
            region: run.region,
            createdAt: run.createdAt,
            expiresAt: Math.floor(Date.parse(`${run.date}T00:00:00Z`) / 1000) + RETENTION_DAYS * 86_400,
          },
          // A player's slower run never overwrites their best one, even if two
          // requests from the same player race each other.
          ConditionExpression: 'attribute_not_exists(sk) OR ticks > :t',
          ExpressionAttributeValues: { ':t': run.ticks },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }

  async getRun(date: string, playerId: string): Promise<StoredRun | null> {
    const res = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: date, sk: playerId } }));
    const item = res.Item;
    if (!item) return null;
    return {
      date,
      playerId,
      name: String(item.name),
      ticks: Number(item.ticks),
      lapTicks: Array.isArray(item.lapTicks) ? item.lapTicks.map(Number) : [],
      inputs: String(item.inputs),
      region: String(item.region),
      createdAt: Number(item.createdAt),
    };
  }

  async top(date: string, limit: number): Promise<LeaderboardEntry[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: 'byTime',
        KeyConditionExpression: 'pk = :d',
        ExpressionAttributeValues: { ':d': date },
        ScanIndexForward: true,
        Limit: limit,
      }),
    );
    return (res.Items ?? []).map((item) => ({
      playerId: String(item.playerId),
      name: String(item.name),
      ticks: Number(item.ticks),
      region: String(item.region),
      createdAt: Number(item.createdAt),
    }));
  }

  async rankOf(date: string, ticks: number): Promise<number> {
    let count = 0;
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: 'byTime',
          KeyConditionExpression: 'pk = :d AND ticks < :t',
          ExpressionAttributeValues: { ':d': date, ':t': ticks },
          Select: 'COUNT',
          ExclusiveStartKey: start,
        }),
      );
      count += res.Count ?? 0;
      start = res.LastEvaluatedKey;
    } while (start);
    return count + 1;
  }
}
