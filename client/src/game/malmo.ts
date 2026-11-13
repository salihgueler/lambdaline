/**
 * Malmö for the longship circuit: the Øresund Bridge carrying the keel
 * straight, the Turning Torso ahead on the left as you come off the bridge,
 * the longship's striped sail standing inside the sail loop and its dragon
 * figurehead past the snout hairpin. Scenery only,
 * like Milan: none of it touches the physics, and nothing here stands on the road.
 */
import * as THREE from 'three';
import { LONGSHIP_SAIL, longshipPoint } from '../../../shared/circuits.ts';
import { SAMPLE_SPACING, TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { Parts, box, frameAt, merge, windowTexture, windowsUv } from './milan.ts';

// Øresund Bridge. Source: Wikipedia, citing Øresundsbron's own facts pages
// (pylons 203.5 m, crossbeam at 50 m that is 10 m high and 30 m wide, pylon
// section 9.4 x 12.5 m at the bottom and 4.7 x 6.2 m at the top, outer faces
// vertical, deck 23.5 m wide, outriggers every 30 m, two cables to each).
export const BRIDGE = {
  pylonHeight: 203.5,
  crossbeamAt: 50,
  crossbeamHeight: 10,
  crossbeamWidth: 30,
  baseAcross: 9.4,
  baseAlong: 12.5,
  topAcross: 4.7,
  topAlong: 6.2,
  deckWidth: 23.5,
} as const;
/** Steel truss under the road, road on top and the railway below. Our estimate, from photos. */
const GIRDER = 10;
/** The road's own deck reaches 1.6 m under its surface; the girder starts there. */
const GIRDER_TOP = -1.6;
/** The girder rests on the crossbeam, which puts the road this far above the sea. */
export const ROAD_ABOVE_SEA = BRIDGE.crossbeamAt + BRIDGE.crossbeamHeight + GIRDER - GIRDER_TOP;
/** Each pylon's outer face, from the road's center line; the crossbeam spans 30 m between them. */
const PYLON_OUTER = BRIDGE.crossbeamWidth / 2 + pylonAcross(BRIDGE.crossbeamAt);
/** Where the cables meet the outriggers at the deck edge. */
const CABLE_DECK_X = BRIDGE.deckWidth / 2 + 0.6;
/** Cable anchors on each pylon, in meters above the road. */
const ANCHORS = [36, 47, 58, 69, 80, 91, 102, 113, 124];
export const ANCHOR_TOP = ANCHORS[ANCHORS.length - 1];

// Turning Torso. Sources: Wikipedia (190 m to the roof, 54 floors, nine
// five-storey pentagonal segments around a core, the top one turned 90 degrees
// clockwise from the ground floor) and NCC, the builder (400 m² per floor).
export const TORSO = {
  height: 190,
  segments: 9,
  floorArea: 400,
  twist: Math.PI / 2,
} as const;
/** Gap between segments, where only the core and the steel spine show. Ours. */
const TORSO_GAP = 2.5;
const TORSO_SEGMENT = (TORSO.height - (TORSO.segments - 1) * TORSO_GAP) / TORSO.segments;
/** Each floor: an 18 m square with a point on one side, 324 + 72 = 396 m². */
const TORSO_PLAN: Array<[number, number]> = [
  [-9, -9],
  [9, -9],
  [9, 9],
  [0, 17],
  [-9, 9],
];
/** The steel spine stands this far out from the core, beyond the point. */
const SPINE_R = 21;
const TORSO_PLAZA = 60;
/** Where the Torso stands: past the finish line and out to the left of the keel. */
const TORSO_AHEAD = 120;
const TORSO_LEFT = 150;

/** The longship's sail: stripes of red wool and white, bellied by the wind. Ours. */
export const SAIL = { width: 70, top: 51, bottom: 14, belly: 7, mast: 58, yard: 80 } as const;

interface MalmoMaterials {
  concrete: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  neon: THREE.LineBasicMaterial;
  cable: THREE.LineBasicMaterial;
  stripe: THREE.MeshBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
  facade: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
  deck: THREE.MeshStandardMaterial;
  sail: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  eye: THREE.MeshBasicMaterial;
}

// Shared between builds, like Milan's. World.dispose frees geometry only.
let mats: MalmoMaterials | null = null;
function materials(): MalmoMaterials {
  mats ??= {
    // The pylons are floodlit at night and the steel is painted black, as on the
    // real bridge. Surfaces stay under the bloom threshold; neon and stripes flare.
    concrete: new THREE.MeshStandardMaterial({ color: 0x77736e, roughness: 0.85, metalness: 0, emissive: 0x3a3128, emissiveIntensity: 0.9 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.5, metalness: 0.7 }),
    neon: new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.05), toneMapped: false, transparent: true, opacity: 0.9 }),
    cable: new THREE.LineBasicMaterial({ color: new THREE.Color(0xdfe9f5).multiplyScalar(0.9), toneMapped: false, transparent: true, opacity: 0.85 }),
    stripe: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.2), toneMapped: false }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030 }),
    // White aluminium and glass, lit from inside.
    facade: new THREE.MeshStandardMaterial({
      color: 0x9aa0ab,
      roughness: 0.45,
      metalness: 0.4,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.55,
    }),
    core: new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.9, metalness: 0.05 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    sail: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sailTexture(),
      emissive: 0xffffff,
      emissiveMap: sailTexture(),
      emissiveIntensity: 0.35,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }),
    wood: new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.8, emissive: 0x1a0f08, emissiveIntensity: 0.6 }),
    eye: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb030).multiplyScalar(2), toneMapped: false }),
  };
  return mats;
}

