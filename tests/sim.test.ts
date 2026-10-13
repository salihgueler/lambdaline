import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeInputs, encodeInputs } from '../shared/codec.ts';
import { dcos, dsin, datan2 } from '../shared/dmath.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitFor } from '../shared/seed.ts';
import { INPUT_DRIFT, INPUT_LEFT, INPUT_UP, MAX_TICKS, replay } from '../shared/sim.ts';
import { generateTrack } from '../shared/track.ts';

const dates = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 9, 13) + i * 86_400_000).toISOString().slice(0, 10));

test('deterministic trig stays within 1e-11 of Math', () => {
  for (let a = -20; a <= 20; a += 0.0137) {
    assert.ok(Math.abs(dsin(a) - Math.sin(a)) < 1e-11, `sin ${a}`);
    assert.ok(Math.abs(dcos(a) - Math.cos(a)) < 1e-11, `cos ${a}`);
  }
  for (let y = -3; y <= 3; y += 0.37) for (let x = -3; x <= 3; x += 0.41) assert.ok(Math.abs(datan2(y, x) - Math.atan2(y, x)) < 1e-11);
});

test('every daily circuit is generated identically and the pacer finishes it', () => {
  for (const date of dates) {
    const { seed } = circuitFor(date);
    const a = generateTrack(seed);
    const b = generateTrack(seed);
    assert.deepEqual(a.x, b.x);
    assert.ok(a.length > 900 && a.length < 1700, `length ${a.length}`);
    const run = replay(a, pacerInputs(a));
    assert.ok(run.finished, `pacer DNF on ${date}`);
  }
});

test('replaying the same inputs always gives the same time', () => {
  const track = generateTrack(circuitFor('2026-10-13').seed);
  const inputs = pacerInputs(track, 1.1);
  const first = replay(track, inputs);
  for (let i = 0; i < 5; i++) assert.deepEqual(replay(track, inputs), first);
});

test('codec round-trips and rejects junk', () => {
  const track = generateTrack(circuitFor('2026-10-14').seed);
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
  const track = generateTrack(circuitFor('2026-10-13').seed);
  const r = replay(track, new Uint8Array(4000).fill(INPUT_UP | INPUT_LEFT | INPUT_DRIFT));
  assert.equal(r.finished, false);
});
