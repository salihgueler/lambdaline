import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { circuitById } from '../shared/circuits.ts';
import { SAMPLE_SPACING, TRACK_HALF_WIDTH } from '../shared/track.ts';
import { liveryById } from '../client/src/game/liveries.ts';
import {
  ALPS_DISTANCE,
  OLD_TOWN,
  PRIME_TOWER,
  QUAI,
  STEAMER,
  TRAM_LANE,
  buildPrimeTower,
  buildZurich,
  lakeShore,
  oldTownSite,
  quaiSite,
  steamerSites,
  waterLevel,
} from '../client/src/game/zurich.ts';

const track = circuitById('zurich')!.build();

test('the Lake Zurich circuit builds and its layout is pinned', () => {
  const def = circuitById('zurich')!;
  assert.equal(def.number, 6);
  assert.equal(def.name, 'Zurich');
  // Pinned like the others: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 833);
  assert.equal(Math.round(track.length), 1667);
});

test('the grid is on the west shore, heading down the lake away from the city', () => {
  // North-up map with world x = -screen x: down the lake is south-east, so z falls and x falls.
  assert.ok(track.tz[0] < -0.8, `tz ${track.tz[0]}`);
  assert.ok(track.tx[0] < -0.4, `tx ${track.tx[0]}`);
});

test('every landmark builds', () => {
  const zurich = buildZurich(track);
  for (const name of ['lake-zurich', 'quaibruecke', 'vbz-tram', 'zurich-old-town', 'prime-tower', 'uetliberg', 'alps', 'steamers']) {
    assert.ok(zurich.getObjectByName(name), `${name} missing`);
  }
});

test('the Quaibrücke carries the road round the city end, just before the start line', () => {
  const { span } = quaiSite(track);
  assert.ok(span.length * SAMPLE_SPACING > 60, `bridge ${span.length * SAMPLE_SPACING} m`);
  for (let n = 1; n < span.length; n++) assert.equal(span[n], span[n - 1] + 1, 'the bridge is one piece');
  // It reaches Bürkliplatz, a few metres before the line.
  assert.ok((track.n - 1 - span[span.length - 1]) * SAMPLE_SPACING < 25, `bridge ends ${(track.n - 1 - span[span.length - 1]) * SAMPLE_SPACING} m before the line`);
  // Its deck is wider than the road, and the tram lanes are off the road.
  assert.ok(QUAI.width / 2 > TRACK_HALF_WIDTH + 5);
  assert.ok(TRAM_LANE - 1.2 > TRACK_HALF_WIDTH, `tram ${TRAM_LANE - 1.2} m from the center line`);
});

test('the water lies well under the road everywhere', () => {
  const y = waterLevel(track);
  for (let i = 0; i < track.n; i++) assert.ok(track.y[i] - y > 10, `water ${track.y[i] - y} m under the road at ${i}`);
});

function inside(p: { x: number; z: number }, poly: Array<{ x: number; z: number }>): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

test('the lake fills the inside of the circuit and the steamers float on it, clear of the road', () => {
  const shore = lakeShore(track);
  // The shore stays off the road.
  for (const p of shore) {
    let best = Infinity;
    for (let i = 0; i < track.n; i++) best = Math.min(best, Math.hypot(track.x[i] - p.x, track.z[i] - p.z));
    assert.ok(best > TRACK_HALF_WIDTH, `shore ${best.toFixed(1)} m from the center line`);
  }
  for (const s of steamerSites()) {
    assert.ok(inside(s, shore), `steamer at ${s.x.toFixed(0)}, ${s.z.toFixed(0)} is not on the lake`);
    let best = Infinity;
    for (let i = 0; i < track.n; i++) best = Math.min(best, Math.hypot(track.x[i] - s.x, track.z[i] - s.z));
    assert.ok(best - TRACK_HALF_WIDTH > STEAMER.length / 2 + 5, `steamer ${(best - TRACK_HALF_WIDTH).toFixed(0)} m from the road`);
  }
});

test('the old town and Prime Tower stand past the bridge, well clear of the road', () => {
  const { position, yaw } = oldTownSite(track);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const boxes = [
    { x0: OLD_TOWN.left, x1: OLD_TOWN.right, z0: OLD_TOWN.back, z1: OLD_TOWN.front },
    // Prime Tower's pad, as placed in zurich.ts.
    { x0: -240 - 35, x1: -240 + 35, z0: OLD_TOWN.back - 140 - 35, z1: OLD_TOWN.back - 140 + 35 },
  ];
  for (let i = 0; i < track.n; i++) {
    // World to the old town's local frame (the inverse of rotation.y = yaw).
    const dx = track.x[i] - position.x;
    const dz = track.z[i] - position.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    for (const b of boxes) {
      const d = Math.hypot(Math.max(b.x0 - lx, 0, lx - b.x1), Math.max(b.z0 - lz, 0, lz - b.z1));
      assert.ok(d - QUAI.width / 2 > 20, `old town ${(d - QUAI.width / 2).toFixed(1)} m from the bridge edge at ${i}`);
    }
  }
});

test('Prime Tower is 126 m tall and grows as it rises', () => {
  const box = new THREE.Box3().setFromObject(buildPrimeTower());
  assert.ok(Math.abs(box.max.y - PRIME_TOWER.height - 2) < 0.5, `top ${box.max.y}`);
  assert.ok(box.max.x - box.min.x >= PRIME_TOWER.base, 'plan width');
});

test('the Alps are far off to the south, beyond the bottom of the lake', () => {
  const zurich = buildZurich(track);
  const alps = zurich.getObjectByName('alps')!;
  let zMin = Infinity;
  for (let i = 0; i < track.n; i++) zMin = Math.min(zMin, track.z[i]);
  assert.equal(alps.position.z, zMin - ALPS_DISTANCE);
  // Seen from the start line, the range sits low on the horizon.
  const top = new THREE.Box3().setFromObject(alps).max.y;
  const angle = (Math.atan2(top - track.y[0], track.z[0] - alps.position.z) * 180) / Math.PI;
  assert.ok(angle > 5 && angle < 16, `Alps ${angle.toFixed(1)} deg above the horizon`);
});

test('the Schweiz car wears the flag', () => {
  const car = liveryById('schweiz');
  assert.equal(car.id, 'schweiz');
  assert.equal(car.hull, 0xda291c);
  assert.deepEqual(car.wing, [0xda291c, 0xffffff, 0xda291c]);
});
