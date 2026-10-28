/**
 * The traffic engine behind the presenter page. It plays a crowd against a
 * LambdaLine endpoint from this machine:
 *
 * - viewers hold `/api/live` streams open, the way a browser's EventSource does,
 *   and reconnect after the server's `bye`;
 * - drivers post real laps. The laps come from the Pacer's autopilot at
 *   different skill levels, so the server replays each one and gets varied times;
 * - a sampler calls `/api/whoami` a few times a second to see which execution
 *   environments answer short requests and which version they run.
 *
 * Everything it reports comes from what the server sent back.
 */
import { randomBytes } from 'node:crypto';
import { circuitById } from '../../shared/circuits.ts';
import { encodeInputs } from '../../shared/codec.ts';
import { pacerInputs } from '../../shared/pacer.ts';
import { SIM_VERSION, replay } from '../../shared/sim.ts';

export interface Limits {
  maxViewers: number;
  maxRunsPerSecond: number;
}

export const LIMITS: Limits = { maxViewers: 3000, maxRunsPerSecond: 50 };

interface Lap {
  inputs: string;
  ticks: number;
}

interface Stream {
  abort: AbortController;
  state: 'connecting' | 'open';
  environmentId: string | null;
  region: string | null;
  version: string | null;
  /** The server said bye: this stream is ending on schedule. */
  sawBye: boolean;
}

interface EnvironmentSeen {
  id: string;
  region: string;
  version: string;
  firstSeen: number;
  lastSeen: number;
  /** How old the environment said it was when we first met it. */
  ageAtFirstSight: number;
}

interface Sample {
  at: number;
  ms: number;
  status: number;
}

export interface Snapshot {
  at: number;
  target: { viewers: number; runsPerSecond: number };
  viewers: { open: number; connecting: number; reconnectsPerMinute: number; failuresPerMinute: number };
  environments: { id: string; region: string; version: string; streams: number; ageSeconds: number; isNew: boolean }[];
  regions: Record<string, number>;
  versions: { streams: Record<string, number>; requests: Record<string, number> };
  runs: { perSecond: number; ok: number; rejected: number; throttled: number; errors: number; p50: number | null; p99: number | null; replayP50: number | null };
  whoami: { p50: number | null; p99: number | null };
  coldStarts: { id: string; region: string; ageAtFirstSight: number; secondsAgo: number }[];
  lastError: string | null;
}

const WINDOW_MS = 10_000;
const ENV_FORGET_MS = 30_000;
/** An environment we first meet when it is this young counts as a fresh start. */
const NEW_ENV_SECONDS = 15;

function pct(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 10) / 10;
}

function count<K extends string>(items: K[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of items) out[k] = (out[k] ?? 0) + 1;
  return out;
}

/**
 * Laps from the Pacer driving at a spread of skill levels below its own, so
 * traffic never takes the top of the board from a person racing on stage.
 * Only laps that finish are kept, one per distinct time.
 */
export function lapPool(circuit: string): Lap[] {
  const def = circuitById(circuit);
  if (!def) throw new Error(`unknown circuit ${circuit}`);
  const track = def.build();
  const pacer = replay(track, pacerInputs(track)).ticks;
  const laps = new Map<number, Lap>();
  for (let skill = 0.8; skill < 0.995; skill += 0.0025) {
    const inputs = pacerInputs(track, skill);
    const result = replay(track, inputs);
    // A lower skill is usually slower, but not always: keep only laps behind the Pacer.
    if (result.finished && result.ticks > pacer) laps.set(result.ticks, { inputs: encodeInputs(inputs.subarray(0, result.ticks)), ticks: result.ticks });
  }
  if (laps.size === 0) throw new Error(`no finishing laps for ${circuit}`);
  return [...laps.values()];
}

export class Engine {
  private readonly streams = new Set<Stream>();
  private readonly envs = new Map<string, EnvironmentSeen>();
  private readonly runSamples: Sample[] = [];
  private readonly replaySamples: { at: number; ms: number }[] = [];
  private readonly whoamiSamples: Sample[] = [];
  private readonly whoamiVersions: { at: number; version: string }[] = [];
  private readonly reconnects: number[] = [];
  private readonly failures: number[] = [];
  private lastError: string | null = null;
  private backoffUntil = 0;
  private viewersTarget = 0;
  private runsPerSecond = 0;
  private runCredit = 0;
  private driverNumber = 0;
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private readonly laps: Lap[];

  constructor(
    private readonly base: URL,
    private readonly circuit: string,
    private readonly rampPerSecond = 200,
  ) {
    this.laps = lapPool(circuit);
  }

  start(): void {
    this.timers.push(setInterval(() => this.reconcile(), 100));
    this.timers.push(setInterval(() => this.drive(), 100));
    this.timers.push(setInterval(() => void this.sampleWhoami(), 250));
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    for (const s of this.streams) s.abort.abort();
    this.streams.clear();
  }