/** Seven vertical stripes, red and off-white. Built from bytes so it also loads in Node. */
function sailTexture(): THREE.DataTexture {
  const w = 70;
  const h = 4;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const red = Math.floor(x / 10) % 2 === 0;
      const i = (y * w + x) * 4;
      data[i] = red ? 150 : 200;
      data[i + 1] = red ? 28 : 190;
      data[i + 2] = red ? 30 : 168;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** The landmarks of the Malmö circuit. */
export function buildMalmo(track: Track): THREE.Group {
  const malmo = new THREE.Group();
  malmo.name = 'malmo';
  malmo.add(placeBridge(track), placeTorso(track), placeSail(track), placeDragon(track));
  return malmo;
}

// ---------------------------------------------------------------------------
// Øresund Bridge

function pylonAcross(aboveSea: number): number {
  const t = THREE.MathUtils.clamp(aboveSea / BRIDGE.pylonHeight, 0, 1);
  return BRIDGE.baseAcross + (BRIDGE.topAcross - BRIDGE.baseAcross) * t;
}

function pylonAlong(aboveSea: number): number {
  const t = THREE.MathUtils.clamp(aboveSea / BRIDGE.pylonHeight, 0, 1);
  return BRIDGE.baseAlong + (BRIDGE.topAlong - BRIDGE.baseAlong) * t;
}

/** Inner face of a pylon at a height above the road, from the road's center line. */
export function pylonInner(aboveRoad: number): number {
  return PYLON_OUTER - pylonAcross(aboveRoad + ROAD_ABOVE_SEA);
}

/**
 * Where the bridge goes: the keel straight, from just after the stern hairpin
 * to 30 m short of the finish line. One pylon pair stands in the middle and
 * its cables fan out over the whole span. The real span between the two
 * pairs is 490 m, so the second pair would be off the end of the straight.
 */
export function bridgeSite(track: Track): { span: number[]; pylon: number; fan: number } {
  let zMin = Infinity;
  for (let i = 0; i < track.n; i++) zMin = Math.min(zMin, track.z[i]);
  const straight: number[] = [];
  for (let i = 0; i < track.n; i++) if (track.z[i] < zMin + 0.5 && Math.abs(track.k[i]) < 1e-6) straight.push(i);
  let lo = Infinity;
  for (const i of straight) lo = Math.min(lo, track.x[i]);
  const x0 = lo + 6;
  const x1 = track.x[0] - 30;
  const span = straight.filter((i) => track.x[i] >= x0 && track.x[i] <= x1).sort((a, b) => track.x[a] - track.x[b]);
  const mid = (x0 + x1) / 2;
  let pylon = span[0];
  for (const i of span) if (Math.abs(track.x[i] - mid) < Math.abs(track.x[pylon] - mid)) pylon = i;
  const fan = Math.min(track.x[pylon] - track.x[span[0]], track.x[span[span.length - 1]] - track.x[pylon]) - 4;
  return { span, pylon, fan };
}

/** One pylon, tapering from the sea to its top, its outer face vertical. In the pylon frame. */
function pylonGeometry(side: number, from: number, to: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5; // 0 on the outer face, 1 on the inner
    const v = pos.getY(i) + 0.5;
    const sea = from + (to - from) * v;
    pos.setXYZ(i, side * (PYLON_OUTER - u * pylonAcross(sea)), sea - ROAD_ABOVE_SEA, pos.getZ(i) * pylonAlong(sea));
  }
  geo.computeVertexNormals();
  return geo;
}

