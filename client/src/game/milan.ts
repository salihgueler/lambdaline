/**
 * More of Milan for the Duomo circuit: the Galleria Vittorio Emanuele II over
 * the end of the start straight, and the skyline of CityLife, Centrale and
 * Porta Nuova on the horizon. Scenery only, like the Duomo: none of it touches
 * the physics, and nothing here stands on the road.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';

// Galleria Vittorio Emanuele II. Sources: Wikipedia (arm vaults 14.5 m wide,
// rising 8.5 m), INCAET (arms 196 m and 105 m), Lombardia Beni Culturali
// (octagon 36.6 m across, dome rising 12.15 m, 47.08 m from the ground to the lantern).
export const GALLERIA = {
  /** The east-west arm. The road runs through it. */
  armLength: 105,
  realArmWidth: 14.5,
  /** Ours is wider than the real 14.5 m so the 18 m road and the chase camera fit. */
  armWidth: 23,
  /** The cornice the vault springs from: about four floors of shops and offices. */
  vaultSpring: 24,
  vaultRise: 8.5,
  realOctagonSpan: 36.6,
  domeRise: 12.15,
  lanternBase: 47.08,
  /** The north-south arm is cut short on both sides of the octagon. */
  stubLength: 30,
};

/** Octagon apothem. Its sides are as wide as the arms, so it grows with them. */
export const OCTAGON_APOTHEM = GALLERIA.armWidth / 2 / Math.tan(Math.PI / 8);
const DRUM_TOP = GALLERIA.lanternBase - GALLERIA.domeRise;
const VAULT_TOP = GALLERIA.vaultSpring + GALLERIA.vaultRise;
const WALL = 1.5;
/** How far the walls reach below the road, so you never see under them. */
const SKIRT = 6;

// The skyline, roof or spire heights in meters. Sources: Wikipedia, Domus.
export const SKYLINE = {
  unicredit: 231, // with its 80.5 m spire
  unicreditSpire: 80.5,
  allianz: 209,
  generali: 177,
  libeskind: 175,
  palazzoLombardia: 161,
  pirelli: 127,
  boscoVerticaleD: 116,
  boscoVerticaleE: 84,
};

interface MilanMaterials {
  stone: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  ironLine: THREE.LineBasicMaterial;
  neon: THREE.MeshBasicMaterial;
  glass: THREE.MeshStandardMaterial;
  shop: THREE.MeshBasicMaterial;
  windows: THREE.MeshBasicMaterial;
  floor: THREE.MeshStandardMaterial;
  stripe: THREE.MeshBasicMaterial;
  tower: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  led: THREE.MeshBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
}

// Shared between builds, like the Duomo's. World.dispose frees geometry only.
let mats: MilanMaterials | null = null;
function materials(): MilanMaterials {
  mats ??= {
    // Dark stone with neon roof lines, in the same style as the road: the
    // shop fronts and windows are the light. Every surface color here stays
    // under the bloom threshold (0.78); only the neon and the stripe flare.
    stone: new THREE.MeshStandardMaterial({ color: 0x4d4654, roughness: 0.85, metalness: 0.05, emissive: 0x1c1524, emissiveIntensity: 0.6 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x0f1a22, roughness: 0.5, metalness: 0.6, emissive: 0x3fd8ff, emissiveIntensity: 0.85 }),
    ironLine: new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.1), toneMapped: false }),
    neon: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.25), toneMapped: false }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x8fa9bf,
      roughness: 0.1,
      metalness: 0.3,
      emissive: 0x1a2430,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    shop: new THREE.MeshBasicMaterial({ color: 0xe0a860 }),
    windows: new THREE.MeshBasicMaterial({ color: 0x8a6a45 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.7, metalness: 0.1 }),
    stripe: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.2), toneMapped: false }),
    // The skyline is far beyond the fog's reach, so it skips the fog and stays
    // dark against the sky instead, with lit windows.
    tower: new THREE.MeshStandardMaterial({
      color: 0x161826,
      roughness: 0.6,
      metalness: 0.3,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.6,
      fog: false,
    }),
    green: new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.9, emissive: 0x10260e, emissiveIntensity: 0.8, fog: false }),
    led: new THREE.MeshBasicMaterial({ color: 0xa8b8d6, fog: false }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }),
  };
  return mats;
}

