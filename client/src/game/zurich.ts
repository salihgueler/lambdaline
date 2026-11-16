/**
 * Zurich for the Lake Zurich circuit: the lake itself inside the road, the
 * Quaibrücke carrying the road round the city end, the old town on the
 * Limmat beyond it (Grossmünster, Fraumünster, St. Peter), Prime Tower,
 * Uetliberg to the west, the Alps to the south and two lake steamers.
 * Scenery only, like Milan and Malmö: none of it touches the physics, and
 * nothing here stands on the road.
 */
import * as THREE from 'three';
import { LAKE_OUTFLOW, lakePoint } from '../../../shared/circuits.ts';
import { SAMPLE_SPACING, TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { Parts, box, frameAt, merge, windowTexture, windowsUv } from './milan.ts';

// Quaibrücke. Source: Wikipedia (30.5 m wide since 1984, four spans, two
// tram tracks in the middle with road lanes, bikes and sidewalks either side).
// Our road is 18 m wide, so the trams get the outer lanes here.
export const QUAI = { width: 30.5, spans: 4 } as const;
/** Zurich's trams run on metre gauge. */
const GAUGE = 1;
/** Center of each tram lane, from the road's center line. */
export const TRAM_LANE = TRACK_HALF_WIDTH + 3.4;
/** Combination masts (lamp and tram wire) along each edge, this far apart. Ours. */
const MAST_EVERY = 8;
const MAST_HEIGHT = 9;
/** The water lies this far below the lowest point of the road. */
export const WATER_BELOW = 14;

// Grossmünster. Source: German Wikipedia (twin towers 64 m, west front on the Limmat).
// St. Peter. Source: Wikipedia (tower 64 m with a 24 m helmet roof, clock faces
// 8.64 m across on all four sides, minute hand 5.73 m, hour hand 5.07 m).
// Fraumünster: no published height we could find; the slim blue-green spire is our estimate from photos.
export const GROSSMUENSTER = { towerHeight: 64, towerSide: 9, towerGap: 22 } as const;
export const ST_PETER = { height: 64, helmet: 24, side: 11, clock: 8.64, minuteHand: 5.73, hourHand: 5.07 } as const;
export const FRAUMUENSTER = { height: 72, towerSide: 8, spireFrom: 40 } as const;
// Prime Tower. Source: primetower.ch (126 m, 36 floors). The plan is an
// irregular octagon that grows as it rises; the sizes are ours.
export const PRIME_TOWER = { height: 126, floors: 36, base: 40, top: 46 } as const;

/** The old town, in its own frame: x across the Limmat (+x is the right bank), -z downstream. */
export const OLD_TOWN = { front: -45, back: -560, left: -300, right: 220, river: 22 } as const;

interface ZurichMaterials {
  water: THREE.MeshStandardMaterial;
  shore: THREE.LineBasicMaterial;
  neon: THREE.LineBasicMaterial;
  wire: THREE.LineBasicMaterial;
  deck: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  lamp: THREE.MeshBasicMaterial;
  stripe: THREE.MeshBasicMaterial;
  sandstone: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  dial: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  tramBlue: THREE.MeshStandardMaterial;
  tramWhite: THREE.MeshStandardMaterial;
  hull: THREE.MeshStandardMaterial;
  windows: THREE.MeshBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
  hill: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  snow: THREE.MeshStandardMaterial;
}

// Shared between builds, like Milan's. World.dispose frees geometry only.
let mats: ZurichMaterials | null = null;
function materials(): ZurichMaterials {
  mats ??= {
    // Night water: dark, a little glossy, lit faintly from below so the shape of the lake reads.
    water: new THREE.MeshStandardMaterial({ color: 0x0b2a44, roughness: 0.25, metalness: 0.6, emissive: 0x06223a, emissiveIntensity: 0.9 }),
    shore: new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS.ghostDeep).multiplyScalar(1.1), toneMapped: false, transparent: true, opacity: 0.7 }),
    neon: new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.05), toneMapped: false, transparent: true, opacity: 0.9 }),
    wire: new THREE.LineBasicMaterial({ color: 0x9aa4b4, transparent: true, opacity: 0.6 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.5, metalness: 0.7 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x8a919c, roughness: 0.3, metalness: 0.9 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1d6).multiplyScalar(2), toneMapped: false }),
    stripe: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.2), toneMapped: false }),
    // Floodlit sandstone and plaster; the surfaces stay under the bloom threshold.
    sandstone: new THREE.MeshStandardMaterial({ color: 0x9c8c74, roughness: 0.85, emissive: 0x3a2c1c, emissiveIntensity: 0.8 }),
    plaster: new THREE.MeshStandardMaterial({
      color: 0x8c8478,
      roughness: 0.9,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.45,
    }),
    roof: new THREE.MeshStandardMaterial({ color: 0x4a2a22, roughness: 0.9, emissive: 0x1a0c08, emissiveIntensity: 0.6 }),
    copper: new THREE.MeshStandardMaterial({ color: 0x3f8f86, roughness: 0.55, metalness: 0.3, emissive: 0x0f3b36, emissiveIntensity: 0.8 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.3, metalness: 0.9, emissive: 0xffa31a, emissiveIntensity: 1.4 }),
    dial: new THREE.MeshStandardMaterial({ color: 0x101218, roughness: 0.6, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x6f8f86,
      roughness: 0.3,
      metalness: 0.6,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.5,
      fog: false,
    }),
    // VBZ blue and white. The exact blue is ours.
    tramBlue: new THREE.MeshStandardMaterial({ color: 0x0a4f9e, roughness: 0.5, metalness: 0.3, emissive: 0x05224a, emissiveIntensity: 0.6 }),
    tramWhite: new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.5, metalness: 0.2, emissive: 0x30343a, emissiveIntensity: 0.6 }),
    hull: new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.6, emissive: 0x2a2c30, emissiveIntensity: 0.7 }),
    windows: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd08a).multiplyScalar(1.6), toneMapped: false }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }),
    // Far scenery skips the fog, like Milan's skyline, so it stays on the horizon.
    hill: new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 1, emissive: 0x0a0f1a, emissiveIntensity: 1, fog: false, flatShading: true }),
    rock: new THREE.MeshStandardMaterial({ color: 0x232a3a, roughness: 1, emissive: 0x111726, emissiveIntensity: 1, fog: false, flatShading: true }),
    snow: new THREE.MeshStandardMaterial({ color: 0xc8d4ea, roughness: 0.8, emissive: 0x5a6884, emissiveIntensity: 0.9, fog: false, flatShading: true }),
  };
  return mats;
}

