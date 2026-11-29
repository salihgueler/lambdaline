/**
 * DynamoDB store. The table is a global table with replicas in every Region
 * the Web Function serves from, so each Region reads and writes its local
 * replica.
 *
 * Table:  pk (S) = board key ("pankow@v2"), sk (S) = entry id
 *         (player id + driver tag, or a bare player id for older entries)
 * Circuits are fixed, so all-time runs are kept and carry no expiresAt.
 * Daily boards ("pankow@v2@2026-10-22") carry one, and the table's TTL
 * deletes them a week after their day.
 * GSI:    byTime, pk (S) + ticks (N), projects name/region/createdAt/playerId
 */
import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { isBodyId, isCarId } from '../shared/cars.ts';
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
            sk: run.id,
            playerId: run.playerId,
            name: run.name,
            ticks: run.ticks,
            lapTicks: run.lapTicks,
            inputs: run.inputs,
            region: run.region,
            createdAt: run.createdAt,
            car: run.car,
            body: run.body,
            expiresAt: run.expiresAt,
          },
          // A slower run never overwrites the entry's best one, even if two
          // requests for the same entry race each other.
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

  async getRun(circuit: string, id: string): Promise<StoredRun | null> {
    const res = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: circuit, sk: id } }));
    const item = res.Item;
    if (!item) return null;
    return {
      circuit,
      id,
      playerId: String(item.playerId),
      name: String(item.name),
      ticks: Number(item.ticks),
      lapTicks: Array.isArray(item.lapTicks) ? item.lapTicks.map(Number) : [],
      inputs: String(item.inputs),
      region: String(item.region),
      createdAt: Number(item.createdAt),
      // Stored values are checked again on the way out, so a bad item never reaches a browser.
      car: isCarId(item.car) ? item.car : undefined,
      body: isBodyId(item.body) ? item.body : undefined,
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
    // Table keys are always projected into a GSI, so sk is here.
    return (res.Items ?? []).map((item) => ({
      id: String(item.sk),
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