/**
 * A tile of office windows, some lit. Built from bytes so it also loads in Node.
 * Four wide window bands across and eight floors up: dots a few pixels across
 * shimmered at 400 m, wide bands average out cleanly in the mipmaps.
 */
export function windowTexture(): THREE.DataTexture {
  const size = 64;
  const cols = 4;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const data = new Uint8Array(size * size * 4);
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const lit = rnd() < 0.5;
      const warm = rnd();
      for (let y = 2; y < ch - 2; y++) {
        for (let x = 1; x < cw - 1; x++) {
          const i = ((cy * ch + y) * size + cx * cw + x) * 4;
          // Unlit windows stay a little above black so the bands do not flicker on and off.
          data[i] = lit ? 235 : 34;
          data[i + 1] = lit ? 180 + Math.round(warm * 40) : 36;
          data[i + 2] = lit ? 120 + Math.round(warm * 70) : 48;
          data[i + 3] = 255;
        }
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** A box resting on y0, centered on x and z. */
export function box(w: number, h: number, d: number, x: number, y0: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);
}

/** Merge geometries that may mix indexed and non-indexed buffers. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(flat);
  for (const g of flat) g.dispose();
  if (!merged) throw new Error('Milan geometry would not merge');
  return merged;
}

/** Geometry sorted by material while a building is put together. */
export class Parts {
  private readonly lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry, m?: THREE.Matrix4): void {
    if (m) geo.applyMatrix4(m);
    let list = this.lists.get(mat);
    if (!list) this.lists.set(mat, (list = []));
    list.push(geo);
  }
  meshes(name: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    for (const [mat, list] of this.lists) g.add(new THREE.Mesh(merge(list), mat));
    return g;
  }
}

/** The barrel vault's cross-section: a half ellipse ring, `thick` deep below the curve. */
function vaultRing(halfW: number, rise: number, thick: number): THREE.Shape {
  const n = 18;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (Math.PI * i) / n;
    pts.push(new THREE.Vector2(Math.cos(t) * halfW, Math.sin(t) * rise));
  }
  for (let i = n; i >= 0; i--) {
    const t = (Math.PI * i) / n;
    pts.push(new THREE.Vector2(Math.cos(t) * (halfW - thick), Math.sin(t) * (rise - thick)));
  }
  return new THREE.Shape(pts);
}

/** A shape extruded along local z, centered on z = 0. */
function extrudeZ(shape: THREE.Shape, depth: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 18 }).translate(0, 0, -depth / 2);
}

/**
 * One slice of arcade, `len` long, in a frame where x is across, y is up from
 * the floor and z runs along the arm. `beat` picks which slices get a rib and
 * which get windows, so the facade has a rhythm.
 */
function arcadeSlice(parts: Parts, m: THREE.Matrix4, len: number, beat: number): void {
  const k = materials();
  const half = GALLERIA.armWidth / 2;
  const { vaultSpring: spring, vaultRise: rise } = GALLERIA;
  const d = len * 1.04; // a little overlap so slopes leave no cracks
  for (const side of [1, -1]) {
    parts.add(k.stone, box(WALL, spring + SKIRT, d, side * (half + WALL / 2), -SKIRT, 0), m);
    parts.add(k.stone, box(2.4, 1, d, side * (half - 0.6), spring - 1, 0), m); // cornice
    parts.add(k.stone, box(3, 0.6, d, side * (half + 1.5), spring, 0), m); // roof walk
    parts.add(k.stripe, box(0.4, 0.25, d, side * (half + WALL + 0.2), -SKIRT, 0), m);
    // Neon along the cornice inside and along the roof line outside.
    parts.add(k.neon, box(0.2, 0.2, d, side * (half - 1.85), spring - 1.1, 0), m);
    parts.add(k.neon, box(0.2, 0.2, d, side * (half + 3.05), spring + 0.6, 0), m);
    if (beat % 3 !== 2) parts.add(k.shop, box(0.3, 5, d, side * (half - 0.15), 0.8, 0), m);
    if (beat % 2 === 0) {
      parts.add(k.windows, box(0.3, 3, d, side * (half - 0.15), 10, 0), m);
      parts.add(k.windows, box(0.3, 3, d, side * (half - 0.15), 16, 0), m);
      // Lit windows on the outside too, so it reads as a building from the track.
      parts.add(k.windows, box(0.2, 3, d * 0.6, side * (half + WALL + 0.05), 10, 0), m);
      parts.add(k.windows, box(0.2, 3, d * 0.6, side * (half + WALL + 0.05), 16, 0), m);
    }
  }
  parts.add(k.floor, box(GALLERIA.armWidth, 0.4, d, 0, -0.9, 0), m);
  parts.add(k.glass, extrudeZ(vaultRing(half, rise, 0.06), d).translate(0, spring, 0), m);
  if (beat % 3 === 0) parts.add(k.iron, extrudeZ(vaultRing(half, rise, 0.5), 0.5).translate(0, spring, 0), m);
}

