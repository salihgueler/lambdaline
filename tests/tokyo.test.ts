import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circuitById } from '../shared/circuits.ts';

const track = circuitById('tokyo')!.build();

test('the Tokyo circuit builds and its layout is pinned', () => {
  const def = circuitById('tokyo')!;
  assert.equal(def.number, 8);
  // Pinned like the others: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 865);
  assert.equal(Math.round(track.length), 1731);
});

test('the grid is on the east side, heading south on the Outer Loop', () => {
  // North-up map with world z = -screen y: south is +z.
  assert.ok(track.tz[0] < -0.8, `tz ${track.tz[0]}`);
});

// ---------------------------------------------------------------------------
// The scenery

import * as THREE from 'three';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';
import {
  CLEARANCE,
  E235,
  MOUNT_FUJI,
  SHIBUYA,
  SKYTREE,
  TMG,
  TOKYO_TOWER,
  buildSkytree,
  buildTmg,
  buildTokyo,
  buildTokyoTower,
  fujiSite,
  roadDistance,
  tokyoSites,
  viaductSamples,
} from '../client/src/game/tokyo.ts';

const tokyo = buildTokyo(track);
tokyo.updateMatrixWorld(true);
const sites = tokyoSites(track);

const NAMES = [
  'tokyo-tower',
  'skytree',
  'shibuya-crossing',
  'hachiko',
  'shibuya-scramble-square',
  'shinjuku-towers',
  'tmg',
  'tokyo-station',
  'imperial-palace',
  'torii',
  'torii-gate',
  'yamanote-viaduct',
  'yamanote-train',
  'ueno-park',
  'sakura',
  'lanterns',
  'tokyo-skyline',
  'mount-fuji',
];

test('every landmark builds', () => {
  for (const name of NAMES) assert.ok(tokyo.getObjectByName(name), `${name} missing`);
});

function inRing(x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = track.n - 1; i < track.n; j = i++) {
    if (track.z[i] > z !== track.z[j] > z && x < ((track.x[j] - track.x[i]) * (z - track.z[i])) / (track.z[j] - track.z[i]) + track.x[i]) hit = !hit;
  }
  return hit;
}

test('nothing stands on the road: every vertex of every group is off it', () => {
  const v = new THREE.Vector3();
  let xMin = Infinity;
  let xMax = -Infinity;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < track.n; i++) {
    xMin = Math.min(xMin, track.x[i]);
    xMax = Math.max(xMax, track.x[i]);
    zMin = Math.min(zMin, track.z[i]);
    zMax = Math.max(zMax, track.z[i]);
  }
  const reach = TRACK_HALF_WIDTH + 2;
  for (const group of tokyo.children) {
    let worst = Infinity;
    group.traverse((o) => {
      const geo = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      const pos = geo?.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (v.x < xMin - reach || v.x > xMax + reach || v.z < zMin - reach || v.z > zMax + reach) continue;
        for (let j = 0; j < track.n; j++) worst = Math.min(worst, Math.hypot(track.x[j] - v.x, track.z[j] - v.z));
      }
    });
    assert.ok(worst > reach, `${group.name} comes ${worst.toFixed(1)} m from the center line`);
  }
});

