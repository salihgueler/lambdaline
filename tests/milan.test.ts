import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { circuitById } from '../shared/circuits.ts';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';
import { GALLERIA, OCTAGON_APOTHEM, SKYLINE, buildSkylineModel, galleriaSite, placeGalleria } from '../client/src/game/milan.ts';

const track = circuitById('duomo')!.build();

test('the road runs through the Galleria with room to spare', () => {
  const { arm } = galleriaSite(track);
  // Sample to sample, plus the half slice the first and last one reach past their sample.
  const length = Math.abs(track.x[arm[arm.length - 1]] - track.x[arm[0]]) + 2;
  assert.ok(Math.abs(length - GALLERIA.armLength) < 2.5, `arm ${length}`);
  // 2.5 m between the road edge and each wall, for the car and the chase camera.
  assert.ok(GALLERIA.armWidth / 2 - TRACK_HALF_WIDTH >= 2.5);
  // The road under the arm is straight, so the arm's walls stay parallel to it.
  for (const i of arm) assert.ok(Math.abs(track.k[i]) < 1e-3, `curvature ${track.k[i]} at ${i}`);
});

test('nothing of the Galleria stands on the rest of the circuit', () => {
  const { arm, center } = galleriaSite(track);
  const inside = new Set(arm);
  const cx = track.x[center];
  const cz = track.z[center];
  const x0 = track.x[arm[0]] - 1;
  const x1 = track.x[arm[arm.length - 1]] + 1;
  const half = GALLERIA.armWidth / 2;
  const r = OCTAGON_APOTHEM / Math.cos(Math.PI / 8);
  const stubEnd = OCTAGON_APOTHEM + GALLERIA.stubLength + 2;
  /** Distance from (x, z) to an axis-aligned rectangle. */
  const rect = (x: number, z: number, xa: number, xb: number, za: number, zb: number): number =>
    Math.hypot(Math.max(xa - x, 0, x - xb), Math.max(za - z, 0, z - zb));
  // The road leads straight into each end arch, so it may come as close to the
  // arch's sides as it runs to the arm's walls inside.
  const clear = TRACK_HALF_WIDTH + 2;
  for (let i = 0; i < track.n; i++) {
    if (inside.has(i)) continue;
    const x = track.x[i];
    const z = track.z[i];
    const parts = [
      // Walls and roof walk on both sides of the arm, and the end arches' sides.
      rect(x, z, x0 - 2, x1 + 2, cz + half, cz + half + 7),
      rect(x, z, x0 - 2, x1 + 2, cz - half - 7, cz - half),
      // The octagon and the short north-south arm. In line with the arm the
      // road just carries on into it, so only what is beside the arm counts.
      Math.abs(z - cz) < half ? Infinity : Math.max(Math.hypot(x - cx, z - cz) - r, 0),
      rect(x, z, cx - half - 2, cx + half + 2, cz - stubEnd, cz + stubEnd),
    ];
    const d = Math.min(...parts);
    assert.ok(d > clear, `sample ${i} at (${x.toFixed(0)}, ${z.toFixed(0)}) is ${d.toFixed(1)} m from the Galleria`);
  }
});

test('the Galleria is life size, apart from its width', () => {
  const g = placeGalleria(track);
  const box = new THREE.Box3().setFromObject(g.getObjectByName('galleria-octagon')!, true);
  const { center } = galleriaSite(track);
  const top = box.max.y - track.y[center];
  // Ground to the lantern's base is 47.08 m. Our lantern is 4 m tall.
  assert.ok(Math.abs(top - (GALLERIA.lanternBase + 4)) < 0.5, `lantern top ${top}`);
});

test('the skyline towers are their real heights', () => {
  const model = buildSkylineModel();
  for (const [name, h] of Object.entries(SKYLINE)) {
    if (name === 'unicreditSpire') continue;
    const tower = model.getObjectByName(name);
    assert.ok(tower, name);
    const top = new THREE.Box3().setFromObject(tower, true).max.y;
    // Up to 1.6 m more for the aircraft warning light on the roof.
    assert.ok(top >= h - 0.5 && top <= h + 2, `${name} is ${top.toFixed(1)} m, expected ${h}`);
  }
});