/** The arch at each end of the arm: a stone front with the vault's outline cut through it. */
function endFacade(): THREE.BufferGeometry {
  const half = GALLERIA.armWidth / 2;
  const w = GALLERIA.armWidth / 2 + 7;
  const top = VAULT_TOP + 4;
  const s = new THREE.Shape([new THREE.Vector2(-w, -SKIRT), new THREE.Vector2(w, -SKIRT), new THREE.Vector2(w, top), new THREE.Vector2(-w, top)]);
  const hole = new THREE.Path();
  hole.moveTo(-half, -SKIRT + 0.5);
  hole.lineTo(half, -SKIRT + 0.5);
  hole.lineTo(half, GALLERIA.vaultSpring);
  for (let i = 1; i <= 18; i++) {
    const t = (Math.PI * i) / 18;
    hole.lineTo(Math.cos(t) * half, GALLERIA.vaultSpring + Math.sin(t) * GALLERIA.vaultRise);
  }
  hole.lineTo(-half, -SKIRT + 0.5);
  s.holes.push(hole);
  return extrudeZ(s, 2);
}

/** The octagon, its dome and the two short arms across the road, centered on the floor. */
function octagon(parts: Parts, m: THREE.Matrix4): THREE.BufferGeometry {
  const k = materials();
  const a = OCTAGON_APOTHEM;
  const side = GALLERIA.armWidth;
  const r = a / Math.cos(Math.PI / 8);
  for (let f = 0; f < 8; f++) {
    const turn = new THREE.Matrix4().makeRotationY((f * Math.PI) / 4).premultiply(m);
    if (f % 2 === 0) {
      // An arm comes in here: only the wall above the vault.
      parts.add(k.stone, box(side + 1, DRUM_TOP - VAULT_TOP, WALL, 0, VAULT_TOP, a + WALL / 2), turn);
    } else {
      parts.add(k.stone, box(side, DRUM_TOP + SKIRT, WALL, 0, -SKIRT, a + WALL / 2), turn);
      parts.add(k.shop, box(side - 2, 5, 0.3, 0, 0.8, a - 0.15), turn);
      parts.add(k.windows, box(side - 4, 3, 0.3, 0, 10, a - 0.15), turn);
      parts.add(k.windows, box(side - 4, 3, 0.3, 0, 16, a - 0.15), turn);
      parts.add(k.stone, box(side, 1, 2.4, 0, GALLERIA.vaultSpring - 1, a - 0.6), turn);
    }
    parts.add(k.stone, box(side + 1, 1.2, 3, 0, DRUM_TOP, a + 0.5), turn); // drum cornice
    parts.add(k.neon, box(side + 1.2, 0.25, 0.25, 0, DRUM_TOP + 1.25, a + 2.05), turn); // neon ring round the drum
  }
  // Floor 4 m under the road's height at the center, below the road where it slopes.
  parts.add(k.floor, new THREE.CylinderGeometry(r, r, 0.4, 8).rotateY(Math.PI / 8).translate(0, -4, 0), m);
  const dome = new THREE.SphereGeometry(r, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)
    .rotateY(Math.PI / 8)
    .scale(1, GALLERIA.domeRise / r, 1)
    .translate(0, DRUM_TOP, 0);
  const ribs = new THREE.EdgesGeometry(dome, 1).applyMatrix4(m);
  parts.add(k.glass, dome, m);
  parts.add(k.shop, new THREE.CylinderGeometry(3.2, 3.2, 4, 8).translate(0, GALLERIA.lanternBase + 2, 0), m);

  // The north-south arm, cut short on both sides and closed with a lit lunette.
  const step = 2;
  const half = GALLERIA.armWidth / 2;
  for (const dir of [1, -1]) {
    const arm = new THREE.Matrix4().makeRotationY((dir * Math.PI) / 2).premultiply(m);
    for (let i = 0; i < GALLERIA.stubLength / step; i++) {
      arcadeSlice(parts, new THREE.Matrix4().makeTranslation(0, 0, a + step * (i + 0.5)).premultiply(arm), step, i);
    }
    const end = a + GALLERIA.stubLength;
    parts.add(k.stone, box(GALLERIA.armWidth + 3, VAULT_TOP + 4 + SKIRT, WALL, 0, -SKIRT, end + WALL / 2), arm);
    const lunette = new THREE.Shape();
    lunette.moveTo(half - 1, 0);
    lunette.absellipse(0, 0, half - 1, GALLERIA.vaultRise - 1, 0, Math.PI, false);
    lunette.lineTo(half - 1, 0);
    // Turned to face back into the arm, where you see it from.
    parts.add(k.windows, new THREE.ShapeGeometry(lunette, 18).rotateY(Math.PI).translate(0, GALLERIA.vaultSpring, end - 0.1), arm);
  }
  return ribs;
}

