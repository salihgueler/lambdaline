/** Thin client for the LambdaLine API served by the Web Function. */
import { SIM_VERSION } from '../../shared/sim.ts';
import { nameKey } from '../../shared/entry.ts';

export interface CircuitInfo {
  id: string;
  number: number;
  name: string;
  short: string;
  blurb: string;
  length: number;
  pads: number;
  pacerTicks: number;
}

export interface Entry {
  /** Board entry id: one per player and driver tag. */
  id: string;
  playerId: string;
  name: string;
  ticks: number;
  region: string;
  createdAt: number;
}

export interface Ghost {
  id: string;
  playerId: string;
  name: string;
  ticks: number;
  lapTicks: number[];
  inputs: string;
  region: string;
  /** The car the run was driven in, when the client sent one. */
  car?: string;
  /** Its body shape, when the client sent one. */
  body?: string;
}

export interface SubmitResult {
  verified: boolean;
  reason?: string;
  ticks: number;
  lapTicks?: number[];
  personalBest?: boolean;
  entry?: string;
  rank?: number;
  /** The same run on today's board. */
  today?: { day: string; rank: number; personalBest: boolean };
  replayMs: number;
  replayedTicks: number;
  region: string;
  wallHits?: number;
  topSpeed?: number;
  desync?: boolean;
}

export type BuilderIdStatus = 'valid' | 'invalid' | 'unknown';

/** Which board: every run ever, or only today's (midnight to midnight, Malmö time). */
export type Period = 'all' | 'today';

export interface WhoAmI {
  region: string;
  version: string;
  store: string;
  environmentId: string;
  environmentAgeSeconds: number;
  requestsServed: number;
  liveConnections: number;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return (await res.json()) as T;
}

export const api = {
  circuits: () => getJson<{ circuits: CircuitInfo[]; region: string; builderIds?: boolean }>('/api/circuits'),
  async builderId(alias: string, signal?: AbortSignal): Promise<BuilderIdStatus> {
    const res = await fetch('/api/builder-id', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ alias }),
      signal,
    });
    if (!res.ok) return 'unknown';
    return ((await res.json()) as { status: BuilderIdStatus }).status;
  },
  leaderboard: (circuit: string, period: Period = 'all') =>
    getJson<{ entries: Entry[]; region: string; day: string; timeZone: string }>(`/api/leaderboard?circuit=${encodeURIComponent(circuit)}&period=${period}`),
  ghost: (circuit: string, entry: string, period: Period = 'all') =>
    getJson<Ghost>(`/api/ghost/${encodeURIComponent(circuit)}/${encodeURIComponent(entry)}?period=${period}`),
  async whoami(): Promise<WhoAmI & { rttMs: number }> {
    const t0 = performance.now();
    const w = await getJson<WhoAmI>('/api/whoami');
    return { ...w, rttMs: Math.round(performance.now() - t0) };
  },
  async submit(body: { circuit: string; playerId: string; name: string; inputs: string; claimedTicks: number; car?: string; body?: string }): Promise<SubmitResult> {
    const res = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, sim: SIM_VERSION }),
    });
    const data = (await res.json()) as SubmitResult & { error?: string };
    if (!res.ok && res.status !== 422) throw new Error(data.error ?? `submit failed (${res.status})`);
    return data;
  },
};

export interface LiveRun {
  id: string;
  playerId: string;
  name: string;
  ticks: number;
  rank: number;
  region: string;
}

/** Subscribe to the live leaderboard. EventSource reconnects by itself. */
export function live(
  circuit: string,
  period: Period,
  on: { board(entries: Entry[]): void; run(r: LiveRun): void; hello(region: string, connections: number): void; status(ok: boolean): void },
): () => void {
  const es = new EventSource(`/api/live?circuit=${encodeURIComponent(circuit)}&period=${period}`);
  es.addEventListener('hello', (e) => {
    const d = JSON.parse((e as MessageEvent).data) as { region: string; connections: number };
    on.hello(d.region, d.connections);
    on.status(true);
  });
  es.addEventListener('leaderboard', (e) => on.board((JSON.parse((e as MessageEvent).data) as { entries: Entry[] }).entries));
  es.addEventListener('run', (e) => on.run((JSON.parse((e as MessageEvent).data) as { run: LiveRun }).run));
  es.onerror = () => on.status(false);
  return () => es.close();
}

const ID_KEY = 'lambdaline.player';
const NAME_KEY = 'lambdaline.name';
const MUTE_KEY = 'lambdaline.muted';
const CIRCUIT_KEY = 'lambdaline.circuit';
const CAR_KEY = 'lambdaline.car';
const BODY_KEY = 'lambdaline.body';
// Keys from before the rename, read once so a returning player keeps their id and tag.
const OLD_PREFIX = 'ghostline.';

function migrated(key: string): string | null {
  const v = localStorage.getItem(key);
  if (v !== null) return v;
  const old = localStorage.getItem(OLD_PREFIX + key.slice(key.indexOf('.') + 1));
  if (old !== null) localStorage.setItem(key, old);
  return old;
}

export const local = {
  playerId(): string {
    let id = migrated(ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(ID_KEY, id);
    }
    return id;
  },
  name(): string {
    return migrated(NAME_KEY) ?? '';
  },
  setName(n: string): void {
    localStorage.setItem(NAME_KEY, n);
  },
  muted(): boolean {
    return migrated(MUTE_KEY) === '1';
  },
  setMuted(m: boolean): void {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  },
  circuit(): string | null {
    return localStorage.getItem(CIRCUIT_KEY);
  },
  setCircuit(id: string): void {
    localStorage.setItem(CIRCUIT_KEY, id);
  },
  /** The car you picked. It is sent with each run so your ghost shows it. */
  car(): string | null {
    return localStorage.getItem(CAR_KEY);
  },
  setCar(id: string): void {
    localStorage.setItem(CAR_KEY, id);
  },
  /** The body shape you picked, sent with each run like the car. */
  body(): string | null {
    return localStorage.getItem(BODY_KEY);
  },
  setBody(id: string): void {
    localStorage.setItem(BODY_KEY, id);
  },
  // Your best is kept per physics version (an older run would not replay the
  // same way) and per driver tag, because each tag is its own board entry.
  best(circuit: string, name: string): { ticks: number; inputs: string } | null {
    const raw = localStorage.getItem(`lambdaline.best.${circuit}@v${SIM_VERSION}.${nameKey(name)}`);
    return raw ? (JSON.parse(raw) as { ticks: number; inputs: string }) : null;
  },
  setBest(circuit: string, name: string, ticks: number, inputs: string): void {
    localStorage.setItem(`lambdaline.best.${circuit}@v${SIM_VERSION}.${nameKey(name)}`, JSON.stringify({ ticks, inputs }));
  },
};
