# Benchmarks

The commands behind the numbers on slides 11, 12 and 13 of "Build interactive web apps with AWS Lambda" (SVS327). They measure the re:Invent copy (`lambdaline-reinvent`) under simulated traffic and the live game's CPU share.

## What you need

- `npm install` done in this repo. The traffic page is `scripts/traffic/server.ts`.
- Node 24 and the AWS CLI, with a profile for the account that runs `lambdaline-reinvent` (eu-west-1).
- Port 4646 free. Stop any traffic page you started yourself first.

## One command: run everything and open an HTML report

```
AWS_PROFILE=default npm run benchmark
```

It starts the traffic page, runs the rehearsal (about 10 minutes), stops the traffic page, runs the Logs Insights queries, builds `dist/function.zip`, then writes `bench-results/results-<time>/report.html` and opens it. `bench-results/` is gitignored.

Options go after `--`:

- `npm run benchmark -- --from scripts/bench/rehearsal-2026-11-25.jsonl` skips the rehearsal and reports on saved snapshots (about 5 seconds).
- `--no-package` skips the package build. `--no-open` writes the report without opening it.

The report also has a pricing section: the cost of the rehearsal and of the live game's last 7 days, from `platform.invokeReport`. It uses the US East (N. Virginia) Arm rates from the [Lambda pricing page](https://aws.amazon.com/lambda/pricing/?trk=7fcac8e0-008e-4fe0-8e3d-f72d7381e919&sc_channel=el) examples ($0.0000276944 per vCPU-second, $0.0000036667 per GB-second, $0.30 per million requests). Set `PRICE_VCPU_SECOND`, `PRICE_GB_SECOND` and `PRICE_PER_MILLION_REQUESTS` for other rates. Rehearsal cost appears only once its environments shut down, so right after a run it shows as pending; rerun with `--from bench-results/results-<time>/rehearsal.jsonl` about an hour later.

Don't run a canary deploy during a benchmark. A version split in the middle of a run mixes two builds into the numbers.

The steps below do the same thing by hand, from the repo root.

## Slide 11: viewers and environments (about 10 minutes)

1. Start the traffic page with the rehearsal ramp of 20 new viewers a second:

   ```
   TRAFFIC_RAMP=20 npm run traffic
   ```

   It targets the re:Invent copy's global endpoint and refuses the live game. The page is at http://127.0.0.1:4646 if you want to watch.

2. In a second terminal, run the rehearsal driver:

   ```
   node scripts/bench/rehearsal.mjs
   ```

   It sets 100 viewers at 5 laps a second for 2 minutes, then 500 at 10 laps a second for 3 minutes, then 1,000 at 10 laps a second for 4 minutes, and writes a snapshot every 10 seconds to `bench-results/rehearsal.jsonl`. At the end it sets viewers to 0.

3. Print the results, then stop the traffic page with Ctrl+C:

   ```
   node scripts/bench/summarize.mjs
   ```

Laps posted during the run go to the re:Invent copy's own table (`lambdaline-reinvent-runs`), not the live game's.

## Slide 12: cold start

Use the start and end times printed by `rehearsal.mjs`, with a few minutes either side:

```
./scripts/bench/queries.sh cold /aws/lambda/web/lambdaline-reinvent 2026-11-25T12:40:00Z 2026-11-25T12:58:00Z
```

Package size: run `npm run package` and check the size of `dist/function.zip`.

## Slide 13: CPU share

```
./scripts/bench/queries.sh cpu /aws/lambda/web/lambdaline 2026-11-18T12:45:00Z 2026-11-25T12:45:00Z
```

CPU share is `cpu / up`. Only environments that have shut down are counted, so for the rehearsal copy, wait an hour or so after the run before querying it.

## Results from 2026-11-25

The raw snapshots are in `rehearsal-2026-11-25.jsonl`. Run `node scripts/bench/summarize.mjs scripts/bench/rehearsal-2026-11-25.jsonl` to print them.

| Measure | 2026-11-25 | Deck |
|---|---|---|
| 100 viewers | 2 environments, busiest 79 | 2, busiest 75 |
| 500 viewers | 9 environments, busiest 96 | 9 |
| 1,000 viewers | 15 environments, busiest 96, average 67 | 15, average 67 |
| Throttled, rejected, network errors | 0, 0, 0 | 0, 0, 3 |
| Lap post p50 from the laptop | 115-180 ms | 120-180 ms |
| Server replay median | 1.7-2.0 ms | 1.8-2.2 ms |
| Cold start (15 inits) | p50 344 ms, p90 394 ms, worst 405 ms | 351, 399, 411 ms |
| `dist/function.zip` from main | 1,317,829 bytes (1.3 MB) | 1.2 MB |
| Live game CPU share, 7 days | 120,211 ms CPU over 54,182,318 ms up = 0.22% | 0.22% |

The package from main was bigger than the deployed copy (version 8973930) because main had 15 newer commits, including the Zurich, Las Vegas and Tokyo circuits.
