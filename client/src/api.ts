/** Thin client for the Ghostline API served by the Web Function. */

export interface CircuitInfo {
  date: string;
  number: number;
  seed: number;
  name: string;
  length: number;
  pads: number;
  pacerTicks: number;
  region: string;
}

export interface Entry {
  playerId: string;
  name: string;
  ticks: number;
  region: string;
  createdAt: number;
}

export interface Ghost {
  playerId: string;
  name: string;
  ticks: number;
  lapTicks: number[];
  inputs: string;
  region: string;
}

export interface SubmitResult {
  verified: boolean;
  reason?: string;
  ticks: number;
  lapTicks?: number[];
  personalBest?: boolean;
  rank?: number;
  replayMs: number;
  replayedTicks: number;
  region: string;
  wallHits?: number;
  topSpeed?: number;
  desync?: boolean;
}

export interface WhoAmI {
  region: string;
  version: string;
  store: string;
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
  circuit: () => getJson<CircuitInfo>('/api/circuit'),
  leaderboard: (date: string) => getJson<{ entries: Entry[]; region: string }>(`/api/leaderboard?date=${date}`),
  ghost: (date: string, playerId: string) => getJson<Ghost>(`/api/ghost/${date}/${encodeURIComponent(playerId)}`),
  async whoami(): Promise<WhoAmI & { rttMs: number }> {
    const t0 = performance.now();
    const w = await getJson<WhoAmI>('/api/whoami');
    return { ...w, rttMs: Math.round(performance.now() - t0) };
  },
  async submit(body: { date: string; playerId: string; name: string; inputs: string; claimedTicks: number }): Promise<SubmitResult> {
    const res = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as SubmitResult & { error?: string };
    if (!res.ok && res.status !== 422) throw new Error(data.error ?? `submit failed (${res.status})`);
    return data;
  },
};

export interface LiveRun {
  playerId: string;
  name: string;
  ticks: number;
  rank: number;
  region: string;
}

/** Subscribe to the live leaderboard. EventSource reconnects by itself. */
export function live(
  date: string,
  on: { board(entries: Entry[]): void; run(r: LiveRun): void; hello(region: string, connections: number): void; status(ok: boolean): void },
): () => void {
  const es = new EventSource(`/api/live?date=${date}`);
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

const ID_KEY = 'ghostline.player';
const NAME_KEY = 'ghostline.name';
const MUTE_KEY = 'ghostline.muted';

export const local = {
  playerId(): string {
    let id = localStorage.getItem(ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(ID_KEY, id);
    }
    return id;
  },
  name(): string {
    return localStorage.getItem(NAME_KEY) ?? '';
  },
  setName(n: string): void {
    localStorage.setItem(NAME_KEY, n);
  },
  muted(): boolean {
    return localStorage.getItem(MUTE_KEY) === '1';
  },
  setMuted(m: boolean): void {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  },
  best(date: string): { ticks: number; inputs: string } | null {
    const raw = localStorage.getItem(`ghostline.best.${date}`);
    return raw ? (JSON.parse(raw) as { ticks: number; inputs: string }) : null;
  },
  setBest(date: string, ticks: number, inputs: string): void {
    localStorage.setItem(`ghostline.best.${date}`, JSON.stringify({ ticks, inputs }));
  },
};
