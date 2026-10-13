/** Storage for verified runs. One best run per player per daily circuit. */

export interface StoredRun {
  date: string;
  playerId: string;
  name: string;
  ticks: number;
  lapTicks: number[];
  inputs: string;
  region: string;
  createdAt: number;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  ticks: number;
  region: string;
  createdAt: number;
}

export interface RunStore {
  readonly kind: string;
  /** Write the run only if it beats the player's stored best. Returns true if written. */
  putIfFaster(run: StoredRun): Promise<boolean>;
  getRun(date: string, playerId: string): Promise<StoredRun | null>;
  top(date: string, limit: number): Promise<LeaderboardEntry[]>;
  /** 1-based rank a run of `ticks` would hold. */
  rankOf(date: string, ticks: number): Promise<number>;
}

/** Local development store. Lives in process memory, so it resets on restart. */
export class MemoryStore implements RunStore {
  readonly kind = 'memory';
  private readonly runs = new Map<string, StoredRun>();

  async putIfFaster(run: StoredRun): Promise<boolean> {
    const key = `${run.date}|${run.playerId}`;
    const current = this.runs.get(key);
    if (current && current.ticks <= run.ticks) return false;
    this.runs.set(key, run);
    return true;
  }

  async getRun(date: string, playerId: string): Promise<StoredRun | null> {
    return this.runs.get(`${date}|${playerId}`) ?? null;
  }

  async top(date: string, limit: number): Promise<LeaderboardEntry[]> {
    return [...this.runs.values()]
      .filter((r) => r.date === date)
      .sort((a, b) => a.ticks - b.ticks || a.createdAt - b.createdAt)
      .slice(0, limit)
      .map(({ playerId, name, ticks, region, createdAt }) => ({ playerId, name, ticks, region, createdAt }));
  }

  async rankOf(date: string, ticks: number): Promise<number> {
    let better = 0;
    for (const r of this.runs.values()) if (r.date === date && r.ticks < ticks) better++;
    return better + 1;
  }
}
