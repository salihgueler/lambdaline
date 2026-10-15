# Keeping a racing leaderboard honest with AWS Lambda Web Functions

Today I drove three laps of the Großer Preis von Pankow in {{V2_TIME}}. That put me {{GAP_TO_PACER}} seconds ahead of the Pacer, the autopilot that sets a reference time on every circuit, and at the top of the board. The board only means something if nobody can open the browser's developer tools and post 0:30.000 instead.

So my browser never sends a lap time. It sends the {{V2_TICKS}} ticks of input I recorded, one byte per tick (a tick is 1/60 of a second), and a Node.js server running on AWS Lambda Web Functions replays them with the same physics code before the run reaches the leaderboard. My whole run packed down to {{V2_BYTES}} bytes.

{{HERO_GIF: 8 to 10 second clip of a race start with many ghosts selected, showing the cars fanning out of the grid. Alt text: "A LambdaLine race with translucent ghost cars spreading out from the start grid."}}

In this walkthrough, you build the same setup: a TypeScript game whose server replays every run, served from three AWS Regions behind one URL. It's a 300-level post. You should be comfortable with Node.js and the AWS Command Line Interface (AWS CLI).

By the end, you'll know how to:

- serve a Vite build and its API from one deployment
- run an existing Node.js HTTP server on Lambda Web Functions without a handler or adapter
- keep CPU work from slowing down other requests that share an execution environment
- stream live updates to many viewers over Server-Sent Events with one database poller
- serve one URL from three Regions and roll out a breaking change safely

You can [play LambdaLine](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws) and read the [source code on GitHub]({{REPO_URL}}).

## The game

LambdaLine is a three.js time-trial racer with three circuits. Großer Preis von Pankow is a procedural layout with sweepers over rolling hills. Lambda-Ring traces the outline of the AWS Lambda λ, so it has one long diagonal and a hairpin at every tip. S3 Bucket Speedway follows the outline of the Amazon Simple Storage Service (Amazon S3) bucket icon and is mostly long straights. You pick any number of ghosts from the board. Ghosts are other players' fastest runs, replayed in your browser.

Apart from the IBM Plex Mono font, the game ships no textures, 3D models or sound files. The sky, the cloud sea and the ghost cars are GLSL shaders, the hover cars are extruded shapes built in code, the signs are drawn on a canvas at load time, and the engine sound is synthesized with the Web Audio API. The whole client is 205 KB after Brotli compression, which matters later because the function serves it.