function placeBridge(track: Track): THREE.Group {
  const k = materials();
  const { span, pylon, fan } = bridgeSite(track);
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  const cables: number[] = [];
  const half = BRIDGE.deckWidth / 2;
  const bottom = GIRDER_TOP - GIRDER;

  // The girder, slice by slice so it follows the road over its rises.
  span.forEach((i, n) => {
    const m = frameAt(track, i, true);
    const d = SAMPLE_SPACING * 1.04;
    parts.add(k.steel, box(BRIDGE.deckWidth, 0.5, d, 0, GIRDER_TOP - 0.5, 0), m); // road deck
    parts.add(k.steel, box(13, 2.8, d, 0, bottom, 0), m); // railway deck
    for (const s of [1, -1]) {
      parts.add(k.steel, box(0.6, 1.2, d, s * (half - 0.3), GIRDER_TOP - 1.4, 0), m); // top chord
      parts.add(k.steel, box(0.7, 0.7, d, s * (half - 0.6), bottom + 1, 0), m); // bottom chord
      parts.add(k.stripe, box(0.3, 0.25, d, s * (half + 0.05), GIRDER_TOP - 0.9, 0), m);
    }
    // Warren truss down each side: a diagonal every 10 m, alternating.
    if (n % 5 === 0 && n + 5 < span.length) {
      const a = frameAt(track, i, true);
      const b = frameAt(track, span[n + 5], true);
      const up = (n / 5) % 2 === 0;
      for (const s of [1, -1]) {
        const top = new THREE.Vector3(s * (half - 0.3), GIRDER_TOP - 1.4, 0);
        const low = new THREE.Vector3(s * (half - 0.6), bottom + 1.3, 0);
        const p = (up ? top : low).clone().applyMatrix4(a);
        const q = (up ? low : top).clone().applyMatrix4(b);
        lines.push(new THREE.BufferGeometry().setFromPoints([p, q]));
      }
    }
  });

  // The pylon pair, its crossbeam under the girder, beacons on top.
  const pm = frameAt(track, pylon);
  const pylons: THREE.BufferGeometry[] = [];
  const sea = -80 - track.y[pylon] + ROAD_ABOVE_SEA; // where the clouds swallow them, above sea level
  for (const s of [1, -1]) {
    pylons.push(pylonGeometry(s, 0, BRIDGE.pylonHeight));
    if (sea < 0) pylons.push(pylonGeometry(s, sea, 0));
    const top = BRIDGE.pylonHeight - ROAD_ABOVE_SEA;
    parts.add(k.beacon, box(1.4, 1.4, 1.4, s * (PYLON_OUTER - pylonAcross(BRIDGE.pylonHeight) / 2), top, 0), pm);
  }
  const beamTop = BRIDGE.crossbeamAt + BRIDGE.crossbeamHeight - ROAD_ABOVE_SEA;
  pylons.push(box(BRIDGE.crossbeamWidth + 2, BRIDGE.crossbeamHeight, pylonAlong(BRIDGE.crossbeamAt) * 0.7, 0, beamTop - BRIDGE.crossbeamHeight, 0));
  const pylonGeo = merge(pylons).applyMatrix4(pm);
  const pylonMesh = new THREE.Mesh(pylonGeo, k.concrete);
  pylonMesh.name = 'oresund-pylons';
  lines.push(new THREE.EdgesGeometry(pylonGeo, 25));

  // Harp cables: parallel, two to each outrigger, fanning both ways off each pylon.
  const tan = ANCHORS[ANCHORS.length - 1] / fan;
  const point = (m: THREE.Matrix4, x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyMatrix4(m);
  for (const s of [1, -1]) {
    for (const h of ANCHORS) {
      const sea = h + ROAD_ABOVE_SEA;
      const ax = s * (PYLON_OUTER - pylonAcross(sea) / 2);
      for (const dir of [1, -1]) {
        const reach = pylonAlong(sea) / 2 + h / tan;
        const at = (pylon + dir * Math.round(reach / SAMPLE_SPACING) + track.n) % track.n;
        const dm = frameAt(track, at, true);
        parts.add(k.steel, box(1.8, 0.7, 1.4, s * (CABLE_DECK_X - 0.3), GIRDER_TOP - 0.6, 0), dm); // outrigger
        for (const off of [-0.35, 0.35]) {
          const a = point(pm, ax + off, h, (dir * pylonAlong(sea)) / 2);
          const b = point(dm, s * CABLE_DECK_X + off, GIRDER_TOP + 0.1, 0);
          cables.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));

  const root = new THREE.Group();
  root.name = 'oresund-bridge';
  root.add(parts.meshes('oresund-girder'), pylonMesh, new THREE.LineSegments(merge(lines), k.neon), new THREE.LineSegments(cableGeo, k.cable));
  return root;
}

// ---------------------------------------------------------------------------
// Turning Torso

/** How far the building has turned at a height: 90 degrees clockwise (seen from above) at the top. */
function turnAt(y: number): number {
  return (-TORSO.twist * y) / TORSO.height;
}

function turnVertices(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = turnAt(y);
    pos.setXYZ(i, x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a));
  }
  geo.computeVertexNormals();
  return geo;
}

/** The plan area of one floor, so the tests can check it against NCC's 400 m². */
export function torsoFloorArea(): number {
  let a = 0;
  for (let i = 0; i < TORSO_PLAN.length; i++) {
    const [x0, y0] = TORSO_PLAN[i];
    const [x1, y1] = TORSO_PLAN[(i + 1) % TORSO_PLAN.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** The tower at 1:1, ground at y = 0, turning as it rises. */
export function buildTorsoModel(): THREE.Group {
  const k = materials();
  const shape = new THREE.Shape(TORSO_PLAN.map(([x, y]) => new THREE.Vector2(x, y)));
  const facade: THREE.BufferGeometry[] = [];
  for (let s = 0; s < TORSO.segments; s++) {
    const y0 = s * (TORSO_SEGMENT + TORSO_GAP);
    // Extruded along z, then stood up: plan y becomes -z, depth becomes height.
    const geo = new THREE.ExtrudeGeometry(shape, { depth: TORSO_SEGMENT, steps: 6, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2).translate(0, y0, 0);
    facade.push(turnVertices(windowsUv(geo, 1 / 24, 1 / 28)));
  }
  const body = merge(facade);
  const group = new THREE.Group();
  group.name = 'turning-torso';
  group.add(new THREE.Mesh(body, k.facade));
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(5, 5, TORSO.height - 1, 16).translate(0, (TORSO.height - 1) / 2, 0), k.core));

  // Neon on every corner and floor edge, and the steel spine beside the point,
  // braced to each segment. The spine turns with the building.
  const lines: THREE.BufferGeometry[] = [new THREE.EdgesGeometry(body, 25)];
  const spine: THREE.Vector3[] = [];
  const at = (x: number, z: number, y: number): THREE.Vector3 => {
    const a = turnAt(y);
    return new THREE.Vector3(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a));
  };
  const steps = 36;
  for (let i = 0; i <= steps; i++) spine.push(at(0, -SPINE_R, (TORSO.height * i) / steps));
  const spineSegs: THREE.Vector3[] = [];
  for (let i = 0; i < steps; i++) spineSegs.push(spine[i], spine[i + 1]);
  for (let s = 0; s < TORSO.segments; s++) {
    const y = s * (TORSO_SEGMENT + TORSO_GAP) + TORSO_SEGMENT / 2;
    const p = at(0, -SPINE_R, y);
    // Plan y is -z after standing up, so the point at plan (0, 17) sits at z = -17.
    spineSegs.push(p, at(9, -9, y - TORSO_SEGMENT / 2), p, at(-9, -9, y - TORSO_SEGMENT / 2), p, at(0, -17, y + TORSO_SEGMENT / 2));
  }
  lines.push(new THREE.BufferGeometry().setFromPoints(spineSegs));
  group.add(new THREE.LineSegments(merge(lines), k.neon));
  // Aviation lights on the roof corners.
  const top: THREE.BufferGeometry[] = [];
  for (const [x, y] of TORSO_PLAN) {
    const p = at(x, -y, TORSO.height);
    top.push(box(1, 1, 1, p.x, TORSO.height, p.z));
  }
  group.add(new THREE.Mesh(merge(top), k.beacon));
  return group;
}

/** Where the Torso stands: ahead of the finish line and off to the left of the keel. */
export function torsoSite(track: Track): THREE.Vector3 {
  let zMin = Infinity;
  for (let i = 0; i < track.n; i++) zMin = Math.min(zMin, track.z[i]);
  let low = Infinity;
  for (let i = 0; i < track.n; i++) if (track.z[i] < zMin + 3) low = Math.min(low, track.y[i]);
  return new THREE.Vector3(track.x[0] + TORSO_AHEAD, low - 3, zMin - TORSO_LEFT);
}

export const TORSO_PLAZA_HALF = TORSO_PLAZA / 2;

function placeTorso(track: Track): THREE.Group {
  const k = materials();
  const root = new THREE.Group();
  root.name = 'turning-torso-plaza';
  root.position.copy(torsoSite(track));
  // The point faces the circuit at the bottom and has turned to face along it at the top.
  root.rotation.y = Math.PI;
  root.add(new THREE.Mesh(box(TORSO_PLAZA, 2, TORSO_PLAZA, 0, -2, 0), k.deck));
  const stripe: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    stripe.push(box(TORSO_PLAZA + 0.4, 0.25, 0.4, 0, -1.2, (s * TORSO_PLAZA) / 2));
    stripe.push(box(0.4, 0.25, TORSO_PLAZA + 0.4, (s * TORSO_PLAZA) / 2, -1.2, 0));
  }
  root.add(new THREE.Mesh(merge(stripe), k.stripe));
  const depth = root.position.y + 130;
  const legs: THREE.BufferGeometry[] = [];
  for (const x of [-20, 20]) for (const z of [-20, 20]) legs.push(new THREE.CylinderGeometry(1.6, 2.4, depth, 10, 1, true).translate(x, -2 - depth / 2, z));
  root.add(new THREE.Mesh(merge(legs), k.steel));
  root.add(buildTorsoModel());
  return root;
}

// ---------------------------------------------------------------------------
// The sail

/** The middle of the sail loop, and the road's height around it. */
export function sailSite(track: Track): THREE.Vector3 {
  const c = longshipPoint((LONGSHIP_SAIL.aft + LONGSHIP_SAIL.fore) / 2, (LONGSHIP_SAIL.yard + LONGSHIP_SAIL.foot) / 2);
  let y = 0;
  let count = 0;
  for (let i = 0; i < track.n; i++) {
    if (Math.hypot(track.x[i] - c.x, track.z[i] - c.z) < 130) {
      y += track.y[i];
      count++;
    }
  }
  return new THREE.Vector3(c.x, count ? y / count : 0, c.z);
}

/** The footprint the sail, mast and yard cover, for the tests: x half-width and z reach either way. */
export const SAIL_FOOTPRINT = { halfX: SAIL.yard / 2, z: SAIL.belly + 2 } as const;

function placeSail(track: Track): THREE.Group {
  const k = materials();
  const site = sailSite(track);
  const root = new THREE.Group();
  root.name = 'longship-sail';
  root.position.copy(site);
  // Across the ship, the way a square sail is set running before the wind.
  const geo = new THREE.PlaneGeometry(SAIL.width, SAIL.top - SAIL.bottom, 16, 8);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / SAIL.width + 0.5;
    const v = pos.getY(i) / (SAIL.top - SAIL.bottom) + 0.5;
    // The belly is deepest in the middle and the foot billows more than the head.
    pos.setZ(i, -SAIL.belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.25 + 0.75 * (1 - v))));
  }
  geo.translate(0, (SAIL.top + SAIL.bottom) / 2, 0);
  geo.computeVertexNormals();
  root.add(new THREE.Mesh(geo, k.sail));
  const depth = site.y + 80;
  const wood = merge([
    new THREE.CylinderGeometry(0.9, 1.3, SAIL.mast + depth, 10).translate(0, (SAIL.mast - depth) / 2, 0.8),
    new THREE.CylinderGeometry(0.5, 0.5, SAIL.yard, 8).rotateZ(Math.PI / 2).translate(0, SAIL.top + 0.6, 0.8),
  ]);
  root.add(new THREE.Mesh(wood, k.wood));
  // Stays from the masthead and the sheets from the corners of the sail.
  const rig = [
    new THREE.Vector3(0, SAIL.mast, 0.8),
    new THREE.Vector3(-SAIL.yard / 2, SAIL.top + 0.6, 0.8),
    new THREE.Vector3(0, SAIL.mast, 0.8),
    new THREE.Vector3(SAIL.yard / 2, SAIL.top + 0.6, 0.8),
    new THREE.Vector3(-SAIL.width / 2, SAIL.bottom, 0),
    new THREE.Vector3(-SAIL.width / 2 - 4, -4, SAIL.belly),
    new THREE.Vector3(SAIL.width / 2, SAIL.bottom, 0),
    new THREE.Vector3(SAIL.width / 2 + 4, -4, SAIL.belly),
  ];
  root.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rig), k.neon));
  return root;
}

