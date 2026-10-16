/**
 * Live leaderboard fan-out for Server-Sent Events.
 *
 * Every SSE connection that lands in this execution environment shares one
 * poller per circuit. With 64 viewers in one environment that is still one
 * DynamoDB query every two seconds, and the poller stops when the last viewer
 * leaves. Runs submitted in other environments or other Regions show up on
 * the next poll; runs submitted here are pushed at once.
 */
import type { LeaderboardEntry, RunStore } from './store.ts';

export interface LiveRunEvent {
  playerId: string;
  name: string;
  ticks: number;
  rank: number;
  region: string;
}

export type LiveEvent =
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'run'; run: LiveRunEvent };

type Listener = (event: LiveEvent) => void;

interface Channel {
  listeners: Set<Listener>;
  timer: ReturnType<typeof setInterval> | null;
  last: LeaderboardEntry[] | null;
  polling: boolean;
}

export class LiveHub {
  private readonly channels = new Map<string, Channel>();

  constructor(
    private readonly store: RunStore,
    private readonly decorate: (circuit: string, entries: LeaderboardEntry[]) => LeaderboardEntry[],
    private readonly intervalMs = 2000,
    private readonly size = 10,
  ) {}

  /** Number of SSE connections currently held by this environment. */
  get connections(): number {
    let n = 0;
    for (const c of this.channels.values()) n += c.listeners.size;
    return n;
  }

  subscribe(circuit: string, listener: Listener): () => void {
    let ch = this.channels.get(circuit);
    if (!ch) {
      ch = { listeners: new Set(), timer: null, last: null, polling: false };
      this.channels.set(circuit, ch);
    }
    ch.listeners.add(listener);
    if (ch.last) listener({ type: 'leaderboard', entries: ch.last });
    if (!ch.timer) {
      const channel = ch;
      channel.timer = setInterval(() => void this.poll(circuit, channel), this.intervalMs);
      void this.poll(circuit, channel);
    }
    return () => {
      const c = this.channels.get(circuit);
      if (!c) return;
      c.listeners.delete(listener);
      if (c.listeners.size === 0) {
        if (c.timer) clearInterval(c.timer);
        this.channels.delete(circuit);
      }
    };
  }

  /** Push a run accepted in this environment straight to local viewers. */
  publishRun(circuit: string, run: LiveRunEvent): void {
    const ch = this.channels.get(circuit);
    if (!ch) return;
    for (const l of ch.listeners) l({ type: 'run', run });
    void this.poll(circuit, ch);
  }

  /** Re-read a board now, for changes that are not a new run (a renamed driver). */
  refresh(circuit: string): void {
    const ch = this.channels.get(circuit);
    if (ch) void this.poll(circuit, ch);
  }

  private async poll(circuit: string, ch: Channel): Promise<void> {
    // One query in flight per channel, however many viewers there are.
    if (ch.polling) return;
    ch.polling = true;
    try {
      const entries = this.decorate(circuit, await this.store.top(circuit, this.size));
      const prev = ch.last;
      if (prev && sameBoard(prev, entries)) return;
      ch.last = entries;
      // Entries that are new or faster since the last poll came from somewhere
      // else (another environment or Region). Announce them on the ticker.
      if (prev) {
        const before = new Map(prev.map((e) => [e.playerId, e.ticks]));
        entries.forEach((e, i) => {
          const old = before.get(e.playerId);
          if (old === undefined || old > e.ticks) {
            const run: LiveRunEvent = { playerId: e.playerId, name: e.name, ticks: e.ticks, rank: i + 1, region: e.region };
            for (const l of ch.listeners) l({ type: 'run', run });
          }
        });
      }
      for (const l of ch.listeners) l({ type: 'leaderboard', entries });
    } catch (err) {
      console.error(JSON.stringify({ msg: 'live poll failed', circuit, error: String(err) }));
    } finally {
      ch.polling = false;
    }
  }
}

function sameBoard(a: LeaderboardEntry[], b: LeaderboardEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].playerId !== b[i].playerId || a[i].ticks !== b[i].ticks || a[i].name !== b[i].name) return false;
  }
  return true;
}
