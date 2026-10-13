/**
 * HTTP routes. Plain Hono: nothing here knows it runs on Lambda.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { decodeInputs, encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitFor, isValidDate, todayUtc } from '../shared/seed.ts';
import { replay } from '../shared/sim.ts';
import { generateTrack, type Track } from '../shared/track.ts';
import { LiveHub } from './live.ts';
import type { LeaderboardEntry, RunStore } from './store.ts';

export const PACER_ID = 'pacer';
const NAME_RE = /^[A-Za-z0-9 ._-]{2,16}$/;
const ID_RE = /^[a-f0-9-]{16,40}$/;
const HISTORY_DAYS = 7;

interface Circuit {
  track: Track;
  pacer: { inputs: string; ticks: number; lapTicks: number[] };
}

export interface AppOptions {
  store: RunStore;
  region: string;
  /** Revision id or build id, shown in the footer and logs. */
  version: string;
  now?: () => number;
  liveIntervalMs?: number;
}

export function createApp(opts: AppOptions) {
  const { store, region, version } = opts;
  const now = opts.now ?? Date.now;
  const startedAt = now();
  let requestsServed = 0;

  // Circuits are pure functions of the date, so each environment builds a
  // circuit once and keeps it for its whole life.
  const circuits = new Map<string, Circuit>();
  function circuit(date: string): Circuit {
    let c = circuits.get(date);
    if (!c) {
      const track = generateTrack(circuitFor(date).seed);
      const inputs = pacerInputs(track);
      const r = replay(track, inputs);
      c = { track, pacer: { inputs: encodeInputs(inputs), ticks: r.ticks, lapTicks: r.lapTicks } };
      circuits.set(date, c);
      if (circuits.size > HISTORY_DAYS + 2) circuits.delete(circuits.keys().next().value as string);
    }
    return c;
  }

  function withPacer(date: string, entries: LeaderboardEntry[]): LeaderboardEntry[] {
    const p = circuit(date).pacer;
    const pacer: LeaderboardEntry = { playerId: PACER_ID, name: 'PACER', ticks: p.ticks, region: 'sim', createdAt: 0 };
    return [...entries, pacer].sort((a, b) => a.ticks - b.ticks || a.createdAt - b.createdAt).slice(0, 10);
  }

  function allowedDate(date: string): boolean {
    if (!isValidDate(date)) return false;
    const age = (Date.parse(`${todayUtc(now())}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
    return age >= 0 && age <= HISTORY_DAYS;
  }

  const hub = new LiveHub(store, withPacer, opts.liveIntervalMs ?? 2000);
  const app = new Hono();

  app.use('/api/*', async (c, next) => {
    requestsServed++;
    const t0 = performance.now();
    await next();
    c.header('x-ghostline-region', region);
    c.header('cache-control', c.res.headers.get('cache-control') ?? 'no-store');
    if (c.req.path !== '/api/live') {
      console.log(
        JSON.stringify({
          msg: 'request',
          method: c.req.method,
          route: c.req.routePath,
          status: c.res.status,
          ms: Math.round((performance.now() - t0) * 100) / 100,
          requestId: c.req.header('lambda-web-request-id'),
          version,
        }),
      );
    }
  });

  app.get('/api/health', (c) => c.json({ ok: true }));

  /** Which Region and environment served this request. The HUD shows it. */
  app.get('/api/whoami', (c) =>
    c.json({
      region,
      version,
      store: store.kind,
      environmentAgeSeconds: Math.round((now() - startedAt) / 1000),
      requestsServed,
      liveConnections: hub.connections,
    }),
  );

  app.get('/api/circuit', (c) => {
    const date = c.req.query('date') ?? todayUtc(now());
    if (!allowedDate(date)) return c.json({ error: 'unknown circuit date' }, 400);
    const info = circuitFor(date);
    const { track, pacer } = circuit(date);
    return c.json({ ...info, length: Math.round(track.length), pads: track.pads.length, pacerTicks: pacer.ticks, region });
  });

  app.get('/api/leaderboard', async (c) => {
    const date = c.req.query('date') ?? todayUtc(now());
    if (!allowedDate(date)) return c.json({ error: 'unknown circuit date' }, 400);
    const entries = withPacer(date, await store.top(date, 10));
    return c.json({ date, entries, region });
  });

  app.get('/api/ghost/:date/:playerId', async (c) => {
    const { date, playerId } = c.req.param();
    if (!allowedDate(date)) return c.json({ error: 'unknown circuit date' }, 400);
    if (playerId === PACER_ID) {
      const p = circuit(date).pacer;
      return c.json({ playerId, name: 'PACER', ticks: p.ticks, lapTicks: p.lapTicks, inputs: p.inputs, region: 'sim' });
    }
    if (!ID_RE.test(playerId)) return c.json({ error: 'bad player id' }, 400);
    const run = await store.getRun(date, playerId);
    if (!run) return c.json({ error: 'no ghost' }, 404);
    // Ghosts never change for a given best time, so browsers can cache them briefly.
    c.header('cache-control', 'public, max-age=30');
    return c.json({ playerId, name: run.name, ticks: run.ticks, lapTicks: run.lapTicks, inputs: run.inputs, region: run.region });
  });

  app.post('/api/runs', bodyLimit({ maxSize: 48 * 1024, onError: (c) => c.json({ error: 'run too large' }, 413) }), async (c) => {
    let body: { date?: unknown; playerId?: unknown; name?: unknown; inputs?: unknown; claimedTicks?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid json' }, 400);
    }
    const date = typeof body.date === 'string' ? body.date : '';
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!allowedDate(date) || Date.parse(`${todayUtc(now())}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`) > 86_400_000) {
      return c.json({ error: 'this circuit is closed' }, 400);
    }
    if (!ID_RE.test(playerId) || playerId === PACER_ID) return c.json({ error: 'bad player id' }, 400);
    if (!NAME_RE.test(name)) return c.json({ error: 'name must be 2-16 letters, digits, spaces, dots, dashes or underscores' }, 400);
    const inputs = typeof body.inputs === 'string' ? decodeInputs(body.inputs) : null;
    if (!inputs) return c.json({ error: 'malformed input log' }, 400);

    // The official time comes from replaying the inputs here, never from the client.
    const { track } = circuit(date);
    const t0 = performance.now();
    const result = replay(track, inputs);
    const replayMs = performance.now() - t0;
    c.header('server-timing', `replay;dur=${replayMs.toFixed(2)}`);

    const claimed = typeof body.claimedTicks === 'number' ? body.claimedTicks : null;
    if (claimed !== null && claimed !== result.ticks) {
      console.warn(JSON.stringify({ msg: 'claimed time differs from replay', date, playerId, claimed, replayed: result.ticks }));
    }
    if (!result.finished) {
      return c.json({ verified: false, reason: 'the replay did not cross the finish line', replayedTicks: result.ticks, replayMs, region }, 422);
    }

    const stored = await store.putIfFaster({
      date,
      playerId,
      name,
      ticks: result.ticks,
      lapTicks: result.lapTicks,
      inputs: encodeInputs(inputs.subarray(0, result.ticks)),
      region,
      createdAt: now(),
    });
    const rank = await store.rankOf(date, result.ticks);
    const pacerTicks = circuit(date).pacer.ticks;
    const displayRank = rank + (pacerTicks < result.ticks ? 1 : 0);
    if (stored) hub.publishRun(date, { playerId, name, ticks: result.ticks, rank: displayRank, region });
    return c.json({
      verified: true,
      ticks: result.ticks,
      lapTicks: result.lapTicks,
      wallHits: result.wallHits,
      topSpeed: result.topSpeed,
      personalBest: stored,
      rank: displayRank,
      replayMs,
      replayedTicks: inputs.length,
      region,
      desync: claimed !== null && claimed !== result.ticks,
    });
  });

  app.get('/api/live', (c) => {
    const date = c.req.query('date') ?? todayUtc(now());
    if (!allowedDate(date)) return c.json({ error: 'unknown circuit date' }, 400);
    c.header('x-accel-buffering', 'no');
    return streamSSE(c, async (stream) => {
      let id = 0;
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = hub.subscribe(date, (event) => {
        queue.push(JSON.stringify(event));
        wake?.();
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake?.();
      });
      await stream.writeSSE({ event: 'hello', data: JSON.stringify({ region, version, connections: hub.connections }) });
      // Close politely before the revision timeout so the browser reconnects
      // on its own schedule instead of seeing a cut stream.
      const closeAt = Date.now() + 240_000;
      try {
        while (open && Date.now() < closeAt) {
          while (queue.length > 0) {
            const data = queue.shift() as string;
            const type = (JSON.parse(data) as { type: string }).type;
            await stream.writeSSE({ event: type, data, id: String(++id) });
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
            setTimeout(resolve, 15_000);
          });
          wake = null;
          if (open && queue.length === 0) await stream.write(': keep-alive\n\n');
        }
        if (open) await stream.writeSSE({ event: 'bye', data: '{}', retry: 500 });
      } finally {
        unsubscribe();
      }
    });
  });

  app.notFound((c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'not found' }, 404) : c.text('Not found', 404)));
  app.onError((err, c) => {
    console.error(JSON.stringify({ msg: 'unhandled', error: String(err), stack: err.stack }));
    return c.json({ error: 'internal error' }, 500);
  });

  return { app, hub };
}
