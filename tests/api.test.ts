import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitById } from '../shared/circuits.ts';
import { INPUT_UP, SIM_VERSION, replay } from '../shared/sim.ts';
import { createApp } from '../server/app.ts';
import { MemoryStore } from '../server/store.ts';

const CIRCUIT = 'pankow';
const now = () => Date.parse('2026-10-14T12:00:00Z');
const ID_A = '0d6f1d1c-6a1f-4a55-9a26-6e8c1d6b1a11';
const ID_B = '7b2c4e0a-1f3d-4b6e-8c9a-2d5e7f1a3b22';

function setup() {
  return createApp({ store: new MemoryStore(), region: 'test-1', version: 'test', now, liveIntervalMs: 50 });
}

async function post(app: ReturnType<typeof setup>['app'], body: unknown) {
  const res = await app.request('/api/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const track = circuitById(CIRCUIT)!.build();
const fast = pacerInputs(track, 1.12);
const slow = pacerInputs(track, 0.9);

test('a valid run is verified, timed by the server and ranked', async () => {
  const { app } = setup();
  const expected = replay(track, fast).ticks;
  const r = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast), claimedTicks: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.verified, true);
  assert.equal(r.json.ticks, expected, 'server ignores the claimed time');
  assert.equal(r.json.desync, true);
  const board = (await (await app.request(`/api/leaderboard?circuit=${CIRCUIT}`)).json()) as { entries: Array<{ playerId: string }> };
  assert.equal(board.entries[0].playerId, ID_A);
  assert.ok(board.entries.some((e) => e.playerId === 'pacer'));
});

test('a slower run never replaces a personal best', async () => {
  const { app } = setup();
  await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  const r = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(slow) });
  assert.equal(r.json.verified, true);
  assert.equal(r.json.personalBest, false);
  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(String(r.json.entry))}`)).json()) as { ticks: number };
  assert.equal(ghost.ticks, replay(track, fast).ticks);
});

type Board = { entries: Array<{ id: string; playerId: string; name: string; ticks: number }> };
const leaderboard = async (app: ReturnType<typeof setup>['app']) => (await (await app.request(`/api/leaderboard?circuit=${CIRCUIT}`)).json()) as Board;

test('each driver tag gets its own entry, and only a matching tag updates it', async () => {
  const { app } = setup();
  await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  const king = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'King', inputs: encodeInputs(slow) });
  assert.equal(king.json.personalBest, true, 'a new tag is a new entry, so its first run is its best');
  let board = await leaderboard(app);
  const mine = board.entries.filter((e) => e.playerId === ID_A);
  assert.deepEqual(mine.map((e) => [e.name, e.ticks]), [['Salih', replay(track, fast).ticks], ['King', replay(track, slow).ticks]]);

  // Same tag, different case: updates King's entry, but only when faster.
  const slower = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'king', inputs: encodeInputs(pacerInputs(track, 0.8)) });
  assert.equal(slower.json.personalBest, false);
  const faster = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'KING', inputs: encodeInputs(pacerInputs(track, 1.0)) });
  assert.equal(faster.json.personalBest, true);
  board = await leaderboard(app);
  assert.equal(board.entries.filter((e) => e.playerId === ID_A).length, 2);
  const kingEntry = board.entries.find((e) => e.id === king.json.entry)!;
  assert.equal(kingEntry.ticks, replay(track, pacerInputs(track, 1.0)).ticks);
  assert.equal(board.entries.find((e) => e.name === 'Salih')!.ticks, replay(track, fast).ticks, 'Salih is untouched');

  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(kingEntry.id)}`)).json()) as { name: string; ticks: number };
  assert.equal(ghost.ticks, kingEntry.ticks);
});

test('an entry stored before tags had their own entries keeps updating under its tag', async () => {
  const store = new MemoryStore();
  const { app } = createApp({ store, region: 'test-1', version: 'test', now, liveIntervalMs: 50 });
  const board = `${CIRCUIT}@v${SIM_VERSION}`;
  const slowTicks = replay(track, slow).ticks;
  await store.putIfFaster({ circuit: board, id: ID_A, playerId: ID_A, name: 'Salih', ticks: slowTicks, lapTicks: [], inputs: encodeInputs(slow), region: 'old', createdAt: 0 });
  const r = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'salih', inputs: encodeInputs(fast) });
  assert.equal(r.json.entry, ID_A);
  assert.equal(r.json.personalBest, true);
  const entries = (await leaderboard(app)).entries.filter((e) => e.playerId === ID_A);
  assert.deepEqual(entries.map((e) => [e.id, e.ticks]), [[ID_A, replay(track, fast).ticks]]);
});

