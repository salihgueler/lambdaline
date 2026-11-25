import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { circuitById } from '../shared/circuits.ts';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';
import {
  EIFFEL,
  LUXOR,
  NYNY,
  SITES,
  SKYLINE_CLEARANCE,
  SPHERE,
  SPRING_DISTANCE,
  STRATOSPHERE,
  WELCOME_SIGN,
  WYNN,
  buildVegas,
  nearestRoad,
  siteOf,
  skylineSites,
  welcomeSite,
  type SiteName,
} from '../client/src/game/vegas.ts';

const track = circuitById('vegas')!.build();

test('the Las Vegas circuit builds and its layout is pinned', () => {
  const def = circuitById('vegas')!;
  assert.equal(def.number, 7);
  // Pinned like the others: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 904);
  assert.equal(Math.round(track.length), 1809);
});

test('the grid is on the Strip heading north, past the Welcome sign', () => {
  // North-up map with world z = -screen y: north is -z.
  assert.ok(track.tz[0] > 0.8, `tz ${track.tz[0]}`);
});

// ---------------------------------------------------------------------------
// The scenery

const vegas = buildVegas(track);
vegas.updateMatrixWorld(true);

const RESORTS = Object.keys(SITES) as SiteName[];
const NAMED = ['welcome-sign', ...RESORTS, 'eiffel-tower', 'casino-skyline', 'palms', 'spring-mountains'];

test('every landmark builds', () => {
  for (const name of NAMED) assert.ok(vegas.getObjectByName(name), `${name} missing`);
});

/** A group's box in its own frame, with its position and turn taken off. */
function localBox(g: THREE.Object3D): THREE.Box3 {
  const p = g.position.clone();
  const r = g.rotation.y;
  g.position.set(0, 0, 0);
  g.rotation.y = 0;
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  g.position.copy(p);
  g.rotation.y = r;
  g.updateMatrixWorld(true);
  return b;
}

test('nothing stands on the road: every landmark and its pad clears the road edge', () => {
  for (const name of ['welcome-sign', ...RESORTS]) {
    const g = vegas.getObjectByName(name)!;
    const b = localBox(g);
    const c = Math.cos(g.rotation.y);
    const s = Math.sin(g.rotation.y);
    let best = Infinity;
    for (let i = 0; i < track.n; i++) {
      // World to the landmark's frame (the inverse of rotation.y).
      const dx = track.x[i] - g.position.x;
      const dz = track.z[i] - g.position.z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      best = Math.min(best, Math.hypot(Math.max(b.min.x - lx, 0, lx - b.max.x), Math.max(b.min.z - lz, 0, lz - b.max.z)));
    }
    assert.ok(best - TRACK_HALF_WIDTH > 5, `${name} is ${(best - TRACK_HALF_WIDTH).toFixed(1)} m from the road edge`);
  }
  for (const t of skylineSites(track)) {
    const d = nearestRoad(track, t.x, t.z).d - t.radius - TRACK_HALF_WIDTH;
    assert.ok(d >= SKYLINE_CLEARANCE, `skyline tower ${d.toFixed(1)} m from the road edge`);
  }
  assert.ok(skylineSites(track).length > 30, 'a skyline along both legs');
});

test('the palms stand on pads, off the road', () => {
  const palms = vegas.getObjectByName('palms')!;
  const box = new THREE.Box3();
  for (const m of palms.children) {
    const pos = (m as THREE.Mesh).geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += 24) {
      const d = nearestRoad(track, pos.getX(i), pos.getZ(i)).d;
      assert.ok(d - TRACK_HALF_WIDTH > 3, `palm ${(d - TRACK_HALF_WIDTH).toFixed(1)} m from the road edge`);
    }
    box.union(new THREE.Box3().setFromObject(m));
  }
  assert.ok(box.max.y - box.min.y > 10);
});

function insideLoop(x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = track.n - 1; i < track.n; j = i++) {
    if (track.z[i] > z !== track.z[j] > z && x < ((track.x[j] - track.x[i]) * (z - track.z[i])) / (track.z[j] - track.z[i]) + track.x[i]) hit = !hit;
  }
  return hit;
}

test('the west side of the Strip stands inside the loop, the east side outside it', () => {
  for (const name of ['mandalay-bay', 'luxor', 'excalibur', 'new-york-new-york', 'bellagio', 'caesars-palace'] as const) {
    const s = siteOf(track, name);
    assert.ok(insideLoop(s.x, s.z), `${name} should be between the Boulevard and the I-15`);
  }
  for (const name of ['mgm-grand', 'paris', 'venetian', 'sphere', 'wynn', 'stratosphere'] as const) {
    const s = siteOf(track, name);
    assert.ok(!insideLoop(s.x, s.z), `${name} should be east of the Boulevard`);
  }
});