/** Room left between the road edge and the sail's footprint, for the tests. */
export function sailClearance(track: Track): number {
  const c = sailSite(track);
  let best = Infinity;
  for (let i = 0; i < track.n; i++) {
    const dx = Math.max(Math.abs(track.x[i] - c.x) - SAIL_FOOTPRINT.halfX - 4, 0);
    const dz = Math.max(Math.abs(track.z[i] - c.z) - SAIL_FOOTPRINT.z, 0);
    best = Math.min(best, Math.hypot(dx, dz) - TRACK_HALF_WIDTH);
  }
  return best;
}

// ---------------------------------------------------------------------------
// The dragon figurehead

/**
 * The dragon's head in profile, carved from one thick plank the way Viking
 * prow heads were (the Oseberg ship's is a serpent). Local x points where it
 * looks, y is up from the road, meters before DRAGON_SCALE. Ours, not a copy.
 */
const DRAGON_PROFILE: Array<[number, number]> = [
  [0, 0], // back of the neck, at road height; the post carries on down
  [-1, 10],
  [0, 18],
  [3, 25], // the neck curving forward
  [6, 29], // back of the skull
  [3, 36], // horn, swept back
  [9, 31],
  [11, 34], // crest spike
  [13, 31.5],
  [16, 33], // brow over the eye
  [22, 32], // top of the snout
  [27, 30.5], // nose
  [26.5, 28.5], // upper lip
  [23.5, 28],
  [22.5, 26.4], // fang
  [21.5, 27.8],
  [16, 26.5], // corner of the open mouth
  [24, 25.6], // lower jaw
  [25, 24], // chin
  [17, 22], // under the jaw
  [11, 21], // throat
  [8, 15],
  [7, 8],
  [7, 0], // front of the neck
];
const DRAGON_SCALE = 1.3;
const DRAGON_EYE: [number, number] = [18, 30.5];
/** Plank thickness, before the bevel. */
const DRAGON_DEPTH = 4;
/** How far past the snout's corner, in drawing units, and which way it looks there. */
const DRAGON_AT: [number, number] = [855, 125];
/** Out from the snout and up the drawing, so you see it side on as you brake for the hairpin. */
const DRAGON_LOOK: [number, number] = [0.5, -1];