test('unfinished, malformed and unknown-circuit runs are rejected', async () => {
  const { app } = setup();
  const dnf = await post(app, { circuit: CIRCUIT, playerId: ID_B, name: 'Bot', inputs: encodeInputs(new Uint8Array(600).fill(INPUT_UP)) });
  assert.equal(dnf.status, 422);
  assert.equal(dnf.json.verified, false);
  assert.equal((await post(app, { circuit: CIRCUIT, playerId: ID_B, name: 'Bot', inputs: 'not base64!' })).status, 400);
  assert.equal((await post(app, { circuit: 'nowhere', playerId: ID_B, name: 'Bot', inputs: encodeInputs(fast) })).status, 400);
  assert.equal((await post(app, { circuit: CIRCUIT, playerId: 'pacer', name: 'Bot', inputs: encodeInputs(fast) })).status, 400);
  assert.equal((await post(app, { circuit: CIRCUIT, playerId: ID_B, name: '<script>', inputs: encodeInputs(fast) })).status, 400);
});

test('live stream says hello and pushes a new run', async () => {
  const { app } = setup();
  const res = await app.request(`/api/live?circuit=${CIRCUIT}`);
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
  await post(app, { circuit: CIRCUIT, playerId: ID_B, name: 'Ana', inputs: encodeInputs(fast) });
  assert.ok(await read('"name":"Ana"'));
  await reader.cancel();
});

test('the circuit list has all nine circuits with their Pacer times', async () => {
  const { app } = setup();
  const body = (await (await app.request('/api/circuits')).json()) as { circuits: Array<{ id: string; pacerTicks: number; length: number }> };
  assert.deepEqual(
    body.circuits.map((c) => c.id),
    ['pankow', 'lambda', 'bucket', 'duomo', 'malmo', 'zurich', 'vegas', 'tokyo', 'birmingham'],
  );
  for (const c of body.circuits) assert.ok(c.pacerTicks > 0 && c.length > 900, c.id);
});

test('each circuit has its own board, and a run only counts on its own circuit', async () => {
  const { app } = setup();
  const ok = await post(app, { circuit: 'pankow', playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  assert.equal(ok.status, 200);
  const pankow = (await (await app.request('/api/leaderboard?circuit=pankow')).json()) as { entries: Array<{ playerId: string }> };
  assert.ok(pankow.entries.some((e) => e.playerId === ID_A), 'the run is on its own board');
  const lambda = (await (await app.request('/api/leaderboard?circuit=lambda')).json()) as { entries: Array<{ playerId: string }> };
  assert.deepEqual(
    lambda.entries.map((e) => e.playerId),
    ['pacer'],
  );
  // The same inputs replayed on the λ circuit hit walls and never finish.
  const wrong = await post(app, { circuit: 'lambda', playerId: ID_B, name: 'Bot', inputs: encodeInputs(fast) });
  assert.equal(wrong.status, 422);
});

test('a run from an older physics version is refused instead of mis-timed', async () => {
  const { app } = setup();
  const old = await post(app, { circuit: CIRCUIT, sim: 1, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  assert.equal(old.status, 409);
  const current = await post(app, { circuit: CIRCUIT, sim: SIM_VERSION, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  assert.equal(current.status, 200);
});

test('a run keeps the car it was driven in, and its ghost hands it back', async () => {
  const { app } = setup();
  const r = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast), car: 'italia' });
  assert.equal(r.status, 200);
  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(String(r.json.entry))}`)).json()) as { car?: string };
  assert.equal(ghost.car, 'italia');
});

test('the car is optional for older clients, and an unknown car is refused', async () => {
  const { app } = setup();
  const none = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  assert.equal(none.status, 200);
  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(String(none.json.entry))}`)).json()) as { car?: string };
  assert.equal(ghost.car, undefined);
  for (const car of ['ferrari', '', 42, { id: 'kiro' }]) {
    const bad = await post(app, { circuit: CIRCUIT, playerId: ID_B, name: 'Other', inputs: encodeInputs(fast), car });
    assert.equal(bad.status, 400, `car ${JSON.stringify(car)}`);
    assert.equal(bad.json.error, 'unknown car');
  }
});

test('a run keeps its body shape apart from its paint, and its ghost hands both back', async () => {
  const { app } = setup();
  const r = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast), car: 'vegas', body: 'manta' });
  assert.equal(r.status, 200);
  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(String(r.json.entry))}`)).json()) as { car?: string; body?: string };
  assert.equal(ghost.car, 'vegas');
  assert.equal(ghost.body, 'manta');
});

test('the body is optional for older clients, and an unknown body is refused', async () => {
  const { app } = setup();
  const none = await post(app, { circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast), car: 'kiro' });
  assert.equal(none.status, 200);
  const ghost = (await (await app.request(`/api/ghost/${CIRCUIT}/${encodeURIComponent(String(none.json.entry))}`)).json()) as { body?: string };
  assert.equal(ghost.body, undefined);
  for (const body of ['batmobile', '', 7, ['halo']]) {
    const bad = await post(app, { circuit: CIRCUIT, playerId: ID_B, name: 'Other', inputs: encodeInputs(fast), body });
    assert.equal(bad.status, 400, `body ${JSON.stringify(body)}`);
    assert.equal(bad.json.error, 'unknown body');
  }
});
