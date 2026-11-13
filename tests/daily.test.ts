import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitById } from '../shared/circuits.ts';
import { SIM_VERSION, replay } from '../shared/sim.ts';
import { createApp } from '../server/app.ts';
import { dayFormatter, parsePeriod } from '../server/day.ts';
import { MemoryStore } from '../server/store.ts';

const CIRCUIT = 'pankow';
const ID_A = '0d6f1d1c-6a1f-4a55-9a26-6e8c1d6b1a11';
const ID_B = '7b2c4e0a-1f3d-4b6e-8c9a-2d5e7f1a3b22';
const track = circuitById(CIRCUIT)!.build();
const fast = pacerInputs(track, 1.12);
const slow = pacerInputs(track, 0.9);

type Board = { day: string; entries: Array<{ id: string; playerId: string; ticks: number }> };

/** An app whose clock the test moves. */
function setup(start: string) {
  let t = Date.parse(start);
  const store = new MemoryStore();
  const { app } = createApp({ store, region: 'test-1', version: 'test', now: () => t, liveIntervalMs: 50 });
  const post = async (body: unknown) => {
    const res = await app.request('/api/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const board = async (period: string) => (await (await app.request(`/api/leaderboard?circuit=${CIRCUIT}&period=${period}`)).json()) as Board;
  return { app, store, post, board, setTime: (iso: string) => (t = Date.parse(iso)) };
}

const players = (b: Board) => b.entries.filter((e) => e.playerId !== 'pacer').map((e) => e.playerId);

test('the day turns over at midnight Milan time, not UTC', () => {
  const day = dayFormatter('Europe/Rome');
  // 23:30 UTC on 21 October is 01:30 on 22 October in Milan (CEST).
  assert.equal(day(Date.parse('2026-10-21T23:30:00Z')), '2026-10-22');
  assert.equal(day(Date.parse('2026-10-21T21:59:00Z')), '2026-10-21');
  assert.throws(() => dayFormatter('Mars/Olympus'), RangeError);
});

test('period must be all, today or missing', () => {
  assert.equal(parsePeriod(undefined), 'all');
  assert.equal(parsePeriod('all'), 'all');
  assert.equal(parsePeriod('today'), 'today');
  assert.equal(parsePeriod('week'), null);
});

test("a run counts on today's board and all time, and the next day starts empty", async () => {
  const { post, board, setTime } = setup('2026-10-22T10:00:00Z');
  const r = await post({ circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.today, { day: '2026-10-22', rank: 1, personalBest: true });
  assert.deepEqual(players(await board('today')), [ID_A]);
  assert.deepEqual(players(await board('all')), [ID_A]);

  setTime('2026-10-23T09:00:00Z');
  const today = await board('today');
  assert.equal(today.day, '2026-10-23');
  assert.deepEqual(players(today), [], 'yesterday is gone from today');
  assert.ok(today.entries.some((e) => e.playerId === 'pacer'), 'the Pacer is always there to beat');
  assert.deepEqual(players(await board('all')), [ID_A], 'all time keeps it');
});

test("a slower run today is today's best but leaves the all-time best alone", async () => {
  const { app, post, board, setTime } = setup('2026-10-22T10:00:00Z');
  await post({ circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  setTime('2026-10-23T10:00:00Z');
  const r = await post({ circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(slow) });
  assert.equal(r.json.personalBest, false);
  assert.equal((r.json.today as { personalBest: boolean }).personalBest, true);
  const fastTicks = replay(track, fast).ticks;
  const slowTicks = replay(track, slow).ticks;
  assert.equal((await board('all')).entries.find((e) => e.playerId === ID_A)?.ticks, fastTicks);
  assert.equal((await board('today')).entries.find((e) => e.playerId === ID_A)?.ticks, slowTicks);
  // Each board hands back its own ghost.
  const entry = encodeURIComponent(String(r.json.entry));
  const ghost = async (period: string) => ((await (await app.request(`/api/ghost/${CIRCUIT}/${entry}?period=${period}`)).json()) as { ticks: number }).ticks;
  assert.equal(await ghost('today'), slowTicks);
  assert.equal(await ghost('all'), fastTicks);
});

test("today's rank counts only today's runs", async () => {
  const { post, setTime } = setup('2026-10-22T10:00:00Z');
  await post({ circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  setTime('2026-10-23T10:00:00Z');
  const r = await post({ circuit: CIRCUIT, playerId: ID_B, name: 'Other', inputs: encodeInputs(slow) });
  const pacerFaster = replay(track, pacerInputs(track)).ticks < replay(track, slow).ticks ? 1 : 0;
  assert.equal((r.json.today as { rank: number }).rank, 1 + pacerFaster);
  assert.ok((r.json.rank as number) > (r.json.today as { rank: number }).rank, 'all time has the faster run from yesterday');
});

test('daily entries expire a week after their day; all-time ones never do', async () => {
  const { store, post } = setup('2026-10-22T10:00:00Z');
  const r = await post({ circuit: CIRCUIT, playerId: ID_A, name: 'Salih', inputs: encodeInputs(fast) });
  const entry = String(r.json.entry);
  const keys = (await Promise.all([store.getRun(`${CIRCUIT}@v${SIM_VERSION}@2026-10-22`, entry), store.getRun(`${CIRCUIT}@v${SIM_VERSION}`, entry)])).map((x) => x?.expiresAt);
  const at = Date.parse('2026-10-22T10:00:00Z') / 1000;
  assert.ok(keys[0] !== undefined && keys[0] > at + 7 * 86_400 && keys[0] <= at + 8 * 86_400, `daily expiresAt ${keys[0]}`);
  assert.equal(keys[1], undefined);
});

test('an unknown period is refused on every board route', async () => {
  const { app } = setup('2026-10-22T10:00:00Z');
  for (const path of [`/api/leaderboard?circuit=${CIRCUIT}&period=week`, `/api/ghost/${CIRCUIT}/pacer?period=week`, `/api/live?circuit=${CIRCUIT}&period=week`]) {
    const res = await app.request(path);
    assert.equal(res.status, 400, path);
  }
});