Everything is TypeScript. The client is React and Vite, the server is [Hono](https://hono.dev/), and one `shared/` folder holds the simulation that both sides run.

The following image shows the title screen on Lambda-Ring. The badge in the lower right names the Region that answered and the round trip in milliseconds.

![LambdaLine title screen with the Lambda-Ring circuit, its leaderboard and a badge that says served by eu-west-1.](images/title-lambda.png)

## Why Lambda Web Functions fit this game

With [AWS Lambda Web Functions](https://aws.amazon.com/lambda/lambda-web-functions/), you deploy a regular Node.js HTTP server. Lambda tells the server where to listen through the `AWS_LAMBDA_HTTP_ENDPOINT` environment variable, and one execution environment handles many requests at the same time. You pay for active CPU, for memory while the environment exists, and for requests. The [launch post](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/) has the full picture.

If you've run server-side rendering on Lambda before, you put an adapter such as the [AWS Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) between your framework and the function handler. A Web Function runs the framework's own production server instead. AWS names Express, Hono, Fastify, Next.js and React Router as examples. I've only tested Hono, so check your framework's start command before you plan around it.

Five properties made it the right home for this game:

- **One deployment holds the whole app.** The function serves the built Vite client and the API from the same package, so there's no separate bucket or content delivery network (CDN) to set up for a small app.
- **The same server runs locally and on Lambda.** There's no handler function and no adapter. I test with `node dist/index.js` and ship the same file.
- **Live leaderboards are cheap to hold open.** Browsers keep a Server-Sent Events (SSE) stream open that sits idle most of the time, and idle connections use almost no CPU.
- **Verification is a short CPU burst.** Replaying a three-lap run takes a few milliseconds, and the environment stays warm for the next one.
- **One URL covers three Regions.** A multi-Region endpoint routes each player to the closest Region, and an Amazon DynamoDB global table gives each Region a local copy of the leaderboard.

## How the pieces connect

{{ARCHITECTURE_IMAGE: export docs/architecture.excalidraw to PNG and add alt text}}

The browser talks to one global endpoint. Latency-based routing sends each request to Europe (Ireland), US East (N. Virginia) or Asia Pacific (Tokyo). In each Region, the web function serves the game files from its own deployment package and replays submitted runs. It reads and writes the local replica of a DynamoDB global table called `ghostline-runs`.

I skipped Amazon CloudFront on purpose. The client is 205 KB after Brotli compression, so the function serves it from its own deployment package. `npm run package` puts the Vite build in a `client/` folder next to `index.js` in `function.zip`. This is the route in `server/static.ts` that serves it:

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
3. The build script writes a Brotli copy of every client file, and `load()` reads each file once per execution environment and keeps it in memory. Later requests in that environment don't touch the disk.
4. In development, the Vite dev server proxies `/api` to the local Node.js server. The client calls relative URLs everywhere, with no API base URL to configure per environment and no cross-origin requests.

For a game with large textures, I'd put CloudFront in front of the static files and leave only `/api/*` to the function. With origin access control (OAC) on the Web Function endpoint, only your distribution can call it.

## Prerequisites

- An AWS account with permissions to create Lambda web functions, DynamoDB tables, S3 buckets and AWS Identity and Access Management (IAM) roles
- A version of the AWS CLI that includes the `aws lambda-web` commands
- Node.js 24, because Lambda Web Functions run Node.js 24 on Arm64
- Docker, if you want to load-check the package in the Lambda container image before you deploy

## Step 1: Make the simulation deterministic

A replay only proves something if the browser and the server compute the same bits. The simulation runs at a fixed 60 ticks per second, and each tick consumes one byte of input. The constants live in `shared/sim.ts`:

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
2. Five bits per tick cover throttle, brake, left, right and drift. Any other bit makes the server reject the log.
3. `MAX_TICKS` caps how much CPU one submission can cost.

Trigonometry needs care. The ECMAScript specification lets each engine choose its own precision for `Math.sin`, `Math.cos` and `Math.atan2`, so a run could finish a tick later on the server than in the browser. `shared/dmath.ts` rebuilds them from Taylor series that use only basic arithmetic and `Math.sqrt`, which IEEE 754 defines exactly. The Pacer finishes in the same tick count on my Mac and in the Lambda Node.js 24 Arm64 image. The server also logs a warning whenever a browser's time and the replay disagree, and so far it has fired only for my own tampered tests. I haven't run a controlled test in Firefox or Safari.

Input logs are run-length encoded (`shared/codec.ts`). My run is {{V2_BYTES}} bytes, and the worst case, the Pacer on Lambda-Ring, is about 6 KB.

## Step 2: Write a plain Node.js server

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

You can see execution environment reuse on the live game. Call `/api/whoami` a few times:

```bash
curl https://wbbn17qdbf81f1zj.lambda-web.global.on.aws/api/whoami
```

```json
{"region":"eu-west-1","version":"70b6976","store":"dynamodb","environmentAgeSeconds":12,"requestsServed":7,"liveConnections":1}
```

When I ran it three times in a row, `requestsServed` went from 7 to 8 to 9 while `environmentAgeSeconds` stayed at 12, so the same process answered all three. The counter is a module-level variable. It survives between requests and resets when Lambda starts a new environment.

## Step 3: Replay every run before it counts

`POST /api/runs` receives the circuit id, the physics version, the player id, a driver tag and the encoded input log. The body is capped at 48 KB. This is the core of the route in `server/app.ts`:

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

const stored = await store.putIfFaster({
  circuit: board(id),
  playerId,
  name,
  ticks: result.ticks,
  lapTicks: result.lapTicks,
  inputs: encodeInputs(inputs.subarray(0, result.ticks)),
  region,
  createdAt: now(),
});
```

1. A run recorded with different physics would replay to a different time, so the server refuses it with a `409` before replaying anything. Step 6 shows when that happens.
2. `circuit(id)` builds the track and the Pacer run once per execution environment and keeps them in a `Map`. Every later request in that environment reuses them.
3. The client sends the time it saw, but only to log a desync. The server's tick count is the official time.
4. A run that never crosses the finish line gets a `422`. You can trigger one yourself at the end of this step.
5. `board(id)` turns `pankow` into `pankow@v2`, so each physics version has its own leaderboard. `putIfFaster` is a conditional write: `attribute_not_exists(sk) OR ticks > :t`. DynamoDB rejects a slower run from the same player, even when two requests race each other.
6. The `server-timing` header lets the finish card show how long the replay took on Lambda.

The following image shows the finish card. The line under the time comes from the `server-timing` header on the response.

{{FINISH_CARD_IMAGE: finish card after a v2 Pankow run, with the "Replayed on Lambda in eu-west-1 in X ms" line and the rank visible. Alt text: "The LambdaLine finish card showing the lap times, the rank and the time Lambda took to replay the run."}}

To watch the check fail, run the cheat script from the repository. It sends 50 seconds of full throttle with no steering and claims a time of 0:20.000:

```bash
npx tsx scripts/try-to-cheat.ts https://wbbn17qdbf81f1zj.lambda-web.global.on.aws
```

```text
claimed 0:20.000 on pankow, sent 3000 ticks (32 bytes)
422 the replay did not cross the finish line
replayed 3000 ticks in 3.93 ms in eu-west-1
server-timing: replay;dur=3.93
```

The server never looks at the claimed time. It replays the 3,000 ticks, sees that the car never reaches the finish line, and refuses the run without writing anything. A real run carries the same header. Open your browser's developer tools, finish a race, and select the `POST /api/runs` request. Chrome shows the replay time in its Timing tab.

{{DEVTOOLS_IMAGE: Chrome developer tools, Network panel, the POST /api/runs request selected with the Timing tab open, showing the "replay" server timing entry. Alt text: "Chrome developer tools showing the replay server timing for a submitted run."}}

Once an environment had warmed up, valid replays took between 1.2 and 2.1 ms on Lambda in my tests. The first replay in a new environment took up to 8.4 ms while V8 compiled the simulation. That work runs on the environment's shared event loop, so an 8 ms replay holds up every other request in that environment for 8 ms. At this size, that's fine. For heavier validation, move the work to `worker_threads` or lower `maxConcurrencyPerEnvironment`. I set it to 96.

The following image shows a race in progress on Lambda-Ring.

![A hover car racing on the Lambda-Ring circuit, with the lap timer, speed and minimap on screen.](images/race-lambda.png)

## Step 4: Stream the leaderboard with Server-Sent Events

Web Functions don't support WebSocket upgrades, but responses stream, so SSE works without extra setup. Every browser on the title screen holds a `/api/live` stream. Instead of one DynamoDB query per viewer, all viewers in an environment share one poller per circuit. This is the guard in `server/live.ts`:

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
2. A run accepted in the same environment is pushed to its viewers immediately. Runs from other environments or Regions show up on the next poll, after DynamoDB replicates them.
3. The board is only sent when it changes, so an idle stream carries only a keep-alive comment every 15 seconds.

The function's timeout is 300 seconds, and that limit applies to the whole stream. The server closes each stream at 240 seconds with `retry: 500`, so the browser reconnects on its own schedule instead of seeing a cut connection.

I tried to measure how many streams share one environment by opening 60 at once. The connection counter showed only zero or one per environment, because the streams spread out. I can't tell you how dense the packing gets under real traffic yet.

## Step 5: Create the function and a multi-Region endpoint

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

## Step 6: Ship a change with revisions and weights

Revisions are immutable. Each deploy creates a new one, the `dev` endpoint switches to it, and the global endpoint stays where it was until you move it:

```bash
AWS_PROFILE=<your-profile> ./scripts/aws/deploy.sh            # dev only
AWS_PROFILE=<your-profile> CANARY=10 ./scripts/aws/deploy.sh  # 10 percent of global traffic
AWS_PROFILE=<your-profile> PROMOTE=1 ./scripts/aws/deploy.sh  # all global traffic
```

I used this for the physics change. The first version snapped the steering to full lock and moved the car exactly where its nose pointed, which felt stiff. Version 2 ramps the steering and lets the car slide. A run only replays against the physics it was driven with, so the server keys each board by physics version (`pankow@v2`), and old runs stay in the table under their old keys. I deployed version 2 to the `dev` endpoint first and raced it there while the public game stayed on version 1. Then `PROMOTE=1` moved the global endpoint. A browser tab still running the old build sends `sim: 1` with its run, and the server answers `409` with a reload message instead of timing the run against the wrong physics.

## What I'd tell someone starting with Web Functions

- **Treat each execution environment as a server process that can go away at any time.** Module-scope caches and shared pollers pay off because up to 96 requests share them. Anything that must be shared across environments goes in DynamoDB.
- **Budget CPU per request.** Requests in one environment share an event loop, so measure your slowest handler (the `server-timing` header shows it per request) and move anything over a few milliseconds to `worker_threads`.
- **Design streams around the timeout.** Close them yourself before the timeout and send `retry`, so every reconnect is planned.
- **Version anything the client and server must agree on.** Revisions aren't pinned per user, so key data by version and reject old clients with a clear error.

## Trade-offs I'd flag before you copy this

- **The endpoint has no auth and no rate limit.** Anyone can post a run under any driver tag. The time still has to come from a valid replay, but I'd set a rate limit on the endpoint before sharing the link widely.
- **The function scales to zero.** After an idle period, the first requests took 145 to 185 ms instead of about 40 ms. One request that landed on a brand-new environment took 0.7 seconds.
- **There are no WebSockets.** Lambda removes the `Upgrade` header, so libraries that need a WebSocket connection won't work. Realtime features need SSE for the server-to-browser direction and plain requests for the other.
- **It runs in Regions, not at the edge.** A multi-Region endpoint picks the closest of the Regions you deploy to, out of the five where Web Functions launched. Europe (Frankfurt) isn't one of them. Forcing a request from Germany to Tokyo took about 0.8 seconds round trip, so the routing matters. A custom domain or AWS WAF needs CloudFront in front of the endpoint.
- **Native packages must be built for Linux on Arm64.** If you bundle on a Mac, a package with a native binary, such as `sharp` (which `next/image` uses), can ship the macOS build and fail when the function loads it. I hit this with a PDF library on another project. Build or load-check the package in the Lambda Node.js 24 Arm64 container image.
- **Execution environments aren't sticky, and there can be many of them.** Anything you keep in memory, such as a cache or a session, exists separately in each environment. The circuit cache in this game is fine that way because every environment computes the same value. Shared state belongs in a store like DynamoDB. If you self-host Next.js, its incremental static regeneration (ISR) cache needs a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/next-config-js/incrementalCacheHandlerPath) for the same reason.
- **Don't canary a physics change.** Requests aren't pinned to a revision, so during a 90/10 split a page loaded from one revision can submit its run to the other. I promote physics changes in one step.
- **Teardown takes a few minutes.** Removing DynamoDB replicas isn't instant, and the table can't be deleted while a replica removal is still running. My first teardown script waited a fixed 60 seconds and silently left the table behind. The current version waits for each replica.

## Cleaning up

To avoid ongoing charges, delete everything the scripts created. Run the teardown script from the repository root:

```bash
AWS_PROFILE=<your-profile> ./scripts/aws/teardown.sh
```

The script asks you to type the function name, then deletes both endpoints, the function, the table replicas and the table, the versioned code bucket, and the IAM role. It keeps the log groups under `/aws/lambda/web/`, so delete those in the Amazon CloudWatch console if you don't need them.

## Conclusion

The browser plays the game, and the server decides what counts. A few milliseconds of replay on a Lambda web function turns {{V2_BYTES}} bytes of key presses into an official time, and one global endpoint serves that check from the Region closest to the player. The same pattern fits anything where the client can't be trusted with the result, such as puzzle scores or speedrun timers.

[Play LambdaLine](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws), clone the [repository]({{REPO_URL}}), and if you beat {{V2_TIME}} on Pankow, post your time in the comments.

## Resources

- [Announcing AWS Lambda Web Functions](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/)
- [AWS Lambda Web Functions product page](https://aws.amazon.com/lambda/lambda-web-functions/)
- [Lambda Web Functions in the AWS Lambda Developer Guide](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html)
- [DynamoDB global tables](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html)
- [LambdaLine source code]({{REPO_URL}})

{{AUTHOR_BIO}}
