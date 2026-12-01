/**
 * HTTP routes. Plain Hono: nothing here knows it runs on Lambda.
 */
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { decodeInputs, encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { CIRCUITS, DEFAULT_CIRCUIT, circuitById } from '../shared/circuits.ts';
import { SIM_VERSION, replay } from '../shared/sim.ts';
import { ENTRY_RE, NAME_RE, entryId, nameKey } from '../shared/entry.ts';
import type { Track } from '../shared/track.ts';
import { normalizeBuilderId, type BuilderIdChecker } from './builder-id.ts';
import { isBodyId, isCarId } from '../shared/cars.ts';
import { LiveHub } from './live.ts';
import { DAILY_KEEP_SECONDS, DEFAULT_DAILY_TIME_ZONE, dayFormatter, parsePeriod, type Period } from './day.ts';
import type { LeaderboardEntry, RunStore } from './store.ts';

export const PACER_ID = 'pacer';
const ID_RE = /^[a-f0-9-]{16,40}$/;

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
  /** When set, driver tags must be builder.aws.com aliases. */
  builderIds?: BuilderIdChecker;
  /** IANA time zone whose midnight starts a new daily board. Default Europe/Stockholm. */
  dailyTimeZone?: string;
}

export function createApp(opts: AppOptions) {
  const { store, region, version, builderIds } = opts;
  const now = opts.now ?? Date.now;
  const dailyTimeZone = opts.dailyTimeZone ?? DEFAULT_DAILY_TIME_ZONE;
  const dayOf = dayFormatter(dailyTimeZone);
  const startedAt = now();
  // Names this execution environment, so a client can count how many environments serve it.
  const environmentId = randomUUID().slice(0, 8);
  let requestsServed = 0;

  // Circuits are fixed, so each environment builds a circuit (and its Pacer
  // run) the first time it is asked for and keeps it for its whole life.
  const circuits = new Map<string, Circuit>();
  function circuit(id: string): Circuit {
    let c = circuits.get(id);
    if (!c) {
      const track = (circuitById(id) ?? CIRCUITS[0]).build();
      const inputs = pacerInputs(track);
      const r = replay(track, inputs);
      c = { track, pacer: { inputs: encodeInputs(inputs), ticks: r.ticks, lapTicks: r.lapTicks } };
      circuits.set(id, c);
    }
    return c;
  }

  function withPacer(key: string, entries: LeaderboardEntry[]): LeaderboardEntry[] {
    // Called with a circuit id or a board key ("pankow@v2").
    const p = circuit(key.split('@')[0]).pacer;
    const pacer: LeaderboardEntry = { id: PACER_ID, playerId: PACER_ID, name: 'PACER', ticks: p.ticks, region: 'sim', createdAt: 0 };
    return [...entries, pacer].sort((a, b) => a.ticks - b.ticks || a.createdAt - b.createdAt).slice(0, 10);
  }

  const known = (id: string): boolean => circuitById(id) !== undefined;
  // Runs only replay against the physics they were driven with, so each physics
  // version gets its own boards. v1 runs stay under their original keys ("pankow").
  const board = (id: string): string => `${id}@v${SIM_VERSION}`;
  // Today's board for a circuit sits beside its all-time one: "pankow@v2@2026-10-22".
  const dailyBoard = (id: string, day: string): string => `${board(id)}@${day}`;
  const boardFor = (id: string, period: Period): string => (period === 'today' ? dailyBoard(id, dayOf(now())) : board(id));

  const hub = new LiveHub(store, withPacer, opts.liveIntervalMs ?? 2000);
  const app = new Hono();

  app.use('/api/*', async (c, next) => {
    requestsServed++;
    const t0 = performance.now();
    await next();
    c.header('x-lambdaline-region', region);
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
      environmentId,
      environmentAgeSeconds: Math.round((now() - startedAt) / 1000),
      requestsServed,
      liveConnections: hub.connections,
    }),
  );

  const info = (id: string) => {
    const def = circuitById(id) ?? CIRCUITS[0];
    const { track, pacer } = circuit(def.id);
    return { id: def.id, number: def.number, name: def.name, short: def.short, blurb: def.blurb, length: Math.round(track.length), pads: track.pads.length, pacerTicks: pacer.ticks };
  };

  app.get('/api/circuits', (c) => c.json({ circuits: CIRCUITS.map((d) => info(d.id)), sim: SIM_VERSION, region, builderIds: builderIds !== undefined }));

  /** Whether a tag is a builder.aws.com alias, so the entry form can say so while you type. */
  // Each lookup can reach builder.aws.com, so one address gets 20 a minute per
  // environment. That is plenty for typing (the form waits for a pause) and
  // stops the route being used to sweep through aliases.
  const lookups = new Map<string, { count: number; resetAt: number }>();
  const limited = (who: string): boolean => {
    const t = now();
    if (lookups.size > 10000) for (const [k, v] of lookups) if (v.resetAt <= t) lookups.delete(k);
    const slot = lookups.get(who);
    if (!slot || slot.resetAt <= t) {
      lookups.set(who, { count: 1, resetAt: t + 60_000 });
      return false;
    }
    slot.count++;
    return slot.count > 20;
  };
  app.post('/api/builder-id', bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: 'too large' }, 413) }), async (c) => {
    // Lambda's front door sets x-forwarded-for. Without it there is no address
    // to count, and one shared bucket would lock everyone out at once.
    const who = (c.req.header('x-forwarded-for') ?? '').split(',')[0].trim();
    if (builderIds && who && limited(who)) return c.json({ error: 'too many lookups, try again in a minute' }, 429);
    let body: { alias?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid json' }, 400);
    }
    const raw = typeof body.alias === 'string' ? body.alias : '';
    if (!builderIds) return c.json({ enabled: false, status: 'valid', alias: raw.trim() });
    const alias = normalizeBuilderId(raw);
    if (!alias) return c.json({ enabled: true, status: 'invalid', alias: null });
    return c.json({ enabled: true, status: await builderIds.check(alias), alias });
  });

  app.get('/api/circuit', (c) => {
    const id = c.req.query('circuit') ?? DEFAULT_CIRCUIT;
    if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
    return c.json({ ...info(id), region });
  });

  app.get('/api/leaderboard', async (c) => {
    const id = c.req.query('circuit') ?? DEFAULT_CIRCUIT;
    if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
    const period = parsePeriod(c.req.query('period'));
    if (!period) return c.json({ error: 'period must be all or today' }, 400);
    const entries = withPacer(id, await store.top(boardFor(id, period), 10));
    return c.json({ circuit: id, period, day: dayOf(now()), timeZone: dailyTimeZone, entries, region });
  });

  app.get('/api/ghost/:circuit/:entry', async (c) => {
    const { circuit: id, entry } = c.req.param();
    if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
    const period = parsePeriod(c.req.query('period'));
    if (!period) return c.json({ error: 'period must be all or today' }, 400);
    if (entry === PACER_ID) {
      const p = circuit(id).pacer;
      return c.json({ id: entry, playerId: PACER_ID, name: 'PACER', ticks: p.ticks, lapTicks: p.lapTicks, inputs: p.inputs, region: 'sim' });
    }
    if (!ENTRY_RE.test(entry)) return c.json({ error: 'bad entry id' }, 400);
    const run = await store.getRun(boardFor(id, period), entry);
    if (!run) return c.json({ error: 'no ghost' }, 404);
    // Ghosts never change for a given best time, so browsers can cache them briefly.
    c.header('cache-control', 'public, max-age=30');
    return c.json({ id: entry, playerId: run.playerId, name: run.name, ticks: run.ticks, lapTicks: run.lapTicks, inputs: run.inputs, region: run.region, car: run.car, body: run.body });
  });

  app.post('/api/runs', bodyLimit({ maxSize: 48 * 1024, onError: (c) => c.json({ error: 'run too large' }, 413) }), async (c) => {
    let body: { circuit?: unknown; sim?: unknown; playerId?: unknown; name?: unknown; inputs?: unknown; claimedTicks?: unknown; car?: unknown; body?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid json' }, 400);
    }
    const id = typeof body.circuit === 'string' ? body.circuit : '';
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    let name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
    // A browser still running an older build drives older physics. Its run cannot replay here.
    if (body.sim !== undefined && body.sim !== SIM_VERSION) return c.json({ error: 'the game was updated, reload the page to race on the new physics' }, 409);
    if (!ID_RE.test(playerId) || playerId === PACER_ID) return c.json({ error: 'bad player id' }, 400);
    // The car is optional (older clients send none) but must be one we know.
    if (body.car !== undefined && !isCarId(body.car)) return c.json({ error: 'unknown car' }, 400);
    const car = isCarId(body.car) ? body.car : undefined;
    // The body shape works the same way: optional, and only one we know.
    if (body.body !== undefined && !isBodyId(body.body)) return c.json({ error: 'unknown body' }, 400);
    const shape = isBodyId(body.body) ? body.body : undefined;
    if (builderIds) {
      const alias = normalizeBuilderId(name);
      if (!alias) return c.json({ error: 'use your builder.aws.com alias as your driver tag' }, 400);
      // If builder.aws.com cannot be reached the run still counts, as in the
      // Kiro Coding Quest sign-up: an outage should not cost anyone a lap.
      if ((await builderIds.check(alias)) === 'invalid') return c.json({ error: `${alias} is not an alias on builder.aws.com` }, 400);
      name = alias;
    }
    if (!NAME_RE.test(name)) return c.json({ error: 'name must be at least 2 letters, digits, spaces, dots, dashes or underscores' }, 400);
    const inputs = typeof body.inputs === 'string' ? decodeInputs(body.inputs) : null;
    if (!inputs) return c.json({ error: 'malformed input log' }, 400);

    // The official time comes from replaying the inputs here, never from the client.
    const { track } = circuit(id);
    const t0 = performance.now();
    const result = replay(track, inputs);
    const replayMs = performance.now() - t0;
    c.header('server-timing', `replay;dur=${replayMs.toFixed(2)}`);

    const claimed = typeof body.claimedTicks === 'number' ? body.claimedTicks : null;
    if (claimed !== null && claimed !== result.ticks) {
      console.warn(JSON.stringify({ msg: 'claimed time differs from replay', circuit: id, playerId, claimed, replayed: result.ticks }));
    }
    if (!result.finished) {
      return c.json({ verified: false, reason: 'the replay did not cross the finish line', replayedTicks: result.ticks, replayMs, region }, 422);
    }

    // Each driver tag gets its own entry. Entries stored before that are keyed
    // by the bare player id; a run under the same tag keeps updating those.
    const older = await store.getRun(board(id), playerId);
    const entry = older && nameKey(older.name) === nameKey(name) ? playerId : entryId(playerId, name);
    const createdAt = now();
    const stored = await store.putIfFaster({
      circuit: board(id),
      id: entry,
      playerId,
      name,
      ticks: result.ticks,
      lapTicks: result.lapTicks,
      inputs: encodeInputs(inputs.subarray(0, result.ticks)),
      region,
      createdAt,
      car,
      body: shape,
    });
    const rank = await store.rankOf(board(id), result.ticks);
    const pacerTicks = circuit(id).pacer.ticks;
    const behindPacer = pacerTicks < result.ticks ? 1 : 0;
    const displayRank = rank + behindPacer;
    if (stored) hub.publishRun(board(id), { id: entry, playerId, name, ticks: result.ticks, rank: displayRank, region });

    // The same run on today's board. The day comes from the time the run was
    // accepted, so a lap that ends after midnight counts for the new day.
    const day = dayOf(createdAt);
    const todayKey = dailyBoard(id, day);
    const storedToday = await store.putIfFaster({
      circuit: todayKey,
      id: entry,
      playerId,
      name,
      ticks: result.ticks,
      lapTicks: result.lapTicks,
      inputs: encodeInputs(inputs.subarray(0, result.ticks)),
      region,
      createdAt,
      car,
      body: shape,
      expiresAt: Math.floor(createdAt / 1000) + DAILY_KEEP_SECONDS,
    });
    const todayRank = (await store.rankOf(todayKey, result.ticks)) + behindPacer;
    if (storedToday) hub.publishRun(todayKey, { id: entry, playerId, name, ticks: result.ticks, rank: todayRank, region });
    return c.json({
      verified: true,
      ticks: result.ticks,
      lapTicks: result.lapTicks,
      wallHits: result.wallHits,
      topSpeed: result.topSpeed,
      personalBest: stored,
      entry,
      rank: displayRank,
      today: { day, rank: todayRank, personalBest: storedToday },
      replayMs,
      replayedTicks: inputs.length,
      region,
      desync: claimed !== null && claimed !== result.ticks,
    });
  });

  app.get('/api/live', (c) => {
    const id = c.req.query('circuit') ?? DEFAULT_CIRCUIT;
    if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
    const period = parsePeriod(c.req.query('period'));
    if (!period) return c.json({ error: 'period must be all or today' }, 400);
    c.header('x-accel-buffering', 'no');
    // A stream closes after four minutes and the browser reconnects, so a
    // daily stream moves to the new day's board within minutes of midnight.
    const key = boardFor(id, period);
    return streamSSE(c, async (stream) => {
      let seq = 0;
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = hub.subscribe(key, (event) => {
        queue.push(JSON.stringify(event));
        wake?.();
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake?.();
      });
      await stream.writeSSE({
        event: 'hello',
        data: JSON.stringify({ region, version, environmentId, environmentAgeSeconds: Math.round((now() - startedAt) / 1000), connections: hub.connections }),
      });
      // Close politely before the revision timeout so the browser reconnects
      // on its own schedule instead of seeing a cut stream.
      const closeAt = Date.now() + 240_000;
      try {
        while (open && Date.now() < closeAt) {
          while (queue.length > 0) {
            const data = queue.shift() as string;
            const type = (JSON.parse(data) as { type: string }).type;
            await stream.writeSSE({ event: type, data, id: String(++seq) });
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