/** The landmarks of the Zurich circuit. */
export function buildZurich(track: Track): THREE.Group {
  const zurich = new THREE.Group();
  zurich.name = 'zurich';
  zurich.add(placeLake(track), placeQuaibruecke(track), placeOldTown(track), placeUetliberg(track), placeAlps(track), placeSteamers(track));
  return zurich;
}

function lowestRoad(track: Track): number {
  let low = Infinity;
  for (let i = 0; i < track.n; i++) low = Math.min(low, track.y[i]);
  return low;
}

/** Height of the water surface. */
export function waterLevel(track: Track): number {
  return lowestRoad(track) - WATER_BELOW;
}

// ---------------------------------------------------------------------------
// The lake

/**
 * The shoreline: the road's inner edge pushed 3 m further in, so the water
 * fills the lake right up to the road and no further.
 */
export function lakeShore(track: Track): Array<{ x: number; z: number }> {
  let area = 0;
  for (let i = 0; i < track.n; i++) {
    const j = (i + 1) % track.n;
    area += track.x[i] * track.z[j] - track.x[j] * track.z[i];
  }
  const inward = area > 0 ? 1 : -1;
  const off = TRACK_HALF_WIDTH + 3;
  const shore: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < track.n; i += 2) {
    shore.push({ x: track.x[i] - inward * track.tz[i] * off, z: track.z[i] + inward * track.tx[i] * off });
  }
  return shore;
}

function placeLake(track: Track): THREE.Group {
  const k = materials();
  const y = waterLevel(track);
  const shore = lakeShore(track);
  // ShapeGeometry lies in x-y; turning it down onto the ground maps shape y to world -z.
  const shape = new THREE.Shape(shore.map((p) => new THREE.Vector2(p.x, -p.z)));
  const water = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, y, 0);
  const root = new THREE.Group();
  root.name = 'lake-zurich';
  root.add(new THREE.Mesh(water, k.water));
  const line = shore.map((p) => new THREE.Vector3(p.x, y + 0.2, p.z));
  line.push(line[0].clone());
  root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), k.shore));
  return root;
}