/**
 * Local frame of a track sample: x across the road, y up, z along it. With
 * `follow`, z also climbs with the road while y stays vertical, so slices of
 * the arm meet without steps on a slope and their walls still stand upright.
 */
export function frameAt(track: Track, i: number, follow = false): THREE.Matrix4 {
  const t = new THREE.Vector3(track.tx[i], 0, track.tz[i]).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const across = new THREE.Vector3().crossVectors(up, t);
  if (follow) {
    const a = (i - 1 + track.n) % track.n;
    const b = (i + 1) % track.n;
    const run = Math.hypot(track.x[b] - track.x[a], track.z[b] - track.z[a]);
    t.y = (track.y[b] - track.y[a]) / run;
  }
  return new THREE.Matrix4().makeBasis(across, up, t).setPosition(track.x[i], track.y[i], track.z[i]);
}

/**
 * Where the Galleria goes: over the west end of the start straight, the last
 * stretch before the finish. You come out of it with the Duomo on your left.
 */
export function galleriaSite(track: Track): { arm: number[]; center: number } {
  let zMin = Infinity;
  for (let i = 0; i < track.n; i++) zMin = Math.min(zMin, track.z[i]);
  const straight: number[] = [];
  for (let i = 0; i < track.n; i++) if (track.z[i] < zMin + 0.5) straight.push(i);
  let west = Infinity;
  for (const i of straight) if (Math.abs(track.k[i]) < 1e-6) west = Math.min(west, track.x[i]);
  // 3 m in from where the straight begins, then 105 m east. The octagon sits
  // 38 m in, far enough west to clear the piazza in front of the Duomo.
  const x0 = west + 3;
  const x1 = x0 + GALLERIA.armLength;
  const cx = west + 38;
  const arm = straight.filter((i) => track.x[i] >= x0 && track.x[i] <= x1).sort((a, b) => track.x[a] - track.x[b]);
  let center = arm[0];
  for (const i of arm) if (Math.abs(track.x[i] - cx) < Math.abs(track.x[center] - cx)) center = i;
  return { arm, center };
}