/** The figurehead at 1:1, its neck foot at the origin, looking along +x. */
export function buildDragonModel(): THREE.Group {
  const k = materials();
  const shape = new THREE.Shape(DRAGON_PROFILE.map(([x, y]) => new THREE.Vector2(x * DRAGON_SCALE, y * DRAGON_SCALE)));
  const head = new THREE.ExtrudeGeometry(shape, { depth: DRAGON_DEPTH, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 2 });
  head.translate(0, 0, -DRAGON_DEPTH / 2);
  const group = new THREE.Group();
  group.name = 'dragon-figurehead';
  group.add(new THREE.Mesh(head, k.wood));
  group.add(new THREE.LineSegments(new THREE.EdgesGeometry(head, 30), k.neon));
  // Glowing eyes on both faces of the plank.
  const eyes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    eyes.push(new THREE.SphereGeometry(1.1, 12, 8).translate(DRAGON_EYE[0] * DRAGON_SCALE, DRAGON_EYE[1] * DRAGON_SCALE, s * (DRAGON_DEPTH / 2 + 0.5)));
  }
  group.add(new THREE.Mesh(merge(eyes), k.eye));
  return group;
}

/** Where the figurehead stands and which way it turns. */
export function dragonSite(track: Track): { position: THREE.Vector3; yaw: number } {
  const p = longshipPoint(DRAGON_AT[0], DRAGON_AT[1]);
  // Drawing to world flips both axes (world x = -screen x, z = -screen y).
  const dx = -DRAGON_LOOK[0];
  const dz = -DRAGON_LOOK[1];
  let near = 0;
  for (let i = 0; i < track.n; i++) if (Math.hypot(track.x[i] - p.x, track.z[i] - p.z) < Math.hypot(track.x[near] - p.x, track.z[near] - p.z)) near = i;
  // Local +x turned onto (dx, dz): a turn of a about y takes +x to (cos a, -sin a).
  return { position: new THREE.Vector3(p.x, track.y[near], p.z), yaw: Math.atan2(-dz, dx) };
}

/** The figurehead's outline on the ground plane, in world space, for the tests. */
export function dragonFootprint(track: Track): Array<{ x: number; z: number }> {
  const { position, yaw } = dragonSite(track);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const out: Array<{ x: number; z: number }> = [];
  for (const [px] of DRAGON_PROFILE) {
    for (const pz of [-DRAGON_DEPTH / 2 - 1, DRAGON_DEPTH / 2 + 1]) {
      const x = px * DRAGON_SCALE;
      out.push({ x: position.x + x * c + pz * s, z: position.z - x * s + pz * c });
    }
  }
  return out;
}

function placeDragon(track: Track): THREE.Group {
  const k = materials();
  const { position, yaw } = dragonSite(track);
  const root = new THREE.Group();
  root.name = 'dragon';
  root.position.copy(position);
  root.rotation.y = yaw;
  root.add(buildDragonModel());
  // The stem post the head is carved onto, down into the clouds.
  const depth = position.y + 80;
  root.add(new THREE.Mesh(box(7 * DRAGON_SCALE, depth, DRAGON_DEPTH, 3.5 * DRAGON_SCALE, -depth, 0), k.wood));
  return root;
}