// ---------------------------------------------------------------------------
// Quaibrücke

/**
 * Where the bridge goes: the road round the city end, from Bellevue to
 * Bürkliplatz. Samples near the line between the two, before the start line.
 */
export function quaiSite(track: Track): { span: number[] } {
  const a = lakePoint(...LAKE_OUTFLOW.bellevue);
  const b = lakePoint(...LAKE_OUTFLOW.buerkliplatz);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const span: number[] = [];
  for (let i = Math.floor(track.n / 2); i < track.n; i++) {
    const t = ((track.x[i] - a.x) * dx + (track.z[i] - a.z) * dz) / len2;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    if (t > -0.3 && t < 1.3 && Math.hypot(track.x[i] - px, track.z[i] - pz) < 28) span.push(i);
  }
  return { span };
}

function placeQuaibruecke(track: Track): THREE.Group {
  const k = materials();
  const { span } = quaiSite(track);
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  const wires: number[] = [];
  const half = QUAI.width / 2;
  const top = -1.6; // the road's own deck reaches 1.6 m under its surface
  const water = waterLevel(track);

  span.forEach((i, n) => {
    const m = frameAt(track, i, true);
    const d = SAMPLE_SPACING * 1.04;
    parts.add(k.deck, box(QUAI.width, 1.2, d, 0, top - 1.2, 0), m);
    parts.add(k.steel, box(QUAI.width - 2, 1.6, d, 0, top - 2.8, 0), m); // the steel girders under the slab
    for (const s of [1, -1]) {
      // Tram lane: slab at road level, metre-gauge rails, and the railing on the edge.
      parts.add(k.deck, box(half - TRACK_HALF_WIDTH, 0.3, d, s * (TRACK_HALF_WIDTH + (half - TRACK_HALF_WIDTH) / 2), -0.3, 0), m);
      for (const r of [-GAUGE / 2, GAUGE / 2]) parts.add(k.rail, box(0.12, 0.12, d, s * TRAM_LANE + r, 0, 0), m);
      parts.add(k.steel, box(0.15, 1.1, d, s * (half - 0.1), 0, 0), m);
      parts.add(k.stripe, box(0.3, 0.25, d, s * (half + 0.1), top - 0.8, 0), m);
    }
    // Combination masts: a lamp on top and the tram wires hung from an arm.
    if (n % MAST_EVERY === 0) {
      for (const s of [1, -1]) {
        parts.add(k.steel, box(0.35, MAST_HEIGHT, 0.35, s * (half - 0.5), 0, 0), m);
        parts.add(k.steel, box(3.2, 0.2, 0.2, s * (half - 2), MAST_HEIGHT - 1.4, 0), m);
        parts.add(k.lamp, box(1.4, 0.35, 0.7, s * (half - 1.2), MAST_HEIGHT - 0.3, 0), m);
      }
    }
  });
  // The tram wire over each lane, straight from mast to mast.
  for (let n = 0; n + MAST_EVERY < span.length; n += MAST_EVERY) {
    const a = frameAt(track, span[n], true);
    const b = frameAt(track, span[n + MAST_EVERY], true);
    for (const s of [1, -1]) {
      const p = new THREE.Vector3(s * TRAM_LANE, 6, 0).applyMatrix4(a);
      const q = new THREE.Vector3(s * TRAM_LANE, 6, 0).applyMatrix4(b);
      wires.push(p.x, p.y, p.z, q.x, q.y, q.z);
    }
  }
  // Three piers between the four spans, down into the water.
  const piers: THREE.BufferGeometry[] = [];
  for (let p = 1; p < QUAI.spans; p++) {
    const i = span[Math.round((span.length * p) / QUAI.spans)];
    const m = frameAt(track, i);
    const depth = track.y[i] + top - 2.8 - water + 2;
    piers.push(box(QUAI.width - 4, depth, 3, 0, top - 2.8 - depth, 0).applyMatrix4(m));
  }
  const pierGeo = merge(piers);
  lines.push(new THREE.EdgesGeometry(pierGeo, 25));
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));

  const root = new THREE.Group();
  root.name = 'quaibruecke';
  root.add(parts.meshes('quaibruecke-deck'), new THREE.Mesh(pierGeo, k.sandstone), new THREE.LineSegments(merge(lines), k.neon), new THREE.LineSegments(wireGeo, k.wire));
  root.add(placeTram(track, span));
  return root;
}

