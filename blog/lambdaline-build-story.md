# How I built a game where you race yourself and others running on Lambda Web Functions

If you've met me, you know I'm into gaming. I have been either building 2D games or text-based games to showcase the cool stuff you can build on AWS. Recently I wanted to build a three.js game, so when AWS announced [AWS Lambda Web Functions](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/), I thought "Why not build a racing game where you race yourself and others?" and built LambdaLine.

LambdaLine is a hover-car time trial game working fully in the browser. You race your own best run and other players' best runs, which the game replays as see-through cars next to yours. Racing games call these cars ghosts.

There are three circuits. The Großer Preis von Pankow (inspired by my neighborhood) is a procedural track over rolling hills, Lambda-Ring traces the AWS Lambda λ, and S3 Bucket Speedway follows the Amazon Simple Storage Service (Amazon S3) bucket icon. [Play it here](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws). A run takes under a minute and a half.

{{HERO_GIF: 8 to 10 second clip of a race start with many ghosts selected, showing the cars fanning out of the grid. Alt text: "A LambdaLine race with translucent ghost cars spreading out from the start grid."}}

The whole backend is one Lambda web function, served from three AWS Regions behind one URL. In this post you'll see:

- how Lambda Web Functions runs a plain Node.js server with no handler or adapter
- how a run becomes a few hundred bytes of key presses, and how those bytes become a ghost
- how the same function serves the game, saves runs and streams a live leaderboard
- how to deploy your own copy to three Regions and ship a breaking change with revisions

