# How LambdaLine works

This is the long version of the "How I built it" section of the blog post. It walks through each part of the game with the code that matters. Every excerpt is copied from the file it names, and some are trimmed where a comment says so. See the [README](../README.md) to run or deploy the game.

## The tracks are built from code

Every track is a closed centerline sampled every few meters, with its direction, curvature and height stored at each sample, plus the positions of its boost pads. The browser and the server build the same track from the same entry in `shared/circuits.ts`, so there's no track file to download or keep in sync. For the two logo circuits, I drew the outline on a grid and gave each corner a radius:

```ts
// The Amazon S3 bucket: wide curved rim, tapered sides, rounded base.
const BUCKET = fromScreen(
  [
    [0, 0], // rim, left
    [250, -46], // rim, middle
    [500, 0], // rim, right
    [420, 380], // base, right
    [250, 414], // base, middle
    [80, 380], // base, left
  ],
  0.85,
);
const BUCKET_RADII = [48, 400, 48, 64, 400, 64];
```

```ts
{
  id: 'bucket',
  number: 3,
  name: 'S3 Bucket Speedway',
  short: 'S3 Bucket',
  blurb: 'The Amazon S3 bucket. Long straights, flat out.',
  build: () => shapedTrack(0x53b0c4e7, BUCKET, BUCKET_RADII, 5, 0.4),
},
```

1. `fromScreen` turns points drawn with y pointing down into world coordinates, mirrored so the minimap shows the logo the right way round.
2. Each radius rounds one corner. The two 400 m radii bend the rim and the base into gentle curves, and the small ones make the four corners of the bucket.
3. `shapedTrack` rounds the corners, samples the outline every 4 m, and checks that the result is drivable. The seed drives the random details, such as the rolling hills, and the last two arguments put the start line 40 percent of the way along edge 5.
4. Pankow uses `generateTrack(3615379958)`, the procedural generator with a fixed seed. Changing the seed would give a new layout and empty its board, so the seed is part of the circuit's identity.

## A run is a recording of key presses

A ghost only works if replaying the recording puts the car in the same place every time, in every browser and on the server. The simulation runs at a fixed 60 ticks per second, and each tick consumes one byte of input. The constants live in `shared/sim.ts`:

```ts
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** Hard cap on a run: 6 minutes. */
export const MAX_TICKS = TICK_RATE * 60 * 6;

export const INPUT_UP = 1;
export const INPUT_DOWN = 2;
export const INPUT_LEFT = 4;
export const INPUT_RIGHT = 8;
export const INPUT_DRIFT = 16;
export const INPUT_MASK = 31;
```

1. Physics never reads the wall clock. Frame rate only affects how smoothly the game draws.
2. Five bits per tick cover throttle, brake, left, right and drift.
3. `MAX_TICKS` caps how long a run can be, which also caps how much CPU one submission can cost the server.

Trigonometry needs care. The ECMAScript specification lets each engine choose its own precision for `Math.sin`, `Math.cos` and `Math.atan2`, so the same recording could drift a few millimeters apart in two engines and finish a tick later. `shared/dmath.ts` rebuilds them from Taylor series that use only basic arithmetic and `Math.sqrt`, which IEEE 754 defines exactly. The Pacer, the autopilot that sets a reference time on every circuit, finishes in the same tick count on my Mac and in the Lambda Node.js 24 Arm64 image. I haven't run a controlled test in Firefox or Safari yet.

Most of a run is the same key held for many ticks, so `shared/codec.ts` stores the log as run-length encoded pairs of value and count. My best run on Pankow is 3,835 ticks in 478 bytes. The longest log in the game, the Pacer on Lambda-Ring, is about 6 KB.

## A recording becomes a ghost

A ghost is a second car driven by a recording instead of a keyboard. When you pick a driver, the browser fetches their log from `GET /api/ghost/:circuit/:entry`, where the entry id is your browser's player id plus your driver tag, and the engine in `client/src/game/engine.ts` sets up a car for it:

```ts
const colors = ghostColors(list);
list.forEach((data, i) => {
  const color = colors[i];
  const car = buildCar('ghost', color);
  const tag = nameTag(data.self ? `YOU · ${data.name}` : `#${data.rank} ${data.name}`, fmt(data.ticks), cssHex(color));
  const trail = new Trail(26, 0.09, color, 0.5);
  this.scene.add(car.root, tag, trail.mesh);
  const progress = progressCurve(track, data.inputs);
  const state = initialState(track);
  this.ghosts.push({ data, color, car, tag, trail, state, prev: cloneState(state), progress });
});
```

1. Every ghost gets its own car, name tag and light trail. `ghostColors` in `client/src/game/palette.ts` spaces the ghosts evenly around the color wheel, then turns and shuffles the colors at random, so each race looks different and no two ghosts share a color. Your own best run is always lavender. The other ghosts skip purple, so none of them looks like yours, and they skip the orange and yellow of your car and the boost pads.
2. On every tick of the race, each ghost's state is stepped with its next recorded byte through the same `step()` function your car uses.
3. `progressCurve` drives the whole recording once, up front, and stores how far along the lap the ghost was at every tick. That's what powers the live gap on the HUD, because the game can look up when the ghost reached the point you're at now.

That one-time drive takes a few milliseconds per ghost, so you can select the whole board. With many ghosts, the start grid turns into a pile of glowing cars. Each ghost fades based on how many other ghosts are within 7 m of it, and only the four closest to the camera show name tags. As the pack spreads out, the cars become solid again.

The ghost route is cacheable for 30 seconds, because a driver's ghost only changes when they set a faster time:

```ts
app.get('/api/ghost/:circuit/:entry', async (c) => {
  const { circuit: id, entry } = c.req.param();
  if (!known(id)) return c.json({ error: 'unknown circuit' }, 400);
  if (entry === PACER_ID) {
    const p = circuit(id).pacer;
    return c.json({ id: entry, playerId: PACER_ID, name: 'PACER', ticks: p.ticks, lapTicks: p.lapTicks, inputs: p.inputs, region: 'sim' });
  }
  if (!ENTRY_RE.test(entry)) return c.json({ error: 'bad entry id' }, 400);
  const run = await store.getRun(board(id), entry);
  if (!run) return c.json({ error: 'no ghost' }, 404);
  // Ghosts never change for a given best time, so browsers can cache them briefly.
  c.header('cache-control', 'public, max-age=30');
  return c.json({ id: entry, playerId: run.playerId, name: run.name, ticks: run.ticks, lapTicks: run.lapTicks, inputs: run.inputs, region: run.region });
});
```

1. The Pacer's run isn't stored at all. The function computes it from the track the first time it builds the circuit and keeps it in memory.
2. `store.getRun` is a single DynamoDB `GetItem` on the local replica, so a ghost loads from the Region you're connected to.

## A plain Node.js server

The entry point in `server/index.ts` binds to whatever Lambda provides and falls back to loopback for local runs:

```ts
const region = process.env.AWS_REGION ?? 'local';
const version = process.env.LAMBDALINE_VERSION ?? 'dev';
// ... makeStore() picks DynamoDB or the in-memory store, see note 2

const store = await makeStore();
const { app } = createApp({ store, region, version });
const files = await mountStatic(app, process.env.LAMBDALINE_STATIC_DIR ?? join(import.meta.dirname, 'client'));