/** A VBZ tram waiting on the left lane: five sections, each following the curve. */
function placeTram(track: Track, span: number[]): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const sections = 5;
  const step = 4; // samples per section, about 8 m
  const first = Math.max(0, Math.floor(span.length / 2) - Math.floor((sections * step) / 2));
  for (let s = 0; s < sections; s++) {
    const i = span[Math.min(span.length - 1, first + s * step + step / 2)];
    const m = frameAt(track, i, true);
    const len = step * SAMPLE_SPACING - 0.6;
    parts.add(k.tramWhite, box(2.4, 1.2, len, TRAM_LANE, 0.4, 0), m);
    parts.add(k.windows, box(2.42, 1.1, len - 1, TRAM_LANE, 1.6, 0), m);
    parts.add(k.tramBlue, box(2.4, 0.9, len, TRAM_LANE, 2.7, 0), m);
    parts.add(k.steel, box(0.6, 0.6, 1.4, TRAM_LANE, 3.6, 0), m); // roof equipment
  }
  return parts.meshes('vbz-tram');
}

// ---------------------------------------------------------------------------
// The old town

/** Where the old town stands: past the bridge, the Limmat running away from the lake. */
export function oldTownSite(track: Track): { position: THREE.Vector3; yaw: number; out: THREE.Vector3 } {
  const a = lakePoint(...LAKE_OUTFLOW.bellevue);
  const b = lakePoint(...LAKE_OUTFLOW.buerkliplatz);
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const lake = lakePoint(300, 250);
  const out = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize();
  if (out.x * (mid.x - lake.x) + out.z * (mid.z - lake.z) < 0) out.negate();
  const { span } = quaiSite(track);
  let y = 0;
  for (const i of span) y += track.y[i];
  y = y / span.length - 8;
  // Local -z is downstream: rotation.y = yaw turns (0, 0, -1) onto `out`.
  return { position: new THREE.Vector3(mid.x, y, mid.z), yaw: Math.atan2(-out.x, -out.z), out };
}

/** A house with a pitched roof, standing on y = 0, ridge along local z. */
function house(parts: Parts, w: number, h: number, d: number, x: number, z: number): void {
  const k = materials();
  parts.add(k.plaster, windowsUv(box(w, h, d, x, 0, z), w / 24, h / 28));
  const roof = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.4, 0), new THREE.Vector2(w / 2 + 0.4, 0), new THREE.Vector2(0, w * 0.45)]);
  parts.add(k.roof, new THREE.ExtrudeGeometry(roof, { depth: d + 0.8, bevelEnabled: false }).translate(x, h, z - d / 2 - 0.4));
}