test('every pad keeps clear of the road and of the other pads', () => {
  const list = Object.entries(sites);
  for (const [name, s] of list) {
    const { d } = roadDistance(track, s);
    assert.ok(d >= TRACK_HALF_WIDTH + CLEARANCE - 0.01, `${name} pad ${d.toFixed(1)} m from the center line`);
    // The landmark's whole bounding box, in the pad's own frame, stays inside the clearance too.
    const g = tokyo.children.find((c) => Math.abs(c.position.x - s.x) < 1e-6 && Math.abs(c.position.z - s.z) < 1e-6)!;
    assert.ok(g, `${name} group`);
    const inv = g.matrixWorld.clone().invert();
    const local = new THREE.Box3();
    g.traverse((o) => {
      const geo = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (!geo?.getAttribute('position')) return;
      geo.computeBoundingBox();
      local.union(geo.boundingBox!.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld)));
    });
    const p = new THREE.Vector3();
    for (let i = 0; i < track.n; i++) {
      p.set(track.x[i], 0, track.z[i]).applyMatrix4(inv);
      const dx = Math.max(local.min.x - p.x, 0, p.x - local.max.x);
      const dz = Math.max(local.min.z - p.z, 0, p.z - local.max.z);
      assert.ok(Math.hypot(dx, dz) > TRACK_HALF_WIDTH + 2, `${name} box ${Math.hypot(dx, dz).toFixed(1)} m from sample ${i}`);
    }
  }
  for (let a = 0; a < list.length; a++) {
    for (let b = 0; b < a; b++) {
      const [na, sa] = list[a];
      const [nb, sb] = list[b];
      const r = (s: typeof sa): number => Math.hypot(s.hw, s.hd);
      const apart = Math.hypot(sa.x - sb.x, sa.z - sb.z);
      // Conservative for turned pads: compare their axis-aligned extents.
      const ex = (s: typeof sa): [number, number] => [s.hw * Math.abs(Math.cos(s.yaw)) + s.hd * Math.abs(Math.sin(s.yaw)), s.hw * Math.abs(Math.sin(s.yaw)) + s.hd * Math.abs(Math.cos(s.yaw))];
      const [ax, az] = ex(sa);
      const [bx, bz] = ex(sb);
      const overlap = Math.abs(sa.x - sb.x) < ax + bx && Math.abs(sa.z - sb.z) < az + bz;
      assert.ok(!overlap || apart > r(sa) + r(sb), `${na} and ${nb} overlap`);
    }
  }
});

test('the landmarks are on the right side of the ring', () => {
  assert.ok(inRing(sites.tower.x, sites.tower.z), 'Tokyo Tower is inside');
  assert.ok(inRing(sites.palace.x, sites.palace.z), 'the palace is inside');
  assert.ok(inRing(sites.station.x, sites.station.z), 'Tokyo Station is on the inside of the road');
  assert.ok(inRing(sites.scrambleSquare.x, sites.scrambleSquare.z), 'Scramble Square is east of Shibuya station');
  assert.ok(!inRing(sites.crossing.x, sites.crossing.z), 'the crossing is west of the station');
  assert.ok(!inRing(sites.shinjuku.x, sites.shinjuku.z), 'the TMG is west of Shinjuku station');
  assert.ok(!inRing(sites.torii.x, sites.torii.z), 'the torii is on the shrine side');
  // East is -x on this map: Skytree is past the whole ring, Fuji far beyond it to the west and a little south.
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let i = 0; i < track.n; i++) {
    xMin = Math.min(xMin, track.x[i]);
    xMax = Math.max(xMax, track.x[i]);
  }
  assert.ok(sites.skytree.x + sites.skytree.hw < xMin, `Skytree at ${sites.skytree.x.toFixed(0)}`);
  const f = fujiSite();
  assert.ok(f.x - MOUNT_FUJI.radius > xMax + 500, `Fuji at ${f.x.toFixed(0)}`);
  assert.ok(f.z < 0 && Math.abs(f.z) < f.x, 'Fuji is west-south-west');
});

test('the towers have their real heights', () => {
  const top = (g: THREE.Object3D): number => new THREE.Box3().setFromObject(g).max.y;
  assert.ok(Math.abs(top(buildTokyoTower()) - TOKYO_TOWER.height) < 0.5, `Tokyo Tower ${top(buildTokyoTower())}`);
  assert.ok(Math.abs(top(buildSkytree()) - SKYTREE.height) < 0.5, `Skytree ${top(buildSkytree())}`);
  assert.ok(Math.abs(top(buildTmg()) - TMG.height) < 2, `TMG ${top(buildTmg())}`);
  const sq = tokyo.getObjectByName('shibuya-scramble-square')!;
  assert.ok(Math.abs(top(sq) - sites.scrambleSquare.y - SHIBUYA.scrambleSquare) < 2, 'Scramble Square');
  // Tokyo Tower outgrows Shinjuku and Skytree outgrows them all.
  assert.ok(SKYTREE.height > TOKYO_TOWER.height && TOKYO_TOWER.height > TMG.height);
});

test('the Yamanote train is eleven cars on a viaduct long enough for it', () => {
  assert.equal(E235.cars, 11);
  const samples = viaductSamples(track);
  assert.ok(samples.length * 2 > E235.cars * E235.carLength + 40, `viaduct ${samples.length * 2} m`);
  const train = new THREE.Box3().setFromObject(tokyo.getObjectByName('yamanote-train')!);
  const size = train.getSize(new THREE.Vector3());
  assert.ok(Math.hypot(size.x, size.z) > 150, `train spans ${Math.hypot(size.x, size.z).toFixed(0)} m`);
});