test('the Welcome sign stands just before the start line, set back on the right, facing the cars coming up', () => {
  const g = vegas.getObjectByName('welcome-sign')!;
  const s = welcomeSite(track);
  // Behind the grid along the road, and to the right of it (right of north is -x here).
  const back = (s.x - track.x[0]) * track.tx[0] + (s.z - track.z[0]) * track.tz[0];
  assert.ok(back < -10 && back > -40, `${back.toFixed(1)} m along the road from the line`);
  const side = (s.x - track.x[0]) * track.tz[0] - (s.z - track.z[0]) * track.tx[0];
  assert.ok(side < -TRACK_HALF_WIDTH - 10, `${side.toFixed(1)} m across`);
  // Its face looks back down the road.
  const face = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y);
  assert.ok(face.x * track.tx[0] + face.z * track.tz[0] < -0.95);
  // 7.6 m, drawn at one and a half times.
  const top = new THREE.Box3().setFromObject(g).max.y - g.position.y;
  assert.ok(Math.abs(top - WELCOME_SIGN.height * WELCOME_SIGN.scale) < 0.2, `top ${top}`);
});

function heightOf(name: string): number {
  const g = vegas.getObjectByName(name)!;
  return new THREE.Box3().setFromObject(g).max.y - g.position.y;
}

test('the tall landmarks are their real heights', () => {
  assert.equal(STRATOSPHERE.height, 350.2);
  assert.ok(Math.abs(heightOf('stratosphere') - STRATOSPHERE.height) < 1, `Stratosphere ${heightOf('stratosphere')}`);
  assert.ok(Math.abs(heightOf('wynn') - WYNN.height) < 1, `Wynn ${heightOf('wynn')}`);
  assert.ok(Math.abs(heightOf('new-york-new-york') - NYNY.empire) < 1.5, `Empire State ${heightOf('new-york-new-york')}`);
  // The Eiffel Tower at half the real one.
  const eiffel = vegas.getObjectByName('eiffel-tower')!;
  const paris = vegas.getObjectByName('paris')!;
  const e = new THREE.Box3().setFromObject(eiffel).max.y - paris.position.y;
  assert.ok(Math.abs(e - EIFFEL.height) < 1, `Eiffel ${e}`);
  assert.ok(Math.abs(EIFFEL.height * 2 - EIFFEL.real) < 7);
  // Luxor: the beam goes far above the 109 m pyramid.
  assert.equal(LUXOR.height, 109);
  assert.ok(heightOf('luxor') > LUXOR.height + 2000);
});

test('the Sphere is 112 m high and 157 m wide', () => {
  const g = vegas.getObjectByName('sphere')!;
  // The meshes sit in the landmark's own frame, so their geometry boxes are local.
  const ball = g.getObjectByName('sphere-parts')!.children.map((m) => {
    const geo = (m as THREE.Mesh).geometry;
    geo.computeBoundingBox();
    return geo.boundingBox!;
  });
  const shell = ball.find((b) => b.max.y > 100)!;
  assert.ok(Math.abs(shell.max.y - SPHERE.height) < 0.5, `top ${shell.max.y}`);
  // It meets the ground at its foot, and is 157 m across at its widest.
  assert.ok(Math.abs(shell.min.y) < 0.5, `foot ${shell.min.y}`);
  assert.ok(Math.abs(shell.max.x - shell.min.x - SPHERE.width) < 0.5, `${shell.max.x - shell.min.x}`);

});

test('the Stratosphere stands at the north hairpin', () => {
  const s = siteOf(track, 'stratosphere');
  const { i } = nearestRoad(track, s.x, s.z);
  // The hairpin is around vertex 6 of the drawing, a third of the way round.
  assert.ok(i > 290 && i < 350, `nearest sample ${i}`);
});

test('the Spring Mountains are far off to the west, low on the horizon', () => {
  const g = vegas.getObjectByName('spring-mountains')!;
  let xMax = -Infinity;
  for (let i = 0; i < track.n; i++) xMax = Math.max(xMax, track.x[i]);
  // West is +x on this map.
  assert.equal(g.position.x, xMax + SPRING_DISTANCE);
  const b = new THREE.Box3().setFromObject(g);
  const angle = (Math.atan2(b.max.y - track.y[0], b.min.x - track.x[0]) * 180) / Math.PI;
  assert.ok(angle > 5 && angle < 20, `${angle.toFixed(1)} deg above the horizon`);
});
