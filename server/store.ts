/** Storage for verified runs. One best run per board entry (player + driver tag). */
import type { BodyId, CarId } from '../shared/cars.ts';

export interface StoredRun {
  circuit: string;
  /** Board entry id, see shared/entry.ts. */
  id: string;
  /** The browser that drove it. */
  playerId: string;
  name: string;
  ticks: number;
  lapTicks: number[];
  inputs: string;
  region: string;
  createdAt: number;
  /** The car it was driven in. Paint only; older runs have none. */
  car?: CarId;
  /** The body shape. Looks only; runs from before bodies existed have none and show as arrows. */
  body?: BodyId;
  /** Epoch seconds when the table's TTL may delete it. Only daily entries have one. */
  expiresAt?: number;
}

export interface LeaderboardEntry {
  id: string;
  playerId: string;
  name: string;
  ticks: number;
  region: string;
  createdAt: number;
}

export interface RunStore {
  readonly kind: string;
  /** Write the run only if it beats the entry's stored best. Returns true if written. */
  putIfFaster(run: StoredRun): Promise<boolean>;
  getRun(circuit: string, id: string): Promise<StoredRun | null>;
  top(circuit: string, limit: number): Promise<LeaderboardEntry[]>;
  /** 1-based rank a run of `ticks` would hold. */
  rankOf(circuit: string, ticks: number): Promise<number>;
}

/** Local development store. Lives in process memory, so it resets on restart. */
export class MemoryStore implements RunStore {
  readonly kind = 'memory';
  private readonly runs = new Map<string, StoredRun>();

  async putIfFaster(run: StoredRun): Promise<boolean> {
    const key = `${run.circuit}|${run.id}`;
    const current = this.runs.get(key);
    if (current && current.ticks <= run.ticks) return false;
    this.runs.set(key, run);
    return true;
  }

  async getRun(circuit: string, id: string): Promise<StoredRun | null> {
    return this.runs.get(`${circuit}|${id}`) ?? null;
  }

  async top(circuit: string, limit: number): Promise<LeaderboardEntry[]> {
    return [...this.runs.values()]
      .filter((r) => r.circuit === circuit)
      .sort((a, b) => a.ticks - b.ticks || a.createdAt - b.createdAt)
      .slice(0, limit)
      .map(({ id, playerId, name, ticks, region, createdAt }) => ({ id, playerId, name, ticks, region, createdAt }));
  }

  async rankOf(circuit: string, ticks: number): Promise<number> {
    let better = 0;
    for (const r of this.runs.values()) if (r.circuit === circuit && r.ticks < ticks) better++;
    return better + 1;
  }
}