// Bind exactly what Lambda gives us. The fallback is loopback for local runs.
const [host, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? '127.0.0.1:8787').split(':');
const server = serve({ fetch: app.fetch, hostname: host, port: Number(port) }, () => {
  console.log(JSON.stringify({ msg: 'listening', host, port: Number(port), region, version, store: store.kind, staticFiles: files }));
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
});
```

1. `AWS_REGION` tells the server which Region it's running in. The game shows it in the "Served by" badge and stores it with each run.
2. `makeStore()` returns DynamoDB when `TABLE_NAME` is set and an in-memory store otherwise, so local development needs no AWS access.
3. The server must start listening within about 10 seconds, so it builds circuits lazily on the first request instead of at startup.
4. The `SIGTERM` handler closes the server when Lambda shuts the environment down.

To run it locally, build and start it with the same variable Lambda sets:

```bash
npm run build
AWS_LAMBDA_HTTP_ENDPOINT=127.0.0.1:8787 node dist/index.js
```

The same function serves the game itself. `npm run package` puts the Vite build in a `client/` folder next to `index.js` in `function.zip`, and this route in `server/static.ts` serves it:

```ts
app.get('*', async (c, next) => {
  const url = c.req.path;
  if (url.startsWith('/api/')) return next();
  const path = known.has(url) ? url : '/index.html'; // SPA fallback
  if (!known.has(path)) return next();
  const asset = await load(path);
  const useBr = asset.br !== null && (c.req.header('accept-encoding') ?? '').includes('br');
  const headers: Record<string, string> = {
    'content-type': asset.type,
    'cache-control': asset.immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
    vary: 'accept-encoding',
    'x-content-type-options': 'nosniff',
  };
  // (The repo also sets a Content-Security-Policy on index.html.)
  if (useBr) headers['content-encoding'] = 'br';
  return c.body(new Uint8Array(useBr ? (asset.br as Buffer) : asset.body), 200, headers);
});
```

1. Requests under `/api/` fall through to the API routes. Any other path that isn't a file gets `index.html`, so a client-side route still loads when you refresh the page.
2. Vite writes hashed file names under `/assets/`, so those files get a one-year `immutable` cache. `index.html` revalidates on every load, so players pick up a new revision on their next visit.
3. The build script writes a Brotli copy of every client file, and `load()` reads each file once per execution environment and keeps it in memory.
4. In development, the Vite dev server proxies `/api` to the local Node.js server. The client calls relative URLs everywhere, so there's no API base URL to configure and no cross-origin request.

For a game with large textures, I'd put Amazon CloudFront in front of the static files and leave only `/api/*` to the function. With origin access control (OAC) on the Web Function endpoint, only your distribution can call it.

You can watch execution environments being reused on the live game. Call `/api/whoami` a few times:

```bash
curl https://wbbn17qdbf81f1zj.lambda-web.global.on.aws/api/whoami
```

```json
{"region":"eu-west-1","version":"2c02bc2","store":"dynamodb","environmentAgeSeconds":16334,"requestsServed":142,"liveConnections":2}
```

When I ran it three times in a row, `requestsServed` went from 142 to 143 to 144, and the same environment, about four and a half hours old, answered all three. The counter is a module-level variable. It survives between requests and resets when Lambda starts a new environment. `liveConnections` counts the open leaderboard streams in that environment.

## Saving a run and its ghost

When you finish, the browser posts the circuit, the physics version, your player id, your driver tag, the car you picked and the encoded log to `POST /api/runs`. The car is paint only and optional, so older clients still work. It must be one of the ids in `shared/cars.ts`, anything else gets a 400, and the ghost endpoint hands it back so other players see your ghost in your livery. The server drives the recording itself and uses its own tick count as your time. This is the core of the route in `server/app.ts`:

```ts
// A browser still running an older build drives older physics. Its run cannot replay here.
if (body.sim !== undefined && body.sim !== SIM_VERSION) return c.json({ error: 'the game was updated, reload the page to race on the new physics' }, 409);
// ... validates the player id, the driver tag and the input log

// The official time comes from replaying the inputs here, never from the client.
const { track } = circuit(id);
const t0 = performance.now();
const result = replay(track, inputs);
const replayMs = performance.now() - t0;
c.header('server-timing', `replay;dur=${replayMs.toFixed(2)}`);
// ... logs a warning if the browser's claimed time differs from the replay

if (!result.finished) {
  return c.json({ verified: false, reason: 'the replay did not cross the finish line', replayedTicks: result.ticks, replayMs, region }, 422);
}

// Each driver tag gets its own entry. Entries stored before that are keyed
// by the bare player id; a run under the same tag keeps updating those.
const older = await store.getRun(board(id), playerId);
const entry = older && nameKey(older.name) === nameKey(name) ? playerId : entryId(playerId, name);
const stored = await store.putIfFaster({
  circuit: board(id),
  id: entry,
  playerId,
  name,
  ticks: result.ticks,
  lapTicks: result.lapTicks,
  inputs: encodeInputs(inputs.subarray(0, result.ticks)),
  region,
  createdAt: now(),
});
```

1. A run recorded with different physics would drive a different line, so the server refuses it with a `409` before doing anything else. "Changing the physics with revisions" below shows when that happens.
2. `circuit(id)` builds the track and the Pacer run once per execution environment and keeps them in a `Map`. Every later request in that environment reuses them.
3. The stored log is the ghost. Saving a run and publishing its ghost are the same write.
4. `putIfFaster` is a conditional write: `attribute_not_exists(sk) OR ticks > :t`. The sort key is the entry id, so DynamoDB keeps one best run per driver tag, even when two requests for the same tag race each other.
5. The `server-timing` header lets the finish card show how long the drive took on Lambda.
6. Entries saved before each tag got its own entry are keyed by the bare player id, so the server looks for one of those first and keeps updating it under its tag.

Driving the recording on the server also means the board can't be faked. A browser can only submit key presses, and a made-up time has no recording that produces it. The repository has a script that tries anyway, with 50 seconds of full throttle and no steering:

```bash
npx tsx scripts/try-to-cheat.ts https://wbbn17qdbf81f1zj.lambda-web.global.on.aws
```

```text
claimed 0:20.000 on pankow, sent 3000 ticks (32 bytes)
422 the replay did not cross the finish line
replayed 3000 ticks in 3.93 ms in eu-west-1
server-timing: replay;dur=3.93
```


Once an environment had warmed up, a full run took 1.2 to 2.1 ms to drive on Lambda in my tests. The first one in a new environment took up to 8.4 ms while V8 compiled the simulation. That work runs on the environment's shared event loop, so an 8 ms drive holds up every other request in that environment for 8 ms. At this size that's fine. For heavier work, move it to `worker_threads` or lower `maxConcurrencyPerEnvironment`. I set it to 96.

The following image shows a race in progress on Lambda-Ring.

![A hover car racing on the Lambda-Ring circuit, with the lap timer, speed and minimap on screen.](images/race-lambda.png)

## The leaderboard over Server-Sent Events

Web Functions don't support WebSocket upgrades, but responses stream, so SSE works without extra setup. Every browser on the title screen holds a `/api/live` stream, and a new best time appears on everyone's board within a few seconds. Instead of one DynamoDB query per viewer, all viewers in an environment share one poller per circuit. This is the guard in `server/live.ts`:

```ts
private async poll(circuit: string, ch: Channel): Promise<void> {
  // One query in flight per channel, however many viewers there are.
  if (ch.polling) return;
  ch.polling = true;
  try {
    const entries = this.decorate(circuit, await this.store.top(circuit, this.size));
    const prev = ch.last;
    if (prev && sameBoard(prev, entries)) return;
    ch.last = entries;
    // (The repo also announces new runs from other environments here.)
    for (const l of ch.listeners) l({ type: 'leaderboard', entries });
  } catch (err) {
    console.error(JSON.stringify({ msg: 'live poll failed', circuit, error: String(err) }));
  } finally {
    ch.polling = false;
  }
}
```

1. The poller starts with the first viewer, runs every two seconds, and stops when the last viewer leaves.
2. A run saved in the same environment is pushed to its viewers immediately. Runs from other environments or Regions show up on the next poll, after DynamoDB replicates them.
3. The board is only sent when it changes, so an idle stream carries only a keep-alive comment every 15 seconds.

The function's timeout is 300 seconds, and that limit applies to the whole stream. The server closes each stream at 240 seconds with `retry: 500`, so the browser reconnects on its own schedule.

I tried to measure how many streams share one environment by opening 60 at once. The connection counter showed only zero or one per environment, because the streams spread out. I can't tell you how dense the packing gets under real traffic yet.

## One function in three Regions

`scripts/aws/setup.ts` runs once. It creates three resources:

- an IAM role that can only write logs and call `GetItem`, `PutItem` and `Query` on the table
- a private, versioned S3 bucket for deployment packages, with a bucket policy that only allows Lambda to read objects for this function's revisions
- the `lambdaline-runs` DynamoDB table with on-demand capacity, plus replicas in us-east-1 and ap-northeast-1

`scripts/aws/deploy.ts` uses `@aws-sdk/client-lambda-web`. It uploads `dist/function.zip`, pins the S3 object version, and describes the revision:

```ts
const buildConfig: BuildConfig = {
  codeConfig: { s3Object: { bucket: cfg.bucket, key, versionId } },
  runtimeConfig: { runtime: 'nodejs24.x' },
};
const serviceConfig: ServiceConfig = {
  executionRoleArn: cfg.roleArn,
  timeoutSeconds: 300,
  maxConcurrencyPerEnvironment: 96,
  environmentVariables: { TABLE_NAME: cfg.table, LAMBDALINE_VERSION: version, NODE_OPTIONS: '--enable-source-maps' },
  telemetryConfig: { loggingConfig: { applicationLogLevel: 'INFO', systemLogLevel: 'INFO' } },
};
```

On the first run, it creates the function together with its `dev` endpoint:

```ts
const created = await lambdaWeb.send(
  new CreateWebFunctionCommand({
    functionName,
    revisionConfig: { buildConfig, serviceConfig },
    endpointConfig: { endpointName: 'dev', endpointType: 'HomeRegion', authType: 'ApplicationManaged', autoDeploymentMode: 'LatestRevision' },
  }),
);
```

Then it creates the global endpoint:

```ts
await lambdaWeb.send(
  new CreateWebFunctionEndpointCommand({
    functionName,
    endpointName: 'global',
    endpointType: 'MultiRegion',
    regions: cfg.regions,
    authType: 'ApplicationManaged',
    revisionWeights: [{ revisionId, weight: 100 }],
  }),
);
```

1. The build config says what to run and the service config says how to run it. `maxConcurrencyPerEnvironment` is how many requests one environment takes at once, and `timeoutSeconds` also caps every SSE stream.
2. The client points at the home Region. You manage everything from there.
3. The `dev` endpoint lives only in the home Region and picks up every new revision automatically.
4. The `global` endpoint spans all three Regions and only moves when you change its weights.
5. `ApplicationManaged` means the endpoint is public and the app handles its own auth. For an anonymous game, that's what I wanted.

I live in Berlin, but Europe (Frankfurt) isn't one of the five Regions where Web Functions launched, so Ireland is the home Region. From Germany, a warm request round trip took 36 to 45 ms. To check the routing, I resolved the global hostname with client subnets from the US and Japan, then called `/api/whoami` on each address. us-east-1 and ap-northeast-1 each answered with their own Region name, and the Tokyo replica already had the run I'd submitted in Ireland.

## Changing the physics with revisions

Revisions are immutable. Each deploy creates a new one, the `dev` endpoint switches to it, and the global endpoint stays where it was until you move it:

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts            # dev only
AWS_PROFILE=<your-profile> CANARY=10 npx tsx scripts/aws/deploy.ts  # 10 percent of global traffic
AWS_PROFILE=<your-profile> PROMOTE=1 npx tsx scripts/aws/deploy.ts  # all global traffic
```

I needed this sooner than I expected. The first version of the handling snapped the steering to full lock and moved the car exactly where its nose pointed, and it felt stiff. Version 2 ramps the steering like a wheel and lets the car slide. A recording only drives the same line on the physics it was made with, so every ghost from version 1 would wander off the track under version 2. The server keys each board by physics version (`pankow@v2`), and version 1 runs stay in the table under their old keys.

I deployed version 2 to the `dev` endpoint and raced it there for about a day while the public game stayed on version 1. By the time I promoted it, six other drivers had posted times on the public game, and two of them had beaten mine on Pankow. When I promoted version 2, all of those times moved off the board, because their ghosts can't be driven on the new physics. A browser tab still running the old build sends `sim: 1` with its run, and the server answers `409` with a reload message.

## Lessons for Web Functions

- **Treat each execution environment as a server process that can go away at any time.** Module-scope caches and shared pollers pay off because up to 96 requests share them. Anything that must be shared across environments goes in DynamoDB.
- **Budget CPU per request.** Requests in one environment share an event loop, so measure your slowest handler (the `server-timing` header shows it per request) and move anything over a few milliseconds to `worker_threads`.
- **Design streams around the timeout.** Close them yourself before the timeout and send `retry`, so every reconnect is planned.
- **Version anything the client and server must agree on.** Revisions aren't pinned per user, so key data by version and reject old clients with a clear error.

## Trade-offs

- **The board shows the top 10.** Every driver tag's best run is stored, but the game only offers the top 10 per circuit, plus your own, as ghosts.
- **The endpoint has no auth and no rate limit.** Anyone can post a run under any driver tag. The time still has to come from a recording that drives it, but I'd add a rate limit before sharing the link widely. One browser can post under many tags, so it could fill the top 10 on its own.
- **The function scales to zero.** After an idle period, the first requests took 145 to 185 ms instead of about 40 ms. One request that landed on a brand-new environment took 0.7 seconds.
- **There are no WebSockets.** Lambda removes the `Upgrade` header, so libraries that need a WebSocket connection won't work. Realtime features need SSE for the server-to-browser direction and plain requests for the other.
- **It runs in Regions, not at the edge.** A multi-Region endpoint picks the closest of the Regions you deploy to, out of the five where Web Functions launched. Forcing a request from Germany to Tokyo took about 0.8 seconds round trip, so the routing matters. A custom domain or AWS WAF needs CloudFront in front of the endpoint.
- **Native packages must be built for Linux on Arm64.** If you bundle on a Mac, a package with a native binary, such as `sharp` (which `next/image` uses), can ship the macOS build and fail when the function loads it. Build or load-check the package in the Lambda Node.js 24 Arm64 container image.
- **Execution environments aren't sticky, and there can be many of them.** Anything you keep in memory exists separately in each environment. The circuit cache in this game is fine that way because every environment computes the same value. If you self-host Next.js, its incremental static regeneration (ISR) cache needs a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/next-config-js/incrementalCacheHandlerPath) for the same reason.
- **Don't canary a physics change.** Requests aren't pinned to a revision, so during a 90/10 split a page loaded from one revision can submit its run to the other. I promote physics changes in one step.
- **Teardown takes a few minutes.** The table can't be deleted while a replica removal is still running, so the teardown script waits for each replica.
