import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { circuitById } from '../shared/circuits.ts';
import { TRACK_HALF_WIDTH } from '../shared/track.ts';
import {
  BT_TOWER,
  COLMORE,
  ROTUNDA,
  birminghamSites,
  buildBirmingham,
  buildBtTower,
  buildColmore,
  buildRotunda,
  canalSamples,
  middlewaySamples,
  sherlockSamples,
  spaghettiSite,
} from '../client/src/game/birmingham.ts';
import { CLEARANCE, roadDistance } from '../client/src/game/tokyo.ts';

const track = circuitById('birmingham')!.build();

test('the Birmingham circuit builds and its layout is pinned', () => {
  const def = circuitById('birmingham')!;
  assert.equal(def.number, 9);
  // Pinned like the others: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 879);
  assert.equal(Math.round(track.length), 1758);
});

test('the grid is on Bristol Street, heading south', () => {
  assert.ok(track.tz[0] < -0.9, `tz ${track.tz[0]}`);
});

const brum = buildBirmingham(track);
brum.updateMatrixWorld(true);
const sites = birminghamSites(track);

const NAMES = [
  'superprix-pits',
  'pagoda',
  'hippodrome',
  'selfridges',
  'st-martins',
  'rotunda',
  'grand-central',
  'colmore-row',
  'library',
  'bt-tower',
  'canal',
  'narrowboats',
  'sherlock-street',
  'middleway-lamps',
  'tyre-wall',
  'birmingham-skyline',
  'spaghetti-junction',
];

test('every landmark builds', () => {
  for (const name of NAMES) assert.ok(brum.getObjectByName(name), `${name} missing`);
});

function inRing(x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = track.n - 1; i < track.n; j = i++) {
    if (track.z[i] > z !== track.z[j] > z && x < ((track.x[j] - track.x[i]) * (z - track.z[i])) / (track.z[j] - track.z[i]) + track.x[i]) hit = !hit;
  }
  return hit;
}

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

test('nothing stands on the road: every vertex of every group is off it', () => {
  const v = new THREE.Vector3();
  const reach = TRACK_HALF_WIDTH + 2;
  for (const group of brum.children) {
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
  }
  for (let a = 0; a < list.length; a++) {
    for (let b = 0; b < a; b++) {
      const [na, sa] = list[a];
      const [nb, sb] = list[b];
      const ex = (s: typeof sa): [number, number] => [s.hw * Math.abs(Math.cos(s.yaw)) + s.hd * Math.abs(Math.sin(s.yaw)), s.hw * Math.abs(Math.sin(s.yaw)) + s.hd * Math.abs(Math.cos(s.yaw))];
      const [ax, az] = ex(sa);
      const [bx, bz] = ex(sb);
      const overlap = Math.abs(sa.x - sb.x) < ax + bx && Math.abs(sa.z - sb.z) < az + bz;
      assert.ok(!overlap, `${na} and ${nb} overlap`);
    }
  }
});

test('the landmarks are on the right side of the ring', () => {
  assert.ok(inRing(sites.pits.x, sites.pits.z), 'the pits are inside');
  assert.ok(inRing(sites.hippodrome.x, sites.hippodrome.z), 'the Hippodrome is inside');
  assert.ok(!inRing(sites.pagoda.x, sites.pagoda.z), 'the pagoda is outside, on Holloway Circus');
  // North is +z on this map: the city centre is past the whole circuit to the north.
  for (const name of ['selfridges', 'rotunda', 'grandCentral', 'colmore', 'btTower', 'library'] as const) {
    assert.ok(sites[name].z - sites[name].hd > zMax, `${name} at z ${sites[name].z.toFixed(0)}`);
  }
  // East is -x: Spaghetti Junction is far off to the north-north-east.
  const s = spaghettiSite();
  assert.ok(s.x < xMin && s.z > zMax + 800, `Spaghetti Junction at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
});

test('the canal is outside the ring and the street scenery follows its roads', () => {
  const c = canalSamples(track);
  assert.ok(c.length > 60);
  const canal = new THREE.Box3().setFromObject(brum.getObjectByName('canal-banks')!);
  const mid = canal.getCenter(new THREE.Vector3());
  assert.ok(!inRing(mid.x, mid.z), 'canal center outside the ring');
  assert.ok(sherlockSamples(track).length > 90, 'Sherlock Street is a long straight');
  assert.ok(middlewaySamples(track).length > 100, 'the Middleway is a long straight');
});

test('the towers have their real heights', () => {
  const top = (g: THREE.Object3D): number => new THREE.Box3().setFromObject(g).max.y;
  assert.ok(Math.abs(top(buildBtTower()) - BT_TOWER.height) < 0.5, `BT Tower ${top(buildBtTower())}`);
  assert.ok(Math.abs(top(buildRotunda()) - ROTUNDA.height) < 0.5, `Rotunda ${top(buildRotunda())}`);
  assert.ok(Math.abs(top(buildColmore()) - COLMORE.height) < 0.5, `103 Colmore Row ${top(buildColmore())}`);
  assert.ok(BT_TOWER.height > COLMORE.height && COLMORE.height > ROTUNDA.height);
});
