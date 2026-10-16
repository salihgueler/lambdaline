/** Storage for verified runs. One best run per player per circuit. */

export interface StoredRun {
  circuit: string;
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
  /** Change the driver tag on a stored best run. Returns true if the name changed. */
  rename(circuit: string, playerId: string, name: string): Promise<boolean>;
  getRun(circuit: string, playerId: string): Promise<StoredRun | null>;
  top(circuit: string, limit: number): Promise<LeaderboardEntry[]>;
  /** 1-based rank a run of `ticks` would hold. */
  rankOf(circuit: string, ticks: number): Promise<number>;
}

/** Local development store. Lives in process memory, so it resets on restart. */
export class MemoryStore implements RunStore {
  readonly kind = 'memory';
  private readonly runs = new Map<string, StoredRun>();

  async putIfFaster(run: StoredRun): Promise<boolean> {
    const key = `${run.circuit}|${run.playerId}`;
    const current = this.runs.get(key);
    if (current && current.ticks <= run.ticks) return false;
    this.runs.set(key, run);
    return true;
  }

  async rename(circuit: string, playerId: string, name: string): Promise<boolean> {
    const current = this.runs.get(`${circuit}|${playerId}`);
    if (!current || current.name === name) return false;
    current.name = name;
    return true;
  }

  async getRun(circuit: string, playerId: string): Promise<StoredRun | null> {
    return this.runs.get(`${circuit}|${playerId}`) ?? null;
  }

  async top(circuit: string, limit: number): Promise<LeaderboardEntry[]> {
    return [...this.runs.values()]
      .filter((r) => r.circuit === circuit)
      .sort((a, b) => a.ticks - b.ticks || a.createdAt - b.createdAt)
      .slice(0, limit)
      .map(({ playerId, name, ticks, region, createdAt }) => ({ playerId, name, ticks, region, createdAt }));
  }

  async rankOf(circuit: string, ticks: number): Promise<number> {
    let better = 0;
    for (const r of this.runs.values()) if (r.circuit === circuit && r.ticks < ticks) better++;
    return better + 1;
  }
}
