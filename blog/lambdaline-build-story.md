# I built a racing game on Lambda Web Functions where you race yourself and others

When AWS announced [AWS Lambda Web Functions](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/), I wanted to see how far one function could go, so I decided to bring my long-lasting idea of building a game with three.js together with that.

LambdaLine is a hover-car time trial in the browser. You race your own best run and other players' best runs, which the game replays as see-through cars next to yours. Racing games call these cars ghosts. There are three circuits. One traces the AWS Lambda λ and another follows the Amazon S3 bucket icon.

{{HERO_GIF: 8 to 10 second clip of a race start with many ghosts selected, showing the cars fanning out of the grid. Alt text: "A LambdaLine race with translucent ghost cars spreading out from the start grid."}}

The whole backend is one function. It serves the game client, stores every driver's best run, streams the live leaderboard to everyone on the title screen, and turns each finished run into a ghost that anyone on the board can race. One URL serves it from Europe (Ireland), US East (N. Virginia) and Asia Pacific (Tokyo). Inside the function is the same Hono server I run on my laptop with `node`, and the only Lambda-specific part is the address it listens on.

The trick that makes ghosts cheap is that a run is a recording of key presses. The browser records one byte per tick (a tick is 1/60 of a second), compresses it, and sends it to the server. My best run on Pankow, 1:03.917, is 478 bytes. Your browser downloads that recording and drives it with the same physics code to put the ghost on the track next to you.

This post walks through how I built all of it, from the track generator to the three-Region deploy. It's a 300-level post. You should be comfortable with TypeScript, Node.js and the AWS Command Line Interface (AWS CLI). By the end, you'll know how to:

- serve a Vite build and its API from one Lambda web function
- run an existing Node.js HTTP server on Lambda Web Functions without a handler or adapter
- store gameplay as replayable input logs and play them back as ghosts
- stream live updates to many viewers over Server-Sent Events with one database poller
- serve one URL from three Regions and roll out a breaking change safely

The [source code is on GitHub]({{REPO_URL}}).

## The game

LambdaLine has three circuits, and each one has its own permanent leaderboard.

- **Großer Preis von Pankow** is procedural. A seeded generator lays out flowing sweepers over rolling hills, and I kept the layout I liked by keeping its seed.
- **Lambda-Ring** runs around the outline of the AWS Lambda λ, so it has a hooked top, one long diagonal and a hairpin at every tip.
- **S3 Bucket Speedway** follows the outline of the Amazon Simple Storage Service (Amazon S3) bucket icon and is mostly long straights.

On the title screen, the leaderboard for the selected circuit plays in the background. You can pick any of its drivers as ghosts, choose which one the camera follows, and then race all of them at once. Each driver tag keeps one ghost per circuit, its best run. A faster run under the same tag replaces it, and a new tag gets its own place on the board.

Apart from the IBM Plex Mono font, the game ships no textures, 3D models or sound files. The sky and the ghost cars are GLSL shaders, the hover cars are extruded shapes built in code, the signs are drawn on a canvas at load time, and the engine sound is synthesized with the Web Audio API. The whole client is 205 KB after Brotli compression. You can drive with a keyboard, touch controls, a gamepad, or an arcade stick like the Speedlink Competition Pro I plugged in near the end of the project.