export function placeGalleria(track: Track): THREE.Group {
  const k = materials();
  const { arm, center } = galleriaSite(track);
  const parts = new Parts();
  const octParts = new Parts();
  const cx = track.x[center];
  const cz = track.z[center];
  arm.forEach((i, n) => {
    const along = (track.x[i] - cx) * track.tx[center] + (track.z[i] - cz) * track.tz[center];
    if (Math.abs(along) < OCTAGON_APOTHEM) return; // the octagon covers this part
    const step = n + 1 < arm.length ? Math.hypot(track.x[arm[n + 1]] - track.x[i], track.z[arm[n + 1]] - track.z[i]) : 2;
    arcadeSlice(parts, frameAt(track, i, true), step, n);
  });
  const edges: THREE.BufferGeometry[] = [];
  for (const i of [arm[0], arm[arm.length - 1]]) {
    parts.add(k.stone, endFacade(), frameAt(track, i));
    // The arch and the front's outline in neon, so you see the entrance coming.
    const face = endFacade();
    edges.push(new THREE.EdgesGeometry(face, 20).applyMatrix4(frameAt(track, i).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.05))));
    face.dispose();
  }
  const ribs = octagon(octParts, frameAt(track, center));

  const root = new THREE.Group();
  root.name = 'galleria-vittorio-emanuele-ii';
  const oct = octParts.meshes('galleria-octagon');
  oct.add(new THREE.LineSegments(ribs, k.ironLine));
  root.add(parts.meshes('galleria-arm'), oct, new THREE.LineSegments(merge(edges), k.ironLine));
  return root;
}

// ---------------------------------------------------------------------------
// Skyline

/** Scale a geometry's UVs so one window tile covers about 24 m by 28 m (8 floors). */
export function windowsUv(geo: THREE.BufferGeometry, su: number, sv: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

function slab(w: number, h: number, d: number, segments = 1): THREE.BufferGeometry {
  return windowsUv(new THREE.BoxGeometry(w, h, d, 1, segments, 1).translate(0, h / 2, 0), Math.max(w, d) / 24, h / 28);
}

/** A plan outline pushed straight up to h. Extrude UVs are in meters already. */
function prism(outline: THREE.Vector2[], h: number): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: h, bevelEnabled: false, curveSegments: 12 });
  return windowsUv(geo.rotateX(-Math.PI / 2), 1 / 24, 1 / 28);
}

function bend(geo: THREE.BufferGeometry, h: number, f: (p: THREE.Vector3, t: number) => void): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    f(p, p.y / h);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function beaconAt(parts: Parts, x: number, y: number, z: number): void {
  parts.add(materials().beacon, box(1.6, 1.6, 1.6, x, y, z));
}

type Build = (parts: Parts) => void;

