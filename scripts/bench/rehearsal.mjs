// Drives the traffic page through the Oct 28 rehearsal stages and logs a snapshot every 10 s.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4646';
const OUT_DIR = new URL('../../bench-results/', import.meta.url);
mkdirSync(OUT_DIR, { recursive: true });
const OUT = new URL('rehearsal.jsonl', OUT_DIR);
const STAGES = [
  { viewers: 100, runsPerSecond: 5, seconds: 120 },
  { viewers: 500, runsPerSecond: 10, seconds: 180 },
  { viewers: 1000, runsPerSecond: 10, seconds: 240 },
];

async function control(body) {
  const res = await fetch(`${BASE}/control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`control ${res.status}`);
}

let latest = null;
const events = await fetch(`${BASE}/events`);
(async () => {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of events.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (line.startsWith('data: ')) latest = JSON.parse(line.slice(6));
    }
  }
})().catch(() => {});

writeFileSync(OUT, '');
console.log(`start ${new Date().toISOString()}`);
for (const stage of STAGES) {
  await control({ viewers: stage.viewers, runsPerSecond: stage.runsPerSecond });
  console.log(`stage ${stage.viewers} viewers, ${stage.runsPerSecond} laps/s at ${new Date().toISOString()}`);
  for (let t = 0; t < stage.seconds; t += 10) {
    await new Promise((r) => setTimeout(r, 10_000));
    appendFileSync(OUT, `${JSON.stringify({ at: new Date().toISOString(), stage: stage.viewers, snap: latest })}\n`);
  }
}
await control({ viewers: 0, runsPerSecond: 0 });
console.log(`end ${new Date().toISOString()}`);
process.exit(0);
