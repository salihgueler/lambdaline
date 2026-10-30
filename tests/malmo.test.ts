import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { LOCKED_CIRCUIT, circuitById } from '../shared/circuits.ts';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';
import { liveryById } from '../client/src/game/liveries.ts';
import { AURORA_DISTANCE, buildAurora } from '../client/src/game/world.ts';
import {
  ANCHOR_TOP,
  BRIDGE,
  ROAD_ABOVE_SEA,
  TORSO,
  TORSO_PLAZA_HALF,
  bridgeSite,
  buildMalmo,
  buildDragonModel,
  buildTorsoModel,
  dragonFootprint,
  dragonSite,
  pylonInner,
  sailClearance,
  torsoFloorArea,
  torsoSite,
} from '../client/src/game/malmo.ts';

const track = circuitById('malmo')!.build();

test('the longship circuit builds and the grid is on the keel straight, heading toward the finish of the bridge', () => {
  const def = circuitById('malmo')!;
  assert.equal(def.number, 5);
  // Pinned like the Duomo: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 829);
  assert.equal(Math.round(track.length), 1658);
  // The keel runs along +x: the start line and the bridge share its heading.
  assert.ok(track.tx[0] > 0.999, `heading ${track.tx[0]}`);
});

test('the bridge stands on the straight and ends well before the start gate', () => {
  const { span, pylon, fan } = bridgeSite(track);
  assert.ok(span.length * 2 > 240, `span ${span.length * 2} m`);
  for (const i of span) assert.ok(Math.abs(track.k[i]) < 1e-6, `curvature ${track.k[i]} at ${i}`);
  // The gate is at sample 1; the girder stops 30 m short of the line.
  const end = span[span.length - 1];
  assert.ok(track.x[0] - track.x[end] >= 28, `girder ends ${track.x[0] - track.x[end]} m before the line`);
  assert.ok(span.includes(pylon));
  assert.ok(fan > 100, `fan ${fan}`);
});

test('the pylons leave room beside the road, from the deck to the top', () => {
  for (const h of [0, 20, 60, ANCHOR_TOP]) {
    assert.ok(pylonInner(h) - TRACK_HALF_WIDTH >= 6, `inner face ${pylonInner(h)} m out at ${h} m`);
  }
  // And nowhere else on the circuit comes near them.
  const { pylon } = bridgeSite(track);
  const px = track.x[pylon];
  const pz = track.z[pylon];
  for (let i = 0; i < track.n; i++) {
    const along = Math.abs(track.x[i] - px);
    if (along < 20 && Math.abs(track.z[i] - pz) < 1) continue; // the road between them
    for (const s of [1, -1]) {
      const d = Math.hypot(track.x[i] - px, track.z[i] - (pz + s * 20));
      assert.ok(d - TRACK_HALF_WIDTH > 6, `pylon ${d.toFixed(1)} m from sample ${i}`);
    }
  }
});

test('the pylons are life size above the sea', () => {
  const { pylon } = bridgeSite(track);
  const box = new THREE.Box3().setFromObject(buildMalmo(track).getObjectByName('oresund-pylons')!, true);
  const top = box.max.y - (track.y[pylon] - ROAD_ABOVE_SEA);
  assert.ok(Math.abs(top - BRIDGE.pylonHeight) < 0.6, `pylon top ${top} m above the sea`);
});

test('the Turning Torso is life size, turns a quarter, and its plaza is clear of the road', () => {
  const model = buildTorsoModel();
  const box = new THREE.Box3().setFromObject(model, true);
  assert.ok(Math.abs(box.max.y - TORSO.height) < 1.1, `height ${box.max.y}`);
  assert.ok(Math.abs(box.min.y) < 0.01, `ground ${box.min.y}`);
  assert.ok(Math.abs(torsoFloorArea() - TORSO.floorArea) < 10, `floor ${torsoFloorArea()} m²`);
  const site = torsoSite(track);
  for (let i = 0; i < track.n; i++) {
    const d = Math.hypot(Math.max(Math.abs(track.x[i] - site.x) - TORSO_PLAZA_HALF, 0), Math.max(Math.abs(track.z[i] - site.z) - TORSO_PLAZA_HALF, 0));
    assert.ok(d - TRACK_HALF_WIDTH > 20, `plaza ${(d - TRACK_HALF_WIDTH).toFixed(1)} m from the road at ${i}`);
  }
});

test('the sail stands inside the sail loop without touching the road', () => {
  assert.ok(sailClearance(track) > 8, `sail ${sailClearance(track).toFixed(1)} m from the road`);
});

test('the Sverige car is the flag: blue with the yellow upright down the wing', () => {
  const se = liveryById('sverige');
  assert.equal(se.id, 'sverige');
  assert.deepEqual(se.wing, [0x005583, 0xffc200, 0x005583]);
});

test('the dragon figurehead stands past the snout hairpin, clear of the road', () => {
  for (const p of dragonFootprint(track)) {
    for (let i = 0; i < track.n; i++) {
      const d = Math.hypot(track.x[i] - p.x, track.z[i] - p.z) - TRACK_HALF_WIDTH;
      assert.ok(d > 8, `dragon ${d.toFixed(1)} m from the road at ${i}`);
    }
  }
  // Close enough to see while braking: its neck is within 60 m of the road.
  const { position } = dragonSite(track);
  let near = Infinity;
  for (let i = 0; i < track.n; i++) near = Math.min(near, Math.hypot(track.x[i] - position.x, track.z[i] - position.z));
  assert.ok(near < 60, `dragon ${near.toFixed(0)} m from the road`);
  const box = new THREE.Box3().setFromObject(buildDragonModel(), true);
  assert.ok(box.max.y > 40 && box.max.y < 50, `dragon ${box.max.y.toFixed(1)} m tall`);
});

test('the northern lights are three curtains, green at the hem, hung far beyond the circuit', () => {
  const { group, materials } = buildAurora();
  assert.equal(group.name, 'aurora');
  assert.equal(group.children.length, 3);
  for (const m of materials) {
    assert.equal(m.depthWrite, false);
    assert.equal(m.fog, false);
  }
  // The circuit is about 600 m across; the curtains hang several times further out.
  assert.ok(AURORA_DISTANCE > 2000 && AURORA_DISTANCE < 4500);
});

test('the event build is held on the Malmö circuit', () => {
  assert.equal(LOCKED_CIRCUIT, 'malmo');
  assert.ok(circuitById(LOCKED_CIRCUIT!), 'the locked circuit exists');
});