function grossmuenster(parts: Parts, lines: THREE.BufferGeometry[]): void {
  const k = materials();
  const g = GROSSMUENSTER;
  const x = 55; // the west front, looking across the Limmat
  const z = -300;
  // Nave and choir running east from the towers, with their roofs.
  const body = merge([box(60, 22, 26, x + 30, 0, z), box(20, 18, 16, x + 70, 0, z)]);
  parts.add(k.sandstone, body);
  lines.push(new THREE.EdgesGeometry(body, 25));
  const nave = new THREE.Shape([new THREE.Vector2(-13.5, 0), new THREE.Vector2(13.5, 0), new THREE.Vector2(0, 9)]);
  parts.add(k.roof, new THREE.ExtrudeGeometry(nave, { depth: 60, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x, 22, z));
  // The twin towers: square shafts, an octagonal belfry, then the small domed caps of 1787.
  for (const s of [1, -1]) {
    const tz = z + (s * g.towerGap) / 2;
    const shaftTop = g.towerHeight - 18;
    const tower = merge([
      box(g.towerSide, shaftTop, g.towerSide, x, 0, tz),
      new THREE.CylinderGeometry(g.towerSide * 0.48, g.towerSide * 0.52, 10, 8).translate(x, shaftTop + 5, tz),
    ]);
    parts.add(k.sandstone, tower);
    lines.push(new THREE.EdgesGeometry(tower, 25));
    const dome = merge([
      new THREE.SphereGeometry(g.towerSide * 0.48, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, shaftTop + 10, tz),
      new THREE.CylinderGeometry(0.4, 1.2, g.towerHeight - shaftTop - 10 - g.towerSide * 0.48, 8).translate(x, (shaftTop + 10 + g.towerSide * 0.48 + g.towerHeight) / 2, tz),
    ]);
    parts.add(k.copper, dome);
    // Lit belfry openings.
    for (const f of [1, -1]) parts.add(k.windows, box(0.2, 5, 2, x + f * (g.towerSide * 0.5 + 0.05), shaftTop + 2.5, tz));
  }
}

function fraumuenster(parts: Parts, lines: THREE.BufferGeometry[]): void {
  const k = materials();
  const f = FRAUMUENSTER;
  const x = -62;
  const z = -260;
  const body = merge([box(18, 20, 64, x, 0, z), box(34, 20, 12, x, 0, z - 20)]);
  parts.add(k.sandstone, body);
  lines.push(new THREE.EdgesGeometry(body, 25));
  const nave = new THREE.Shape([new THREE.Vector2(-9.5, 0), new THREE.Vector2(9.5, 0), new THREE.Vector2(0, 8)]);
  parts.add(k.roof, new THREE.ExtrudeGeometry(nave, { depth: 64, bevelEnabled: false }).translate(x, 20, z - 32));
  // The tower at the upstream end, and its slim pointed spire.
  const tz = z + 36;
  const tower = box(f.towerSide, f.spireFrom, f.towerSide, x, 0, tz);
  parts.add(k.sandstone, tower);
  lines.push(new THREE.EdgesGeometry(tower, 25));
  parts.add(k.copper, new THREE.ConeGeometry(f.towerSide * 0.62, f.height - f.spireFrom, 8).rotateY(Math.PI / 8).translate(x, f.spireFrom + (f.height - f.spireFrom) / 2, tz));
  parts.add(k.gold, new THREE.SphereGeometry(0.5, 8, 6).translate(x, f.height + 0.4, tz));
}

/** St. Peter: the square tower, its helmet roof, and the four big gold-rimmed clock faces. */
function stPeter(parts: Parts, lines: THREE.BufferGeometry[]): void {
  const k = materials();
  const p = ST_PETER;
  const x = -150;
  const z = -360;
  const shaft = p.height - p.helmet;
  const tower = box(p.side, shaft, p.side, x, 0, z);
  parts.add(k.sandstone, tower);
  lines.push(new THREE.EdgesGeometry(tower, 25));
  parts.add(k.roof, new THREE.ConeGeometry(p.side * 0.72, p.helmet, 4).rotateY(Math.PI / 4).translate(x, shaft + p.helmet / 2, z));
  const nave = merge([box(24, 16, 36, x - 26, 0, z)]);
  parts.add(k.plaster, nave);
  lines.push(new THREE.EdgesGeometry(nave, 25));
  // The clock faces fill most of each side of the tower, as on the real one.
  const at = shaft - p.clock / 2 - 1.5;
  for (let f = 0; f < 4; f++) {
    const m = new THREE.Matrix4().makeRotationY((f * Math.PI) / 2).setPosition(x, 0, z);
    const face = p.side / 2 + 0.15;
    parts.add(k.dial, new THREE.CircleGeometry(p.clock / 2, 40).translate(0, at, face), m.clone());
    parts.add(k.gold, new THREE.RingGeometry(p.clock / 2 - 0.35, p.clock / 2, 40).translate(0, at, face + 0.03), m.clone());
    // Twelve gold hour marks and the hands at ten past ten.
    for (let h = 0; h < 12; h++) {
      const a = (h * Math.PI) / 6;
      parts.add(k.gold, box(0.25, 0.8, 0.05, 0, 0, 0).translate(0, p.clock / 2 - 1.1, 0).rotateZ(a).translate(0, at, face + 0.05), m.clone());
    }
    parts.add(k.gold, box(0.35, p.minuteHand * 0.75, 0.06, 0, 0, 0).rotateZ(-Math.PI / 3).translate(0, at, face + 0.08), m.clone());
    parts.add(k.gold, box(0.45, p.hourHand * 0.55, 0.06, 0, 0, 0).rotateZ(Math.PI / 3).translate(0, at, face + 0.1), m.clone());
  }
}

/** Prime Tower: an irregular octagon of green glass, a little wider at the top than at the foot. */
export function buildPrimeTower(): THREE.Group {
  const k = materials();
  const p = PRIME_TOWER;
  const plan = (w: number): THREE.Vector2[] => {
    const r = w / 2;
    const c = r * 0.62;
    return [
      new THREE.Vector2(-c, -r),
      new THREE.Vector2(c * 1.1, -r),
      new THREE.Vector2(r, -c * 0.8),
      new THREE.Vector2(r * 0.95, c),
      new THREE.Vector2(c * 0.9, r),
      new THREE.Vector2(-c, r * 0.9),
      new THREE.Vector2(-r, c * 0.9),
      new THREE.Vector2(-r * 0.92, -c),
    ];
  };
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(plan(p.base)), { depth: p.height, steps: 8, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  // Grow the plan with height.
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const s = 1 + ((p.top - p.base) / p.base) * (pos.getY(i) / p.height);
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i), pos.getZ(i) * s);
  }
  geo.computeVertexNormals();
  windowsUv(geo, 1 / 24, 1 / 28);
  const g = new THREE.Group();
  g.name = 'prime-tower';
  g.add(new THREE.Mesh(geo, k.glass));
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), k.neon));
  g.add(new THREE.Mesh(box(2, 2, 2, 0, p.height, 0), k.beacon));
  return g;
}