  set({ viewers, runsPerSecond }: { viewers?: number; runsPerSecond?: number }): void {
    if (viewers !== undefined) this.viewersTarget = Math.max(0, Math.min(LIMITS.maxViewers, Math.round(viewers)));
    if (runsPerSecond !== undefined) this.runsPerSecond = Math.max(0, Math.min(LIMITS.maxRunsPerSecond, runsPerSecond));
  }

  /** Close a share of the open streams. They reconnect like a browser would. */
  drop(fraction: number): number {
    const open = [...this.streams].filter((s) => s.state === 'open');
    const n = Math.round(open.length * Math.max(0, Math.min(1, fraction)));
    for (const s of open.slice(0, n)) s.abort.abort();
    return n;
  }

  private url(path: string): URL {
    return new URL(path, this.base);
  }

  private reconcile(): void {
    const extra = this.streams.size - this.viewersTarget;
    if (extra > 0) {
      let left = extra;
      for (const s of this.streams) {
        if (left-- <= 0) break;
        this.streams.delete(s);
        s.abort.abort();
      }
      return;
    }
    if (Date.now() < this.backoffUntil) return;
    const batch = Math.min(-extra, Math.ceil(this.rampPerSecond / 10));
    for (let i = 0; i < batch; i++) this.openStream();
  }

  private openStream(): void {
    const stream: Stream = { abort: new AbortController(), state: 'connecting', environmentId: null, region: null, version: null, sawBye: false };
    this.streams.add(stream);
    void this.runStream(stream);
  }

  private async runStream(stream: Stream): Promise<void> {
    let failed = false;
    try {
      const res = await fetch(this.url(`/api/live?circuit=${encodeURIComponent(this.circuit)}`), {
        headers: { accept: 'text/event-stream' },
        signal: stream.abort.signal,
      });
      if (!res.ok || !res.body) {
        failed = true;
        this.lastError = `live stream answered ${res.status}`;
        return;
      }
      stream.state = 'open';
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut = buffer.indexOf('\n\n');
        while (cut >= 0) {
          this.onFrame(stream, buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
          cut = buffer.indexOf('\n\n');
        }
      }
    } catch (err) {
      // After the server's bye the connection closing is the normal end of a stream,
      // even when Node reports it as an error ("terminated"). Only count real failures.
      if (!stream.abort.signal.aborted && !stream.sawBye) {
        failed = true;
        this.lastError = `live stream: ${err instanceof Error ? err.message : String(err)}`;
      }
    } finally {
      const wanted = this.streams.has(stream);
      this.streams.delete(stream);
      // A stream that ended on its own (the server's 4-minute bye, a dropped
      // connection, or the drop button) comes back the way EventSource does:
      // reconcile() reopens it on its next tick. After a failure, wait first.
      if (wanted) {
        const now = Date.now();
        (failed ? this.failures : this.reconnects).push(now);
        if (failed) this.backoffUntil = now + 2000;
      }
    }
  }

  private onFrame(stream: Stream, frame: string): void {
    let event = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (event === 'bye') {
      stream.sawBye = true;
      return;
    }
    if (event !== 'hello' || data === '') return;
    const hello = JSON.parse(data) as { region?: string; version?: string; environmentId?: string; environmentAgeSeconds?: number };
    stream.environmentId = hello.environmentId ?? 'unknown';
    stream.region = hello.region ?? 'unknown';
    stream.version = hello.version ?? 'unknown';
    this.seeEnvironment(stream.environmentId, stream.region, stream.version, hello.environmentAgeSeconds);
  }

  private seeEnvironment(id: string, region: string, version: string, ageSeconds: number | undefined): void {
    const now = Date.now();
    const known = this.envs.get(id);
    if (known) {
      known.lastSeen = now;
      return;
    }
    this.envs.set(id, { id, region, version, firstSeen: now, lastSeen: now, ageAtFirstSight: ageSeconds ?? -1 });
  }

  private drive(): void {
    this.runCredit = Math.min(this.runCredit + this.runsPerSecond / 10, 20);
    while (this.runCredit >= 1) {
      this.runCredit -= 1;
      void this.postRun();
    }
  }

