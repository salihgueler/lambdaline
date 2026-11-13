# LambdaLine

A hover-car time trial in the browser where you race yourself and others. Every finished run is stored as a recording of key presses, and the game replays other players' best runs as see-through cars next to yours. Racing games call these cars ghosts.

The whole backend is one [AWS Lambda web function](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html) served from three AWS Regions behind one URL, with an Amazon DynamoDB global table for the runs.

[Play it](https://wbbn17qdbf81f1zj.lambda-web.global.on.aws). [docs/how-it-works.md](docs/how-it-works.md) explains each part of the code.

## Project layout

| Folder | What's in it |
|---|---|
| `client/` | React, Vite and three.js game client |
| `server/` | Hono server: API, live leaderboard over Server-Sent Events, static file serving |
| `shared/` | Track builder, physics and input codec that the client and the server both run |
| `scripts/aws/` | `setup.ts`, `deploy.ts` and `teardown.ts`, written with the AWS SDK for JavaScript |
| `tests/` | Node.js test runner tests |

## Run it locally

You need Node.js 24.

```bash
npm install
npm run dev
```

This starts the API on `127.0.0.1:8787` and the Vite dev server on `http://127.0.0.1:5173`. Without `TABLE_NAME` set, the server uses an in-memory store, so you don't need AWS access. Both bind to loopback only.

To point the local client at a deployed API instead, set `LAMBDALINE_API`:

```bash
LAMBDALINE_API=https://<your-endpoint> npm run dev:client
```

Other commands:

```bash
npm test          # unit tests
npm run build     # type check, client build and server bundle into dist/
npm start         # run the built server on 127.0.0.1:8787
npm run package   # build, then write dist/function.zip for Lambda
```

At an event booth, open the game with `?booth` (for example `/?circuit=duomo&booth`). The last driver to finish then becomes the default ghost, so the next person in line races them. A booth also opens on today's board. To hold an event build on one circuit, set `LOCKED_CIRCUIT` in `shared/circuits.ts` to its id. The title screen then opens on it and disables the other tabs. Set it back to `null` afterwards.

Each circuit has a daily board next to the all-time one. Every verified run goes on both, and the daily board starts empty at midnight Europe/Stockholm time. Set `DAILY_TIME_ZONE` to another IANA zone to move the cutoff. Daily entries carry `expiresAt`, so the table's TTL deletes them about a week later. The API takes `period=today` on `/api/leaderboard`, `/api/live` and `/api/ghost`.

## Deploy to AWS

You need:

- an AWS account with permissions to create Lambda web functions, DynamoDB tables, S3 buckets and IAM roles
- Node.js 24 and `npm install` run once (the scripts use the AWS SDK for JavaScript from the project's dev dependencies)
- a named AWS CLI profile with credentials for that account, which the scripts read through `AWS_PROFILE`
- Lambda Web Functions in your Regions. The scripts deploy to Europe (Ireland), US East (N. Virginia) and Asia Pacific (Tokyo) by default. Lambda Web Functions launched in those three plus US East (Ohio) and US West (Oregon), so pick from these five if you change them with the [settings](#settings) below.

### 1. Create the AWS resources once

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/setup.ts
```

This creates:

- an IAM role, `lambdaline-web-role`, that can only write the function's logs and call `GetItem`, `PutItem` and `Query` on the table
- a private, versioned S3 bucket for deployment packages, readable only by Lambda for this function
- the `lambdaline-runs` DynamoDB table with on-demand capacity and replicas in the other Regions

The script skips anything that already exists, so it's safe to run again.

### 2. Build and deploy

```bash
npm run package
AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts
```

The first run creates the web function with two endpoints and prints their domain names:

- `dev`, in the home Region only, which follows every new revision
- `global`, a multi-Region endpoint that sends each request to the Region with the lowest latency

### 3. Ship later changes

Every deploy creates a new immutable revision. The `dev` endpoint picks it up on its own. The `global` endpoint only moves when you ask:

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/deploy.ts            # dev only
AWS_PROFILE=<your-profile> CANARY=10 npx tsx scripts/aws/deploy.ts  # 10 percent of global traffic
AWS_PROFILE=<your-profile> PROMOTE=1 npx tsx scripts/aws/deploy.ts  # all global traffic
```

Don't use `CANARY` for a physics change. Requests aren't pinned to a revision, so a page loaded from one revision can submit its run to the other, and the server refuses runs recorded with different physics.

The script checks the flags before it uploads anything:

- `CANARY` takes a whole percent from 1 to 99, and `PROMOTE` only takes `1`. Setting both is an error.
- A canary splits traffic with the revision that serves the most global traffic now. If the global endpoint has no other revision to split with, the script stops instead of quietly sending all traffic to the new one.
- On the very first deploy, `CANARY` is ignored, because the new revision is the only one there is.

### Settings

All three scripts read these environment variables:

| Variable | Default | Used by |
|---|---|---|
| `AWS_PROFILE` | none, required | all |
| `HOME_REGION` | `eu-west-1` | all |
| `REPLICAS` | `us-east-1 ap-northeast-1` | `setup.ts`, `teardown.ts` |
| `REGIONS` | `HOME_REGION` plus `REPLICAS` | `deploy.ts` |
| `FUNCTION_NAME` | `lambdaline` | all |
| `TABLE_NAME` | `lambdaline-runs` | all |
| `CODE_BUCKET` | `<function>-code-<account>-<home Region>` | all |

If you set `REGIONS` yourself, keep it equal to `HOME_REGION` plus `REPLICAS`, so every Region the endpoint serves has a local table replica.

## Clean up

```bash
AWS_PROFILE=<your-profile> npx tsx scripts/aws/teardown.ts
```

The script asks you to type the function name, then deletes both endpoints, the function, the table replicas and the table, the code bucket and the IAM role. It waits for each replica removal and for the table to be gone, so it takes a few minutes, and you can run `setup.ts` again straight after. Anything that's already gone is skipped, and any other error stops the script. It keeps the log groups under `/aws/lambda/web/`, so delete those in the Amazon CloudWatch console if you don't need them.

## License

MIT. See [LICENSE](LICENSE).