function placeOldTown(track: Track): THREE.Group {
  const k = materials();
  const site = oldTownSite(track);
  const o = OLD_TOWN;
  const root = new THREE.Group();
  root.name = 'zurich-old-town';
  root.position.copy(site.position);
  root.rotation.y = site.yaw;

  // Two banks with the Limmat between them, a few metres lower.
  const depth = o.front - o.back;
  const zc = (o.front + o.back) / 2;
  const leftW = -o.river - o.left;
  const rightW = o.right - o.river;
  root.add(new THREE.Mesh(merge([box(leftW, 2, depth, o.left + leftW / 2, -2, zc), box(rightW, 2, depth, o.river + rightW / 2, -2, zc)]), k.deck));
  root.add(new THREE.Mesh(box(o.river * 2, 0.5, depth, 0, -4, zc), k.water));
  const stripe: THREE.BufferGeometry[] = [];
  for (const [x0, x1] of [
    [o.left, -o.river],
    [o.river, o.right],
  ]) {
    stripe.push(box(x1 - x0, 0.25, 0.4, (x0 + x1) / 2, -1.2, o.front), box(x1 - x0, 0.25, 0.4, (x0 + x1) / 2, -1.2, o.back));
  }
  for (const x of [o.left, -o.river, o.river, o.right]) stripe.push(box(0.4, 0.25, depth, x, -1.2, zc));
  root.add(new THREE.Mesh(merge(stripe), k.stripe));
  // Pylons down into the clouds, like the ones under the road.
  const legs: THREE.BufferGeometry[] = [];
  const legDepth = site.position.y + 130;
  for (const x of [o.left + 40, -60, 60, o.right - 40]) {
    for (let z = o.front - 40; z > o.back; z -= 120) legs.push(new THREE.CylinderGeometry(1.6, 2.4, legDepth, 10, 1, true).translate(x, -2 - legDepth / 2, z));
  }
  root.add(new THREE.Mesh(merge(legs), k.steel));

  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  grossmuenster(parts, lines);
  fraumuenster(parts, lines);
  stPeter(parts, lines);
  // Old town houses along both quays and the lanes behind, kept off the churches.
  const keepOut = [
    { x0: 40, x1: 140, z0: -330, z1: -270 },
    { x0: -85, x1: -40, z0: -305, z1: -215 },
    { x0: -190, x1: -135, z0: -385, z1: -335 },
  ];
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const col of [-40, -100, -160, -220, -270, 40, 95, 150, 195]) {
    for (let z = o.front - 30; z > o.back + 20; z -= 26) {
      const w = 12 + rnd() * 6;
      const d = 16 + rnd() * 6;
      const h = 13 + rnd() * 10;
      const inside = keepOut.some((r) => col + w / 2 > r.x0 && col - w / 2 < r.x1 && z + d / 2 > r.z0 && z - d / 2 < r.z1);
      if (!inside) house(parts, w, h, d, col, z);
    }
  }
  root.add(parts.meshes('old-town'), new THREE.LineSegments(merge(lines), k.neon));

  // Warm floodlights on the churches, as at night on the Limmat.
  for (const [x, z] of [
    [20, -300],
    [-25, -250],
    [-110, -360],
  ]) {
    const flood = new THREE.SpotLight(0xffe2bf, 0.35, 200, Math.PI / 5, 0.6, 0);
    flood.position.set(x, 3, z);
    flood.target.position.set(x * 2.2, 40, z);
    root.add(flood, flood.target);
  }

  // Prime Tower downstream in Zurich West, on its own pad.
  const prime = new THREE.Group();
  prime.position.set(-240, 0, o.back - 140);
  prime.add(new THREE.Mesh(box(70, 2, 70, 0, -2, 0), k.deck));
  prime.add(new THREE.Mesh(new THREE.CylinderGeometry(2, 2.6, legDepth, 10, 1, true).translate(0, -2 - legDepth / 2, 0), k.steel));
  prime.add(buildPrimeTower());
  root.add(prime);
  return root;
}