  private async postRun(): Promise<void> {
    const lap = this.laps[Math.floor(Math.random() * this.laps.length)];
    const number = String(++this.driverNumber % 10000).padStart(4, '0');
    const body = {
      circuit: this.circuit,
      sim: SIM_VERSION,
      playerId: randomBytes(16).toString('hex'),
      name: `traffic-${number}`,
      inputs: lap.inputs,
      claimedTicks: lap.ticks,
    };
    const t0 = performance.now();
    let status = 0;
    try {
      const res = await fetch(this.url('/api/runs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      status = res.status;
      const timing = res.headers.get('server-timing')?.match(/replay;dur=([\d.]+)/);
      if (timing) this.replaySamples.push({ at: Date.now(), ms: Number(timing[1]) });
      if (!res.ok) this.lastError = `run answered ${res.status}: ${(await res.text()).slice(0, 120)}`;
      else await res.arrayBuffer();
    } catch (err) {
      this.lastError = `run: ${err instanceof Error ? err.message : String(err)}`;
    }
    this.runSamples.push({ at: Date.now(), ms: performance.now() - t0, status });
  }

  private async sampleWhoami(): Promise<void> {
    if (this.viewersTarget === 0 && this.runsPerSecond === 0) return;
    const t0 = performance.now();
    let status = 0;
    try {
      const res = await fetch(this.url('/api/whoami'), { headers: { accept: 'application/json' } });
      status = res.status;
      if (res.ok) {
        const w = (await res.json()) as { region: string; version: string; environmentId?: string; environmentAgeSeconds: number };
        if (w.environmentId) this.seeEnvironment(w.environmentId, w.region, w.version, w.environmentAgeSeconds);
        this.whoamiVersions.push({ at: Date.now(), version: w.version });
      }
    } catch (err) {
      this.lastError = `whoami: ${err instanceof Error ? err.message : String(err)}`;
    }
    this.whoamiSamples.push({ at: Date.now(), ms: performance.now() - t0, status });
  }

  snapshot(): Snapshot {
    const now = Date.now();
    const since = now - WINDOW_MS;
    for (const list of [this.runSamples, this.replaySamples, this.whoamiSamples, this.whoamiVersions]) {
      while (list.length > 0 && list[0].at < since) list.shift();
    }
    for (const list of [this.reconnects, this.failures]) {
      while (list.length > 0 && list[0] < now - 60_000) list.shift();
    }

    const all = [...this.streams];
    const open = all.filter((s) => s.state === 'open' && s.environmentId !== null);
    const perEnv = count(open.map((s) => s.environmentId as string));
    for (const id of Object.keys(perEnv)) {
      const env = this.envs.get(id);
      if (env) env.lastSeen = now;
    }
    for (const [id, env] of this.envs) if (now - env.lastSeen > ENV_FORGET_MS && !perEnv[id]) this.envs.delete(id);

    const environments = [...this.envs.values()]
      .map((e) => ({
        id: e.id,
        region: e.region,
        version: e.version,
        streams: perEnv[e.id] ?? 0,
        ageSeconds: e.ageAtFirstSight < 0 ? -1 : Math.round(e.ageAtFirstSight + (now - e.firstSeen) / 1000),
        isNew: e.ageAtFirstSight >= 0 && e.ageAtFirstSight <= NEW_ENV_SECONDS && now - e.firstSeen < 60_000,
      }))
      .sort((a, b) => a.region.localeCompare(b.region) || b.streams - a.streams || a.id.localeCompare(b.id));

    const coldStarts = [...this.envs.values()]
      .filter((e) => e.ageAtFirstSight >= 0 && e.ageAtFirstSight <= NEW_ENV_SECONDS)
      .sort((a, b) => b.firstSeen - a.firstSeen)
      .slice(0, 8)
      .map((e) => ({ id: e.id, region: e.region, ageAtFirstSight: e.ageAtFirstSight, secondsAgo: Math.round((now - e.firstSeen) / 1000) }));

    const ok = this.runSamples.filter((s) => s.status >= 200 && s.status < 300);
    return {
      at: now,
      target: { viewers: this.viewersTarget, runsPerSecond: this.runsPerSecond },
      viewers: {
        open: all.filter((s) => s.state === 'open').length,
        connecting: all.filter((s) => s.state === 'connecting').length,
        reconnectsPerMinute: this.reconnects.length,
        failuresPerMinute: this.failures.length,
      },
      environments,
      regions: count(open.map((s) => s.region as string)),
      versions: { streams: count(open.map((s) => s.version as string)), requests: count(this.whoamiVersions.map((v) => v.version)) },
      runs: {
        perSecond: Math.round((this.runSamples.length / (WINDOW_MS / 1000)) * 10) / 10,
        ok: ok.length,
        rejected: this.runSamples.filter((s) => s.status >= 400 && s.status < 500 && s.status !== 429).length,
        throttled: this.runSamples.filter((s) => s.status === 429).length,
        errors: this.runSamples.filter((s) => s.status === 0 || s.status >= 500).length,
        p50: pct(ok.map((s) => s.ms), 0.5),
        p99: pct(ok.map((s) => s.ms), 0.99),
        replayP50: pct(this.replaySamples.map((s) => s.ms), 0.5),
      },
      whoami: { p50: pct(this.whoamiSamples.map((s) => s.ms), 0.5), p99: pct(this.whoamiSamples.map((s) => s.ms), 0.99) },
      coldStarts,
      lastError: this.lastError,
    };
  }
}
