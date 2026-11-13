import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DUOMO, DUOMO_PIAZZA, buildDuomoModel, duomoSite } from '../client/src/game/landmarks.ts';
import { galleriaSite } from '../client/src/game/milan.ts';
import { circuitById } from '../shared/circuits.ts';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';

test('the Duomo piazza stays well clear of the road', () => {
  const track = circuitById('duomo')!.build();
  const { position, yaw } = duomoSite(track);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const half = DUOMO_PIAZZA.width / 2;
  for (let i = 0; i < track.n; i++) {
    // World to the piazza's local frame.
    const dx = track.x[i] - position.x;
    const dz = track.z[i] - position.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const d = Math.hypot(Math.max(-half - lx, 0, lx - half), Math.max(DUOMO_PIAZZA.back - lz, 0, lz - DUOMO_PIAZZA.front));
    assert.ok(d - TRACK_HALF_WIDTH > 20, `piazza ${(d - TRACK_HALF_WIDTH).toFixed(1)} m from the road at ${i}`);
  }
});

test('coming out of the Galleria the facade is ahead and faces you', () => {
  const track = circuitById('duomo')!.build();
  const { arm } = galleriaSite(track);
  const exit = arm[arm.length - 1];
  const { position, yaw } = duomoSite(track);
  const dx = position.x - track.x[exit];
  const dz = position.z - track.z[exit];
  // The straight runs along +x, so the angle off the heading is atan(|dz| / dx).
  const off = (Math.atan2(Math.abs(dz), dx) * 180) / Math.PI;
  assert.ok(dx > 0 && off < 30, `facade ${off.toFixed(0)} deg off the heading`);
  // The facade's normal is local +z; it should point back toward the arch.
  const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const toCar = new THREE.Vector3(-dx, 0, -dz).normalize();
  assert.ok(normal.dot(toCar) > Math.cos((30 * Math.PI) / 180), `facade turned ${((Math.acos(normal.dot(toCar)) * 180) / Math.PI).toFixed(0)} deg away`);
});

test('the Duomo model is life size', () => {
  const box = new THREE.Box3().setFromObject(buildDuomoModel(), true);
  const size = box.getSize(new THREE.Vector3());
  // Ground to the top of the Madonnina.
  assert.ok(Math.abs(box.max.y - DUOMO.height) < 0.5, `height ${box.max.y}`);
  assert.ok(Math.abs(box.min.y) < 0.01, `ground ${box.min.y}`);
  // Across the transept arms.
  assert.ok(Math.abs(size.x - DUOMO.transeptWidth) < 0.5, `width ${size.x}`);
  // From the nave behind the facade to the back of the apse.
  assert.ok(Math.abs(box.min.z + DUOMO.length) < 0.5, `length ${-box.min.z}`);
});