// ---------------------------------------------------------------------------
// Uetliberg, the Alps and the steamers

/** A ridge of low peaks rising out of the clouds, with the last `snow` of each one white. */
function range(peaks: Array<[number, number, number, number]>, snow: number): THREE.Group {
  const k = materials();
  const rock: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  for (const [x, z, h, r] of peaks) {
    rock.push(new THREE.ConeGeometry(r, h, 7, 1).rotateY(x * 0.01).translate(x, h / 2, z));
    if (snow > 0) {
      const sh = h * snow;
      white.push(new THREE.ConeGeometry(r * snow * 1.03, sh, 7, 1).rotateY(x * 0.01).translate(x, h - sh / 2 + 0.5, z));
    }
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(merge(rock), snow > 0 ? k.rock : k.hill));
  if (white.length) g.add(new THREE.Mesh(merge(white), k.snow));
  return g;
}

/** Track extents, for placing the far scenery. */
function extents(track: Track): { xMin: number; xMax: number; zMin: number; zMax: number } {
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
  return { xMin, xMax, zMin, zMax };
}

/**
 * Uetliberg, the long wooded hill on the west side of the city, with its TV
 * tower lit on top. West is +x on this map. Heights here are ours.
 */
export const UETLIBERG = { distance: 650, tower: 180 } as const;

function placeUetliberg(track: Track): THREE.Group {
  const k = materials();
  const { xMax, zMax } = extents(track);
  const ridge = range(
    [
      [0, -260, 150, 170],
      [0, -120, 190, 190],
      [0, 20, 215, 200],
      [0, 160, 200, 190],
      [0, 300, 165, 170],
    ],
    0,
  );
  const tower = new THREE.Group();
  tower.add(new THREE.Mesh(merge([new THREE.CylinderGeometry(1.5, 3.5, UETLIBERG.tower, 10).translate(0, UETLIBERG.tower / 2, 0), box(9, 6, 9, 0, UETLIBERG.tower * 0.55, 0)]), k.steel));
  for (const y of [UETLIBERG.tower * 0.5, UETLIBERG.tower * 0.8, UETLIBERG.tower]) tower.add(new THREE.Mesh(box(1.6, 1.6, 1.6, 0, y, 0), k.beacon));
  tower.position.set(0, 205, 20);
  ridge.add(tower);
  ridge.name = 'uetliberg';
  // Feet in the clouds, which lie at y = -70.
  ridge.position.set(xMax + UETLIBERG.distance, -90, zMax - 60);
  return ridge;
}