The [source code is on GitHub](https://github.com/salihgueler/lambdaline).

## How Lambda Web Functions works

With Lambda Web Functions, you deploy a regular HTTP server. Lambda starts it and tells it where to listen through the `AWS_LAMBDA_HTTP_ENDPOINT` environment variable. If you've run a web framework on Lambda before, you put an adapter such as the [AWS Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) between the framework and the function handler. A web function runs the framework's own server instead. AWS names Express, Hono, Fastify, Next.js and React Router as examples. I've only tested Hono.

One execution environment handles many requests at the same time, and you pay for active CPU, for memory while the environment exists, and for requests. Each deploy creates an immutable revision, and endpoints decide which revision gets traffic. A home Region endpoint can follow the latest revision. A multi-Region endpoint sends each request to the Region with the lowest latency, out of the Regions you deploy to. Responses can stream, which matters because web functions don't run WebSockets.

This game uses four parts of Web Functions:

- one function serves both the Vite client and the API
- one database poller per environment feeds every live leaderboard in it
- streaming responses carry the board over Server-Sent Events (SSE)
- a `dev` endpoint gets each new revision before the public game does

## How the pieces connect

![Architecture: the player's browser calls one global endpoint, which sends each request to the web function in Europe (Ireland), US East (N. Virginia) or Asia Pacific (Tokyo). Each function reads and writes its local DynamoDB replica, and a global table replicates runs between them.](images/architecture.png)

In each Region, the same function serves the game files and the API, and reads and writes the local replica of an Amazon DynamoDB global table. A setup script creates the table once. There's no other compute in the project.

## How I built it

Everything is TypeScript (my favorite). The frontend is React and Vite with three.js, the server is [Hono](https://hono.dev/), and a `shared/` folder holds the track builder and the physics that both sides run. Each part below links to its file, and [docs/how-it-works.md](https://github.com/salihgueler/lambdaline/blob/main/docs/how-it-works.md) has the longer version with code.

### The tracks are built from code

Every track is a closed centerline that [`shared/circuits.ts`](https://github.com/salihgueler/lambdaline/blob/main/shared/circuits.ts) builds when the game loads, so there's no track file to download or keep in sync. For the two logo circuits, I drew the outline on a grid and gave each corner a radius. Pankow comes from a generator with a fixed seed, and I kept the layout I liked by keeping the seed.

The game ships no textures, 3D models or sound files. The sky and the ghost cars are GLSL shaders and the engine sound comes from the Web Audio API, so the whole client is 205 KB after Brotli compression.

### A run is a recording of key presses

The simulation runs at a fixed 60 ticks per second and reads one byte of input per tick. Physics never reads the wall clock, so the frame rate only changes how smoothly the game draws. These are the constants in [`shared/sim.ts`](https://github.com/salihgueler/lambdaline/blob/main/shared/sim.ts):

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

1. Five bits per tick cover throttle, brake, left, right and drift.
2. `MAX_TICKS` caps how long a run can be, which also caps how much CPU one run can cost the server.

Most of a run is the same key held for many ticks, so [`shared/codec.ts`](https://github.com/salihgueler/lambdaline/blob/main/shared/codec.ts) stores it as run-length encoded pairs of value and count:

```ts
export function encodeInputs(inputs: ArrayLike<number>): string {
  const pairs: number[] = [];
  let i = 0;
  while (i < inputs.length) {
    const v = inputs[i] & INPUT_MASK;
    let run = 1;
    while (i + run < inputs.length && (inputs[i + run] & INPUT_MASK) === v && run < 255) run++;
    pairs.push(v, run);
    i += run;
  }
  return toBase64Url(Uint8Array.from(pairs));
}
```

Holding the throttle down a straight for two seconds becomes two bytes. My best run on Pankow, 1:03.917, is 3,835 ticks in 478 bytes.

The physics must give the same result in every JavaScript engine, so [`shared/dmath.ts`](https://github.com/salihgueler/lambdaline/blob/main/shared/dmath.ts) rebuilds `Math.sin`, `Math.cos` and `Math.atan2` from basic arithmetic. I haven't tested Firefox or Safari against Lambda yet.

### A recording becomes a ghost

Ghosts are cheap because a run is a recording of key presses. When you pick drivers on the title screen, the browser downloads their recordings and [`client/src/game/engine.ts`](https://github.com/salihgueler/lambdaline/blob/main/client/src/game/engine.ts) drives each one through the same `step()` function as your car, one byte per tick:

```ts
for (const g of this.ghosts) {
  g.prev = cloneState(g.state);
  const t = g.state.tick;
  step(track, g.state, t < g.data.inputs.length ? g.data.inputs[t] : 0);
}
```

A ghost is a car whose next input comes from a recording instead of a keyboard. When the recording runs out, the ghost coasts. Each driver tag keeps one ghost per circuit, its best run, and a new tag gets its own place on the board.

Before the race, the game drives every recording once and stores how far along the lap each ghost was at each tick. That takes a few milliseconds per ghost and powers the live gap on screen. You can select the whole board, so each ghost fades when many others are within 7 m of it.

The following image shows the title screen on Lambda-Ring. The board plays in the background, and the badge in the lower right names the Region that answered.

![LambdaLine title screen with the Lambda-Ring circuit, its leaderboard and a badge that says served by eu-west-1.](images/title-lambda.png)

### One plain Node.js server serves everything

[`server/index.ts`](https://github.com/salihgueler/lambdaline/blob/main/server/index.ts) listens on the address Lambda provides and falls back to loopback, so the same file runs on my laptop and on Lambda:

```ts
// Bind exactly what Lambda gives us. The fallback is loopback for local runs.
const [host, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? '127.0.0.1:8787').split(':');
const server = serve({ fetch: app.fetch, hostname: host, port: Number(port) }, () => {
  console.log(JSON.stringify({ msg: 'listening', host, port: Number(port), region, version, store: store.kind, staticFiles: files }));
});
```

The server builds the circuits on the first request, because it has to start listening within about 10 seconds. [`server/static.ts`](https://github.com/salihgueler/lambdaline/blob/main/server/static.ts) serves the Vite build from the same package. Hashed files under `/assets/` get a one-year cache, and `index.html` revalidates on every load, so players get a new revision on their next visit.

Each execution environment is a long-lived Node.js process, and you can watch one being reused on the live game:

```bash
curl https://wbbn17qdbf81f1zj.lambda-web.global.on.aws/api/whoami
```

```json
{"region":"eu-west-1","version":"2c02bc2","store":"dynamodb","environmentAgeSeconds":16334,"requestsServed":142,"liveConnections":2}
```

When I ran it three times in a row, `requestsServed` went from 142 to 143 to 144, and the same environment, about four and a half hours old, answered all three. The counter is a module-level variable, so it lives as long as the environment does. `liveConnections` counts the open leaderboard streams in that environment.

### The server drives every run before it counts

When you finish, the browser posts your recording to `POST /api/runs`. [`server/app.ts`](https://github.com/salihgueler/lambdaline/blob/main/server/app.ts) drives it through the same physics and uses its own tick count as your time:

```ts
// The official time comes from replaying the inputs here, never from the client.
const { track } = circuit(id);
const t0 = performance.now();
const result = replay(track, inputs);
const replayMs = performance.now() - t0;
c.header('server-timing', `replay;dur=${replayMs.toFixed(2)}`);
// ...
if (!result.finished) {
  return c.json({ verified: false, reason: 'the replay did not cross the finish line', replayedTicks: result.ticks, replayMs, region }, 422);
}
```

On a warm environment, the replay took 1.2 to 2.1 ms per run, and the `server-timing` header puts that number on the finish card. Then [`server/dynamo-store.ts`](https://github.com/salihgueler/lambdaline/blob/main/server/dynamo-store.ts) saves the run with a conditional write:

```ts
// A slower run never overwrites the entry's best one, even if two
// requests for the same entry race each other.
ConditionExpression: 'attribute_not_exists(sk) OR ticks > :t',
ExpressionAttributeValues: { ':t': run.ticks },
```

The stored recording is the ghost, so saving a run and publishing its ghost are one write.

This also means nobody can post a made-up time. [`scripts/try-to-cheat.ts`](https://github.com/salihgueler/lambdaline/blob/main/scripts/try-to-cheat.ts) claims 20 seconds with a recording of full throttle and no steering, and gets a `422` because the car never crosses the finish line.

{{FINISH_CARD_IMAGE: finish card after a Pankow run, with the "Replayed on Lambda in eu-west-1 in X ms" line and the rank visible. Alt text: "The LambdaLine finish card showing the lap times, the rank and the time Lambda took to replay the run."}}

### The leaderboard streams over SSE

Every browser on the title screen keeps an `/api/live` stream open, and a new best time shows up on everyone's board within a few seconds. Instead of one DynamoDB query per viewer, [`server/live.ts`](https://github.com/salihgueler/lambdaline/blob/main/server/live.ts) runs one poller per circuit in each environment. It queries every two seconds and only sends the board when it changes. The function timeout is 300 seconds and covers the whole stream, so the stream route in `server/app.ts` closes each stream itself:

```ts
// Close politely before the revision timeout so the browser reconnects
// on its own schedule instead of seeing a cut stream.
const closeAt = Date.now() + 240_000;
try {
  while (open && Date.now() < closeAt) {
    // ... send queued board updates, or a keep-alive every 15 seconds
  }
  if (open) await stream.writeSSE({ event: 'bye', data: '{}', retry: 500 });
} finally {
  unsubscribe();
}
```

`retry: 500` tells the browser's `EventSource` to reconnect after half a second, so a viewer never sees a dropped stream.

The following image shows a race in progress on Lambda-Ring.

![A hover car racing on the Lambda-Ring circuit, with the lap timer, speed and minimap on screen.](images/race-lambda.png)

## Deploy your own copy

You need:

- an AWS account with permissions to create Lambda web functions, DynamoDB tables, S3 buckets and AWS Identity and Access Management (IAM) roles
- an AWS Command Line Interface (AWS CLI) profile with credentials for that account
- Node.js 24, which is the runtime Lambda Web Functions use

Clone the repository and run the game locally first. This starts the API and the Vite dev server on `http://127.0.0.1:5173`, with an in-memory store, so you don't need AWS access yet:

```bash
npm install
npm run dev
```

The deploy scripts are TypeScript too, written with the AWS SDK for JavaScript. Create the AWS resources once with [`scripts/aws/setup.ts`](https://github.com/salihgueler/lambdaline/blob/main/scripts/aws/setup.ts). It creates an IAM role that can only write logs and read and write the table, a private versioned S3 bucket for deployment packages, and the `ghostline-runs` table with replicas in us-east-1 and ap-northeast-1. It's safe to run again.

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/setup.ts
```

Build the package and deploy it:

```bash
npm run package
AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts
```

[`scripts/aws/deploy.ts`](https://github.com/salihgueler/lambdaline/blob/main/scripts/aws/deploy.ts) uploads the package and describes a revision with the `@aws-sdk/client-lambda-web` client:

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

The build config says what to run and the service config says how to run it. `maxConcurrencyPerEnvironment` is how many requests one environment takes at once, and `timeoutSeconds` also caps every SSE stream. The bucket is versioned, so `versionId` pins the revision to this exact upload.

On the first run, the script creates the function together with a `dev` endpoint:

```ts
const created = await lambdaWeb.send(
  new CreateWebFunctionCommand({
    functionName,
    revisionConfig: { buildConfig, serviceConfig },
    endpointConfig: { endpointName: 'dev', endpointType: 'HomeRegion', authType: 'ApplicationManaged', autoDeploymentMode: 'LatestRevision' },
  }),
);
```

`dev` lives in the home Region and follows every new revision on its own. `ApplicationManaged` means the endpoint is public and the app handles its own auth. Then one more call makes the game multi-Region:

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

The client points at the home Region, so you manage all three Regions from there. I live in Berlin, but Europe (Frankfurt) isn't one of the five Regions where Web Functions launched, so Ireland is the home Region. The script prints both domain names when the endpoints are active, and the [README](https://github.com/salihgueler/lambdaline#readme) lists the settings you can change.

## Ship a breaking change with revisions

Within a day of putting the game online, six other drivers had posted times, and two of them had beaten mine on Pankow. By then I was already changing the physics. The first version snapped the steering to full lock and moved the car exactly where its nose pointed, and it felt stiff. Version 2 ramps the steering like a wheel and lets the car slide.

A recording only drives the same line on the physics it was made with, so every version 1 ghost would wander off the track on version 2. The server keys each board by physics version (`pankow@v2`), and a tab still running the old build gets a `409` asking the player to reload. After the first deploy, `deploy.ts` only moves `dev`, and the global endpoint waits until you promote:

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts            # dev only
AWS_PROFILE=<your-profile> PROMOTE=1 npx tsx scripts/aws/deploy.ts  # all global traffic
```

Promoting is one weight change on the global endpoint:

```ts
const weights = nextWeights(global.revisionWeights ?? [], revisionId, move);
await lambdaWeb.send(new UpdateWebFunctionEndpointCommand({ functionName, endpointName: 'global', revisionWeights: weights }));
```

With `PROMOTE=1`, the weights are `[{ revisionId, weight: 100 }]`.

I raced version 2 on `dev` for about a day while the public game stayed on version 1, then promoted it, and every one of those times dropped off the public boards. They're still in the table under the old keys. The script also takes `CANARY=10` for a 10 percent split, but I don't use it for physics changes, because requests aren't pinned to a revision and a page loaded from one revision can submit its run to the other.

## Good to know when you build this

- **Each execution environment is a server process that can go away at any time.** Module-level caches pay off because up to 96 requests share them here, but anything every environment must see goes in DynamoDB. A self-hosted Next.js app needs a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/next-config-js/incrementalCacheHandlerPath) for the same reason.
- **Requests in one environment share an event loop.** The first run driven in a new environment took up to 8.4 ms while V8 compiled the simulation, and other requests waited for it. Move anything heavy to `worker_threads` or lower `maxConcurrencyPerEnvironment`.
- **Realtime goes over SSE.** Web Functions don't run WebSockets, so use SSE from server to browser and plain requests the other way. Close streams yourself before the timeout.
- **Requests go to the Region with the lowest latency you deploy to.** A request I forced from Germany to Tokyo took about 0.8 seconds round trip, so the routing matters. A custom domain or AWS WAF needs Amazon CloudFront in front of the endpoint.
- **The function scales to zero.** After an idle period, the first requests took 145 to 185 ms instead of about 40 ms, and one request on a brand-new environment took 0.7 seconds.
- **Native packages must be built for Linux on Arm64.** Bundled on a Mac, a package like `sharp` can ship its macOS binary and fail when the function loads it. Load-check the package in the Lambda Node.js 24 Arm64 container image.
- **The endpoint has no auth and no rate limit.** Anyone can post under any driver tag, so one browser could fill the top 10. I'd add a rate limit before sharing the link widely.

## Clean up

To avoid ongoing charges, run the teardown script:

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/teardown.ts
```

It asks you to type the function name, then deletes the endpoints, the function, the table and its replicas, the code bucket and the IAM role. It takes a few minutes because it waits for each replica removal. Delete the log groups under `/aws/lambda/web/` in the Amazon CloudWatch console if you don't need them.

## Conclusion

LambdaLine is one Lambda web function in three Regions. Every best run is a few hundred bytes of key presses, which the server drives once to set the time and your browser drives again as a ghost. The same idea works for any game where players compete against each other's past attempts, such as puzzle replays or speedrun splits.

The version 2 boards are still short. [Play LambdaLine](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws), and if you beat the Pacer's 1:20.733 on Pankow, post your time in the comments.

## Resources

- [Announcing AWS Lambda Web Functions](https://aws.amazon.com/blogs/aws/announcing-aws-lambda-web-functions-for-fast-consistent-web-app-performance-anywhere/)
- [AWS Lambda Web Functions product page](https://aws.amazon.com/lambda/lambda-web-functions/)
- [Lambda Web Functions in the AWS Lambda Developer Guide](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html)
- [DynamoDB global tables](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html)
- [LambdaLine source code](https://github.com/salihgueler/lambdaline)

{{AUTHOR_BIO}}
