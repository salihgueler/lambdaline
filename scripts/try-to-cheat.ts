// Try to post a fake lap time and watch the server refuse it.
//
// The run is throttle-only: the car accelerates straight ahead, hits the first wall and never
// finishes. The request claims a finishing time of 0:20.000 anyway. The server ignores the claim,
// replays the inputs with the same physics the browser uses, and answers 422.
//
// Usage: npx tsx scripts/try-to-cheat.ts [base-url] [circuit]
// Nothing is written to the leaderboard: a run that does not finish is never stored.

import { randomUUID } from 'node:crypto';
import { encodeInputs } from '../shared/codec.ts';
import { INPUT_UP, SIM_VERSION, TICK_RATE, formatTicks } from '../shared/sim.ts';

const base = (process.argv[2] ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const circuit = process.argv[3] ?? 'pankow';

// 50 seconds of full throttle and nothing else.
const inputs = new Uint8Array(TICK_RATE * 50).fill(INPUT_UP);
const claimedTicks = TICK_RATE * 20;

const res = await fetch(`${base}/api/runs`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    circuit,
    sim: SIM_VERSION,
    playerId: randomUUID(),
    name: 'cheater',
    inputs: encodeInputs(inputs),
    claimedTicks,
  }),
});

const body = (await res.json()) as { reason?: string; error?: string; replayedTicks?: number; replayMs?: number; region?: string };
console.log(`claimed ${formatTicks(claimedTicks)} on ${circuit}, sent ${inputs.length} ticks (${encodeInputs(inputs).length} bytes)`);
console.log(`${res.status} ${body.reason ?? body.error ?? 'unexpected response'}`);
if (body.replayMs !== undefined) {
  console.log(`replayed ${body.replayedTicks} ticks in ${body.replayMs.toFixed(2)} ms in ${body.region}`);
}
console.log(`server-timing: ${res.headers.get('server-timing') ?? 'none'}`);