/** The Alps, far off to the south, the way you see them down the lake on a clear day. Our own shapes. */
export const ALPS_DISTANCE = 1900;
/** The heights below are shaped for the look, then scaled so the range sits low on the horizon. */
const ALPS_SCALE = 0.6;

function placeAlps(track: Track): THREE.Group {
  const { xMin, xMax, zMin } = extents(track);
  const cx = (xMin + xMax) / 2;
  const peaks: Array<[number, number, number, number]> = [];
  // Fixed so every build is the same: x across, depth, height, base radius.
  const spec: Array<[number, number, number]> = [
    [-1700, 0, 420],
    [-1350, 120, 520],
    [-1000, -60, 640],
    [-700, 80, 560],
    [-420, -40, 760],
    [-120, 60, 690],
    [180, -80, 820],
    [480, 40, 600],
    [760, -30, 720],
    [1050, 90, 540],
    [1350, -50, 650],
    [1650, 60, 480],
  ];
  for (const [x, dz, h] of spec) peaks.push([cx + x, -dz, h * ALPS_SCALE, h * ALPS_SCALE * 0.75]);
  // A lower row in front, without snow.
  const front: Array<[number, number, number, number]> = spec.map(([x, , h], i) => [cx + x + 150, 260 + (i % 2) * 60, h * ALPS_SCALE * 0.4, h * ALPS_SCALE * 0.55]);
  const alps = new THREE.Group();
  alps.name = 'alps';
  alps.add(range(peaks, 0.28), range(front, 0));
  alps.position.set(0, -110, zMin - ALPS_DISTANCE);
  return alps;
}

/** Lake steamers, white paddle boats with two decks of lit windows. Sizes are ours. */
export const STEAMER = { length: 44, beam: 8 } as const;
/** Where they sit on the drawing, and which way they point (another drawing point). */
const STEAMER_SPOTS: Array<[[number, number], [number, number]]> = [
  [
    [255, 245],
    [300, 280],
  ],
  [
    [140, 130],
    [100, 95],
  ],
];

export function steamerSites(): Array<{ x: number; z: number; yaw: number }> {
  return STEAMER_SPOTS.map(([at, toward]) => {
    const p = lakePoint(...at);
    const q = lakePoint(...toward);
    return { x: p.x, z: p.z, yaw: Math.atan2(q.x - p.x, q.z - p.z) };
  });
}

function placeSteamers(track: Track): THREE.Group {
  const k = materials();
  const y = waterLevel(track);
  const root = new THREE.Group();
  root.name = 'steamers';
  const s = STEAMER;
  const geo = (): THREE.Group => {
    const parts = new Parts();
    const hull = new THREE.Shape([
      new THREE.Vector2(-s.beam / 2, -s.length / 2),
      new THREE.Vector2(s.beam / 2, -s.length / 2),
      new THREE.Vector2(s.beam / 2, s.length / 2 - 8),
      new THREE.Vector2(0, s.length / 2),
      new THREE.Vector2(-s.beam / 2, s.length / 2 - 8),
    ]);
    // Shape y is the boat's length; laid flat it runs along -z, so turn it back.
    parts.add(k.hull, new THREE.ExtrudeGeometry(hull, { depth: 3, bevelEnabled: false }).rotateX(-Math.PI / 2).rotateY(Math.PI));
    parts.add(k.hull, box(s.beam - 1.5, 2.6, s.length - 16, 0, 3, -2));
    parts.add(k.windows, box(s.beam - 1.4, 1, s.length - 17, 0, 3.8, -2));
    parts.add(k.hull, box(s.beam - 3, 2.2, s.length - 26, 0, 5.6, -4));
    parts.add(k.windows, box(s.beam - 2.9, 0.8, s.length - 27, 0, 6.3, -4));
    for (const side of [1, -1]) parts.add(k.steel, new THREE.CylinderGeometry(3, 3, 1.2, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(side * (s.beam / 2 + 0.6), 3, 2));
    parts.add(k.tramBlue, new THREE.CylinderGeometry(0.9, 0.9, 4, 10).translate(0, 9.5, 0));
    return parts.meshes('steamer');
  };
  for (const p of steamerSites()) {
    const boat = geo();
    boat.position.set(p.x, y, p.z);
    boat.rotation.y = p.yaw;
    root.add(boat);
  }
  return root;
}
