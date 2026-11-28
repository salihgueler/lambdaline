import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeInputs, encodeInputs } from '../shared/codec.ts';
import { dcos, dsin, datan2 } from '../shared/dmath.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { CIRCUITS, circuitById } from '../shared/circuits.ts';
import { INPUT_DRIFT, INPUT_LEFT, INPUT_UP, MAX_TICKS, initialState, replay, step } from '../shared/sim.ts';
import { generateTrack } from '../shared/track.ts';

const pankow = () => circuitById('pankow')!.build();

test('deterministic trig stays within 1e-11 of Math', () => {
  for (let a = -20; a <= 20; a += 0.0137) {
    assert.ok(Math.abs(dsin(a) - Math.sin(a)) < 1e-11, `sin ${a}`);
    assert.ok(Math.abs(dcos(a) - Math.cos(a)) < 1e-11, `cos ${a}`);
  }
  for (let y = -3; y <= 3; y += 0.37) for (let x = -3; x <= 3; x += 0.41) assert.ok(Math.abs(datan2(y, x) - Math.atan2(y, x)) < 1e-11);
});

test('every circuit is built identically and the pacer finishes it', () => {
  for (const c of CIRCUITS) {
    const a = c.build();
    const b = c.build();
    assert.deepEqual(a.x, b.x);
    assert.ok(a.length > 900 && a.length < 1900, `${c.id} length ${a.length}`);
    const run = replay(a, pacerInputs(a));
    assert.ok(run.finished, `pacer DNF on ${c.id}`);
  }
});

test('Pankow is the layout first raced on 2026-10-14', () => {
  // Same seed, same generator. Lap times also depend on SIM_VERSION, so only the layout is pinned.
  const t = pankow();
  assert.equal(t.n, 646);
  assert.equal(Math.round(t.length), 1292);
});

test('the Duomo layout is pinned, so its board stays valid', () => {
  // Changing the outline would make every stored Duomo run replay differently.
  const t = circuitById('duomo')!.build();
  assert.equal(t.n, 700);
  assert.equal(Math.round(t.length), 1401);
});

test('steering ramps like a wheel instead of snapping to full lock', () => {
  const t = pankow();
  const s = initialState(t);
  for (let i = 0; i < 90; i++) step(t, s, INPUT_UP);
  step(t, s, INPUT_UP | INPUT_LEFT);
  assert.ok(s.steerPos > 0 && s.steerPos < 0.2, `one tick of steering gave ${s.steerPos}`);
  for (let i = 0; i < 30; i++) step(t, s, INPUT_UP | INPUT_LEFT);
  assert.equal(s.steerPos, 1);
  // The nose leads the direction of travel through the turn.
  assert.ok(s.slip > 0.01, `slip ${s.slip}`);
});

test('random layouts stay drivable across many seeds', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const t = generateTrack(seed * 7919);
    assert.ok(replay(t, pacerInputs(t)).finished, `pacer DNF on seed ${seed}`);
  }
});

test('replaying the same inputs always gives the same time', () => {
  const track = pankow();
  const inputs = pacerInputs(track, 1.1);
  const first = replay(track, inputs);
  for (let i = 0; i < 5; i++) assert.deepEqual(replay(track, inputs), first);
});

test('codec round-trips and rejects junk', () => {
  const track = circuitById('bucket')!.build();
  const inputs = pacerInputs(track);
  const enc = encodeInputs(inputs);
  assert.deepEqual(decodeInputs(enc), inputs);
  assert.ok(enc.length < 12_000, `encoded ${enc.length} chars`);
  assert.equal(decodeInputs(''), null);
  assert.equal(decodeInputs('!!!!'), null);
  assert.equal(decodeInputs('QAE'), null); // bytes [64, 1]: an unknown input bit
  // More than the tick cap.
  assert.equal(decodeInputs(encodeInputs(new Uint8Array(MAX_TICKS + 1).fill(INPUT_UP))), null);
});

test('holding throttle and drifting into a wall never finishes', () => {
  const track = pankow();
  const r = replay(track, new Uint8Array(4000).fill(INPUT_UP | INPUT_LEFT | INPUT_DRIFT));
  assert.equal(r.finished, false);
});
