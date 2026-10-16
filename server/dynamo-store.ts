/**
 * DynamoDB store. The table is a global table with replicas in every Region
 * the Web Function serves from, so each Region reads and writes its local
 * replica.
 *
 * Table:  pk (S) = circuit id, sk (S) = player id
 * Circuits are fixed, so runs are kept: items carry no expiresAt.
 * GSI:    byTime, pk (S) + ticks (N), projects name/region/createdAt/playerId
 */
import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { LeaderboardEntry, RunStore, StoredRun } from './store.ts';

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
            pk: run.circuit,
            sk: run.playerId,
            playerId: run.playerId,
            name: run.name,
            ticks: run.ticks,
            lapTicks: run.lapTicks,
            inputs: run.inputs,
            region: run.region,
            createdAt: run.createdAt,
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

  async rename(circuit: string, playerId: string, name: string): Promise<boolean> {
    const run = await this.getRun(circuit, playerId);
    if (!run || run.name === name) return false;
    try {
      // PutItem, not UpdateItem, so the function's role needs no new permission.
      // The condition makes sure a faster run that landed in between is never
      // overwritten with this older copy.
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            pk: circuit,
            sk: playerId,
            playerId,
            name,
            ticks: run.ticks,
            lapTicks: run.lapTicks,
            inputs: run.inputs,
            region: run.region,
            createdAt: run.createdAt,
          },
          ConditionExpression: 'ticks = :t AND #n <> :n',
          ExpressionAttributeNames: { '#n': 'name' },
          ExpressionAttributeValues: { ':t': run.ticks, ':n': name },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }

  async getRun(circuit: string, playerId: string): Promise<StoredRun | null> {
    const res = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: circuit, sk: playerId } }));
    const item = res.Item;
    if (!item) return null;
    return {
      circuit,
      playerId,
      name: String(item.name),
      ticks: Number(item.ticks),
      lapTicks: Array.isArray(item.lapTicks) ? item.lapTicks.map(Number) : [],
      inputs: String(item.inputs),
      region: String(item.region),
      createdAt: Number(item.createdAt),
    };
  }

  async top(circuit: string, limit: number): Promise<LeaderboardEntry[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: 'byTime',
        KeyConditionExpression: 'pk = :d',
        ExpressionAttributeValues: { ':d': circuit },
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

  async rankOf(circuit: string, ticks: number): Promise<number> {
    let count = 0;
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: 'byTime',
          KeyConditionExpression: 'pk = :d AND ticks < :t',
          ExpressionAttributeValues: { ':d': circuit, ':t': ticks },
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
