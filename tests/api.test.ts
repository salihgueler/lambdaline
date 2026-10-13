import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitFor } from '../shared/seed.ts';
import { INPUT_UP, replay } from '../shared/sim.ts';
import { generateTrack } from '../shared/track.ts';
import { createApp } from '../server/app.ts';
import { MemoryStore } from '../server/store.ts';

const DATE = '2026-10-13';
const now = () => Date.parse(`${DATE}T12:00:00Z`);
const ID_A = '0d6f1d1c-6a1f-4a55-9a26-6e8c1d6b1a11';
const ID_B = '7b2c4e0a-1f3d-4b6e-8c9a-2d5e7f1a3b22';

function setup() {
  return createApp({ store: new MemoryStore(), region: 'test-1', version: 'test', now, liveIntervalMs: 50 });
}

async function post(app: ReturnType<typeof setup>['app'], body: unknown) {
  const res = await app.request('/api/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const track = generateTrack(circuitFor(DATE).seed);
const fast = pacerInputs(track, 1.12);
const slow = pacerInputs(track, 0.9);

test('a valid run is verified, timed by the server and ranked', async () => {
  const { app } = setup();
  const expected = replay(track, fast).ticks;
  const r = await post(app, { date: DATE, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast), claimedTicks: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.verified, true);
  assert.equal(r.json.ticks, expected, 'server ignores the claimed time');
  assert.equal(r.json.desync, true);
  const board = (await (await app.request(`/api/leaderboard?date=${DATE}`)).json()) as { entries: Array<{ playerId: string }> };
  assert.equal(board.entries[0].playerId, ID_A);
  assert.ok(board.entries.some((e) => e.playerId === 'pacer'));
});

test('a slower run never replaces a personal best', async () => {
  const { app } = setup();
  await post(app, { date: DATE, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  const r = await post(app, { date: DATE, playerId: ID_A, name: 'Salih', inputs: encodeInputs(slow) });
  assert.equal(r.json.verified, true);
  assert.equal(r.json.personalBest, false);
  const ghost = (await (await app.request(`/api/ghost/${DATE}/${ID_A}`)).json()) as { ticks: number };
  assert.equal(ghost.ticks, replay(track, fast).ticks);
});

test('unfinished, malformed and out-of-window runs are rejected', async () => {
  const { app } = setup();
  const dnf = await post(app, { date: DATE, playerId: ID_B, name: 'Bot', inputs: encodeInputs(new Uint8Array(600).fill(INPUT_UP)) });
  assert.equal(dnf.status, 422);
  assert.equal(dnf.json.verified, false);
  assert.equal((await post(app, { date: DATE, playerId: ID_B, name: 'Bot', inputs: 'not base64!' })).status, 400);
  assert.equal((await post(app, { date: '2026-10-01', playerId: ID_B, name: 'Bot', inputs: encodeInputs(fast) })).status, 400);
  assert.equal((await post(app, { date: DATE, playerId: 'pacer', name: 'Bot', inputs: encodeInputs(fast) })).status, 400);
  assert.equal((await post(app, { date: DATE, playerId: ID_B, name: '<script>', inputs: encodeInputs(fast) })).status, 400);
});

test('live stream says hello and pushes a new run', async () => {
  const { app } = setup();
  const res = await app.request(`/api/live?date=${DATE}`);
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let text = '';
  const read = async (needle: string) => {
    const deadline = Date.now() + 3000;
    while (!text.includes(needle) && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      text += dec.decode(value);
    }
    return text.includes(needle);
  };
  assert.ok(await read('event: hello'));
  assert.ok(await read('event: leaderboard'));
  await post(app, { date: DATE, playerId: ID_B, name: 'Ana', inputs: encodeInputs(fast) });
  assert.ok(await read('"name":"Ana"'));
  await reader.cancel();
});
