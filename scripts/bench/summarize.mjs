// Prints one line per snapshot from rehearsal.jsonl.
// Usage: node scripts/bench/summarize.mjs [path/to/rehearsal.jsonl]
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? new URL('../../bench-results/rehearsal.jsonl', import.meta.url);
const rows = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

console.log('time      stage  open  envs  busiest  avg  laps/s  429  rejected  errors  post_p50  replay_p50  failed/min');
for (const { at, stage, snap } of rows) {
  const envs = snap.environments;
  const busiest = Math.max(...envs.map((e) => e.streams));
  const avg = Math.round(snap.viewers.open / envs.length);
  const r = snap.runs;
  console.log(
    [at.slice(11, 19), stage, snap.viewers.open, envs.length, busiest, avg, r.perSecond, r.throttled, r.rejected, r.errors, r.p50, r.replayP50, snap.viewers.failuresPerMinute]
      .map(String)
      .join('  '),
  );
}