Everything is TypeScript, about 5,000 lines in total. The client is React and Vite with three.js, the server is [Hono](https://hono.dev/), and one `shared/` folder holds the track builder and the physics that both sides run.

The following image shows the title screen on Lambda-Ring. The badge in the lower right names the Region that answered and the round trip in milliseconds.

![LambdaLine title screen with the Lambda-Ring circuit, its leaderboard and a badge that says served by eu-west-1.](images/title-lambda.png)

## How the pieces connect

{{ARCHITECTURE_IMAGE: export docs/architecture.excalidraw to PNG and add alt text}}

The browser talks to one global endpoint. Latency-based routing sends each request to the closest of the three Regions. In each Region, the same web function serves the game files from its deployment package, handles the API, and reads and writes the local replica of an Amazon DynamoDB global table called `ghostline-runs`. There's no other compute in the project.

With Lambda Web Functions, you deploy a regular Node.js HTTP server. Lambda tells the server where to listen through the `AWS_LAMBDA_HTTP_ENDPOINT` environment variable, and one execution environment handles many requests at the same time. You pay for active CPU, for memory while the environment exists, and for requests. If you've run server-side rendering on Lambda before, you put an adapter such as the [AWS Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) between your framework and the function handler. A Web Function runs the framework's own production server instead. AWS names Express, Hono, Fastify, Next.js and React Router as examples. I've only tested Hono, so check your framework's start command before you plan around it.

Four things made it a good fit for this game:

- **One deployment holds the whole app.** The function serves the built Vite client and the API from the same package, so a small app needs no separate bucket or content delivery network (CDN).
- **Live leaderboards are cheap to hold open.** Each browser on the title screen keeps a Server-Sent Events (SSE) stream open, and an idle stream uses almost no CPU.
- **Saving a run is a short CPU burst.** The server drives the recording once to get the official time, which takes a few milliseconds.
- **One URL covers three Regions.** A multi-Region endpoint routes each player to the closest Region, and the global table gives each Region a local copy of the boards and the ghosts.

## Prerequisites

- An AWS account with permissions to create Lambda web functions, DynamoDB tables, S3 buckets and AWS Identity and Access Management (IAM) roles
- A version of the AWS CLI that includes the `aws lambda-web` commands
- Node.js 24, because Lambda Web Functions run Node.js 24 on Arm64
- Docker, if you want to load-check the package in the Lambda container image before you deploy

## Step 1: Build the tracks from code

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

## Step 2: Record a run as key presses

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

## Step 3: Turn a recording into a ghost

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

## Step 4: Write a plain Node.js server

The entry point binds to whatever Lambda provides and falls back to loopback for local runs. Create `server/index.ts`:

```ts
const region = process.env.AWS_REGION ?? 'local';
const version = process.env.LAMBDALINE_VERSION ?? 'dev';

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
{"region":"eu-west-1","version":"bc5298a","store":"dynamodb","environmentAgeSeconds":478,"requestsServed":24,"liveConnections":0}
```

When I ran it three times in a row, `requestsServed` went from 24 to 25 to 26 while `environmentAgeSeconds` went from 478 to 479, so the same process, eight minutes old, answered all three. The counter is a module-level variable. It survives between requests and resets when Lambda starts a new environment.

## Step 5: Save a run and its ghost

When you finish, the browser posts the circuit, the physics version, your player id, your driver tag and the encoded log to `POST /api/runs`. The server drives the recording itself and uses its own tick count as your time. This is the core of the route in `server/app.ts`:

```ts
// A browser still running an older build drives older physics. Its run cannot replay here.
if (body.sim !== undefined && body.sim !== SIM_VERSION) return c.json({ error: 'the game was updated, reload the page to race on the new physics' }, 409);

// The official time comes from replaying the inputs here, never from the client.
const { track } = circuit(id);
const t0 = performance.now();
const result = replay(track, inputs);
const replayMs = performance.now() - t0;
c.header('server-timing', `replay;dur=${replayMs.toFixed(2)}`);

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

1. A run recorded with different physics would drive a different line, so the server refuses it with a `409` before doing anything else. Step 8 shows when that happens.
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

The following image shows the finish card. The line under the time comes from the `server-timing` header.

{{FINISH_CARD_IMAGE: finish card after a Pankow run, with the "Replayed on Lambda in eu-west-1 in X ms" line and the rank visible. Alt text: "The LambdaLine finish card showing the lap times, the rank and the time Lambda took to replay the run."}}

Once an environment had warmed up, a full run took 1.2 to 2.1 ms to drive on Lambda in my tests. The first one in a new environment took up to 8.4 ms while V8 compiled the simulation. That work runs on the environment's shared event loop, so an 8 ms drive holds up every other request in that environment for 8 ms. At this size that's fine. For heavier work, move it to `worker_threads` or lower `maxConcurrencyPerEnvironment`. I set it to 96.

The following image shows a race in progress on Lambda-Ring.

![A hover car racing on the Lambda-Ring circuit, with the lap timer, speed and minimap on screen.](images/race-lambda.png)

## Step 6: Stream the leaderboard with Server-Sent Events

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

## Step 7: Deploy one function to three Regions

`scripts/aws/setup.sh` runs once. It creates three resources:

- an IAM role that can only write logs and call `GetItem`, `PutItem` and `Query` on the table
- a private, versioned S3 bucket for deployment packages, with a bucket policy that only allows Lambda to read objects for this function's revisions
- the `ghostline-runs` DynamoDB table with on-demand capacity, plus replicas in us-east-1 and ap-northeast-1

`scripts/aws/deploy.sh` uploads `dist/function.zip`, pins the S3 object version, and creates the function on its first run:

```bash
"${LW[@]}" create-web-function --function-name "$NAME" \
  --revision-config "{\"buildConfig\":$BUILD,\"serviceConfig\":$SERVICE}" \
  --endpoint-config '{"endpointName":"dev","endpointType":"HomeRegion","authType":"ApplicationManaged","autoDeploymentMode":"LatestRevision"}' >/dev/null
```

Then it creates the global endpoint:

```bash
"${LW[@]}" create-web-function-endpoint --function-name "$NAME" --endpoint-name global \
  --endpoint-type MultiRegion --regions $REGIONS --auth-type ApplicationManaged \
  --revision-weights "[{\"revisionId\":\"$REV\",\"weight\":100}]" >/dev/null
```

1. `LW` is `aws lambda-web --region eu-west-1`. You manage everything from the home Region.
2. The `dev` endpoint lives only in the home Region and picks up every new revision automatically.
3. The `global` endpoint spans all three Regions and only moves when you change its weights.
4. `ApplicationManaged` means the endpoint is public and the app handles its own auth. For an anonymous game, that's what I wanted.

I live in Berlin, but Europe (Frankfurt) isn't one of the five Regions where Web Functions launched, so Ireland is the home Region. From Germany, a warm request round trip took 36 to 45 ms. To check the routing, I resolved the global hostname with client subnets from the US and Japan, then called `/api/whoami` on each address. us-east-1 and ap-northeast-1 each answered with their own Region name, and the Tokyo replica already had the run I'd submitted in Ireland.

## Step 8: Change the physics with revisions

Revisions are immutable. Each deploy creates a new one, the `dev` endpoint switches to it, and the global endpoint stays where it was until you move it:

```bash
AWS_PROFILE=<your-profile> ./scripts/aws/deploy.sh            # dev only
AWS_PROFILE=<your-profile> CANARY=10 ./scripts/aws/deploy.sh  # 10 percent of global traffic
AWS_PROFILE=<your-profile> PROMOTE=1 ./scripts/aws/deploy.sh  # all global traffic
```

I needed this sooner than I expected. The first version of the handling snapped the steering to full lock and moved the car exactly where its nose pointed, and it felt stiff. Version 2 ramps the steering like a wheel and lets the car slide. A recording only drives the same line on the physics it was made with, so every ghost from version 1 would wander off the track under version 2. The server keys each board by physics version (`pankow@v2`), and version 1 runs stay in the table under their old keys.

I deployed version 2 to the `dev` endpoint and raced it there for about a day while the public game stayed on version 1. By the time I promoted it, six other drivers had posted times on the public game, and two of them had beaten mine on Pankow. When I promoted version 2, all of those times moved off the board, because their ghosts can't be driven on the new physics. A browser tab still running the old build sends `sim: 1` with its run, and the server answers `409` with a reload message.

## What I'd tell someone starting with Web Functions

- **Treat each execution environment as a server process that can go away at any time.** Module-scope caches and shared pollers pay off because up to 96 requests share them. Anything that must be shared across environments goes in DynamoDB.
- **Budget CPU per request.** Requests in one environment share an event loop, so measure your slowest handler (the `server-timing` header shows it per request) and move anything over a few milliseconds to `worker_threads`.
- **Design streams around the timeout.** Close them yourself before the timeout and send `retry`, so every reconnect is planned.
- **Version anything the client and server must agree on.** Revisions aren't pinned per user, so key data by version and reject old clients with a clear error.

## Trade-offs I'd flag before you copy this

- **The board shows the top 10.** Every driver tag's best run is stored, but the game only offers the top 10 per circuit, plus your own, as ghosts.
- **The endpoint has no auth and no rate limit.** Anyone can post a run under any driver tag. The time still has to come from a recording that drives it, but I'd add a rate limit before sharing the link widely. One browser can post under many tags, so it could fill the top 10 on its own.
- **The function scales to zero.** After an idle period, the first requests took 145 to 185 ms instead of about 40 ms. One request that landed on a brand-new environment took 0.7 seconds.
- **There are no WebSockets.** Lambda removes the `Upgrade` header, so libraries that need a WebSocket connection won't work. Realtime features need SSE for the server-to-browser direction and plain requests for the other.
- **It runs in Regions, not at the edge.** A multi-Region endpoint picks the closest of the Regions you deploy to, out of the five where Web Functions launched. Forcing a request from Germany to Tokyo took about 0.8 seconds round trip, so the routing matters. A custom domain or AWS WAF needs CloudFront in front of the endpoint.
- **Native packages must be built for Linux on Arm64.** If you bundle on a Mac, a package with a native binary, such as `sharp` (which `next/image` uses), can ship the macOS build and fail when the function loads it. Build or load-check the package in the Lambda Node.js 24 Arm64 container image.
- **Execution environments aren't sticky, and there can be many of them.** Anything you keep in memory exists separately in each environment. The circuit cache in this game is fine that way because every environment computes the same value. If you self-host Next.js, its incremental static regeneration (ISR) cache needs a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/next-config-js/incrementalCacheHandlerPath) for the same reason.
- **Don't canary a physics change.** Requests aren't pinned to a revision, so during a 90/10 split a page loaded from one revision can submit its run to the other. I promote physics changes in one step.
- **Teardown takes a few minutes.** The table can't be deleted while a replica removal is still running, so the teardown script waits for each replica.

## Cleaning up

To avoid ongoing charges, delete everything the scripts created. Run the teardown script from the repository root:

```bash
AWS_PROFILE=<your-profile> ./scripts/aws/teardown.sh
```

The script asks you to type the function name, then deletes both endpoints, the function, the table replicas and the table, the versioned code bucket, and the IAM role. It keeps the log groups under `/aws/lambda/web/`, so delete those in the Amazon CloudWatch console if you don't need them.

## Conclusion

LambdaLine is one Lambda web function in three Regions. It serves a 205 KB game, keeps every driver's best run as a few hundred bytes of key presses, streams the boards, and hands those recordings back as ghosts you can race as often as you like. The same idea works for any game where players compete against each other's past attempts, such as puzzle replays or speedrun splits.

[Play LambdaLine](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws), clone the [repository]({{REPO_URL}}), and if you beat the Pacer's 1:20.733 on Pankow, post your time in the comments.

## Resources

- [Announcing AWS Lambda Web Functions](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/)
- [AWS Lambda Web Functions product page](https://aws.amazon.com/lambda/lambda-web-functions/)
- [Lambda Web Functions in the AWS Lambda Developer Guide](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html)
- [DynamoDB global tables](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html)
- [LambdaLine source code]({{REPO_URL}})

{{AUTHOR_BIO}}