/** Each tower in its own frame, base at y = 0. Named so the tests can measure them. */
export const TOWERS: Record<string, { at: [number, number]; turn: number; build: Build }> = {
  // CityLife
  allianz: {
    at: [-430, 30],
    turn: 0.3,
    build: (p) => {
      p.add(materials().tower, slab(61, SKYLINE.allianz, 24, 1));
      beaconAt(p, 28, SKYLINE.allianz - 1.6, 0);
      beaconAt(p, -28, SKYLINE.allianz - 1.6, 0);
    },
  },
  generali: {
    at: [-365, -20],
    turn: 0,
    build: (p) => {
      // Zaha Hadid's tower turns and narrows as it rises.
      const h = SKYLINE.generali;
      p.add(
        materials().tower,
        bend(slab(36, h, 36, 30), h, (v, t) => {
          const a = t * 0.9;
          const s = 1 - 0.25 * t;
          const x = v.x * s;
          const z = v.z * s;
          v.x = x * Math.cos(a) - z * Math.sin(a);
          v.z = x * Math.sin(a) + z * Math.cos(a);
        }),
      );
      beaconAt(p, 0, h, 0);
    },
  },
  libeskind: {
    at: [-305, 20],
    turn: -0.2,
    build: (p) => {
      // Daniel Libeskind's tower bows forward into a curved crown.
      const h = SKYLINE.libeskind;
      p.add(
        materials().tower,
        bend(slab(44, h, 30, 30), h, (v, t) => {
          v.x += -18 * t * t;
          v.z *= 1 - 0.3 * t ** 1.5;
        }),
      );
      beaconAt(p, -18, h, 0);
    },
  },
  // Centrale
  pirelli: {
    at: [-120, 0],
    turn: 0.2,
    build: (p) => {
      // Gio Ponti's tower: a long thin lozenge in plan.
      const l = 35.2;
      const w = 9.25;
      const outline = [new THREE.Vector2(-l, 0), new THREE.Vector2(-l + 8, -w), new THREE.Vector2(l - 8, -w), new THREE.Vector2(l, 0), new THREE.Vector2(l - 8, w), new THREE.Vector2(-l + 8, w)];
      p.add(materials().tower, prism(outline, SKYLINE.pirelli));
      beaconAt(p, 0, SKYLINE.pirelli, 0);
    },
  },
  palazzoLombardia: {
    at: [20, -40],
    turn: -0.4,
    build: (p) => {
      const h = SKYLINE.palazzoLombardia;
      p.add(materials().tower, bend(slab(52, h, 26, 20), h, (v) => (v.z += 6 * Math.sin(v.x / 16))));
      beaconAt(p, 0, h, 0);
    },
  },
  // Porta Nuova
  unicredit: {
    at: [190, 0],
    turn: 0.5,
    build: (p) => {
      const k = materials();
      // Tower A curves round Piazza Gae Aulenti; the LED spire rises from its tip.
      const roof = SKYLINE.unicredit - SKYLINE.unicreditSpire;
      const outer = 52;
      const inner = 30;
      const span = 0.6;
      const outline: THREE.Vector2[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = -span + (2 * span * i) / 12;
        outline.push(new THREE.Vector2(Math.cos(a) * outer - outer, Math.sin(a) * outer));
      }
      for (let i = 12; i >= 0; i--) {
        const a = -span + (2 * span * i) / 12;
        outline.push(new THREE.Vector2(Math.cos(a) * inner - outer + 6, Math.sin(a) * inner));
      }
      p.add(k.tower, prism(outline, roof));
      const tipX = Math.cos(span) * outer - outer;
      const tipZ = Math.sin(span) * outer; // prism() turns plan y into -z
      p.add(k.led, new THREE.CylinderGeometry(0.4, 2.4, SKYLINE.unicreditSpire, 6).translate(tipX, roof + SKYLINE.unicreditSpire / 2, tipZ));
      // Towers B and C, lower, round the same piazza.
      p.add(k.tower, slab(30, 100, 22).translate(-60, 0, -48));
      p.add(k.tower, slab(26, 50, 20).translate(-70, 0, 40));
      beaconAt(p, 0, roof, 0);
    },
  },
  boscoVerticaleD: {
    at: [330, 10],
    turn: 0.1,
    build: (p) => forest(p, 30, SKYLINE.boscoVerticaleD),
  },
  boscoVerticaleE: {
    at: [372, 42],
    turn: 0.1,
    build: (p) => forest(p, 25, SKYLINE.boscoVerticaleE),
  },
};

/** One Bosco Verticale tower: a slab with trees spilling over every balcony. */
function forest(p: Parts, w: number, h: number): void {
  const k = materials();
  p.add(k.tower, slab(w, h, w));
  for (let y = 7; y < h - 2; y += 3.5) {
    const shift = (y / 3.5) % 2 === 0 ? 1.5 : -1.5;
    p.add(k.green, box(w + 4, 1.4, w + 4, shift, y, -shift));
  }
  beaconAt(p, 0, h, 0);
}

/** Every tower, each its own group, laid out across the skyline. */
export function buildSkylineModel(): THREE.Group {
  const root = new THREE.Group();
  for (const [name, t] of Object.entries(TOWERS)) {
    const parts = new Parts();
    t.build(parts);
    const g = parts.meshes(name);
    g.position.set(t.at[0], 0, t.at[1]);
    g.rotation.y = t.turn;
    root.add(g);
  }
  return root;
}

/**
 * The skyline stands about 400 m past the top of the circuit, rising out of
 * the clouds, so you see it on the climbs and from the menu. Porta Nuova is
 * to the east and CityLife to the west, as from the Duomo.
 */
export function placeSkyline(track: Track): THREE.Group {
  let zMax = -Infinity;
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let i = 0; i < track.n; i++) {
    zMax = Math.max(zMax, track.z[i]);
    xMin = Math.min(xMin, track.x[i]);
    xMax = Math.max(xMax, track.x[i]);
  }
  const root = buildSkylineModel();
  root.name = 'milan-skyline';
  // Their feet are lost in the clouds, which lie at y = -70.
  root.position.set((xMin + xMax) / 2, -80, zMax + 400 + TRACK_HALF_WIDTH);
  return root;
}
