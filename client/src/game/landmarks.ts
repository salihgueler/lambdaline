/**
 * Landmarks: real buildings beside a circuit so you know where you are. Like
 * the rest of the world they are built in code at load time, in meters, at
 * real-world size. They are scenery only: the car can never reach them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { glowTexture } from './textures.ts';
import { galleriaSite, placeGalleria, placeSkyline } from './milan.ts';
import { buildMalmo } from './malmo.ts';
import { buildZurich } from './zurich.ts';
import { buildVegas } from './vegas.ts';
import { buildTokyo } from './tokyo.ts';
import { buildBirmingham } from './birmingham.ts';

/** The landmarks for a circuit, placed in world space, or null if it has none. */
export function buildLandmark(circuitId: string, track: Track): THREE.Object3D | null {
  if (circuitId === 'malmo') return buildMalmo(track);
  if (circuitId === 'zurich') return buildZurich(track);
  if (circuitId === 'vegas') return buildVegas(track);
  if (circuitId === 'tokyo') return buildTokyo(track);
  if (circuitId === 'birmingham') return buildBirmingham(track);
  if (circuitId !== 'duomo') return null;
  const milan = new THREE.Group();
  milan.name = 'milan';
  milan.add(placeDuomo(track), placeGalleria(track), placeSkyline(track));
  return milan;
}

// Duomo di Milano. Sources: structurae.net (length, facade, nave) and
// Lombardia Beni Culturali (width of the five naves, height of the Madonnina).
export const DUOMO = {
  length: 158.6,
  facadeWidth: 61.5,
  facadeHeight: 56,
  /** All five naves side by side. */
  navesWidth: 57.7,
  naveWidth: 16.75,
  naveHeight: 46.8,
  transeptWidth: 92,
  /** Ground to the top of the Madonnina. */
  height: 108.5,
} as const;

const OUTER_AISLE_H = 24;
const INNER_AISLE_W = 37;
const INNER_AISLE_H = 34;
const FACADE_DEPTH = 3;
const FACADE_SIDE_H = 34;
const NAVE_END = -92; // where the transept starts
const TRANSEPT_END = -126;
const CHOIR_END = -142;
const CROSSING_Z = (NAVE_END + TRANSEPT_END) / 2;

interface DuomoMaterials {
  marble: THREE.MeshStandardMaterial;
  neon: THREE.LineBasicMaterial;
  bronze: THREE.MeshStandardMaterial;
  glass: THREE.MeshBasicMaterial;
  gold: THREE.MeshStandardMaterial;
  deck: THREE.MeshStandardMaterial;
  pylon: THREE.MeshStandardMaterial;
  stripe: THREE.MeshBasicMaterial;
  halo: THREE.SpriteMaterial | null;
}

// Materials are shared between builds. World.dispose frees geometry only, so
// building fresh geometry each time and reusing materials leaks nothing.
let mats: DuomoMaterials | null = null;
function materials(): DuomoMaterials {
  mats ??= {
    // Candoglia marble at night: darker than by day, outlined in the same neon
    // as the road so it belongs to this world. The surfaces stay under the
    // bloom threshold (0.78); the neon, the windows and the gold glow.
    marble: new THREE.MeshStandardMaterial({ color: 0x8a8090, roughness: 0.8, metalness: 0, emissive: 0x1f1826, emissiveIntensity: 0.6 }),
    neon: new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.05), toneMapped: false, transparent: true, opacity: 0.9 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.45, metalness: 0.8 }),
    glass: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb35c).multiplyScalar(1.5), toneMapped: false }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.3, metalness: 0.9, emissive: 0xffa31a, emissiveIntensity: 1.6 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    pylon: new THREE.MeshStandardMaterial({ color: 0x10131c, metalness: 0.7, roughness: 0.4 }),
    stripe: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.2), toneMapped: false }),
    halo: null,
  };
  return mats;
}

/** Height of the facade's top edge at x: flat-topped sides rising to the central gable. */
function facadeTop(x: number): number {
  const half = DUOMO.facadeWidth / 2;
  return FACADE_SIDE_H + (DUOMO.facadeHeight - FACADE_SIDE_H) * (1 - Math.min(1, Math.abs(x) / half));
}

/** A box resting on y0, centered on x and z. */
function box(w: number, h: number, d: number, x: number, y0: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);
}

/** A gothic pointed window (equilateral arch), w wide and h tall, standing on y = 0. */
function archShape(w: number, h: number): THREE.Shape {
  const spring = h - (w * Math.sqrt(3)) / 2;
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, spring);
  s.absarc(-w / 2, spring, w, 0, Math.PI / 3, false);
  s.absarc(w / 2, spring, w, (2 * Math.PI) / 3, Math.PI, false);
  s.lineTo(-w / 2, 0);
  return s;
}

/** A low roof ridge, w wide at the base and rising by rise, running from z0 back to z1. */
function ridge(w: number, rise: number, y: number, z0: number, z1: number): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]);
  return new THREE.ExtrudeGeometry(s, { depth: z0 - z1, bevelEnabled: false }).translate(0, y, z1);
}

/** Half a polygonal apse closing the choir, squashed so the church ends at its real length. */
function apse(r: number, h: number, depth: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, h, 8, 1, false, Math.PI / 2, Math.PI)
    .scale(1, 1, depth / r)
    .translate(0, h / 2, CHOIR_END);
}

/** Merge geometries that may mix indexed and non-indexed buffers. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(flat);
  for (const g of flat) g.dispose();
  if (!merged) throw new Error('Duomo geometry would not merge');
  return merged;
}

/** One pinnacle (guglia) 12.4 m tall at scale 1: square shaft, spire, statue on top. */
function pinnacleGeometry(): THREE.BufferGeometry {
  return merge([
    box(1, 6, 1, 0, 0, 0),
    new THREE.ConeGeometry(0.75, 5, 4).rotateY(Math.PI / 4).translate(0, 8.5, 0),
    new THREE.CylinderGeometry(0.22, 0.28, 1.4, 6).translate(0, 11.7, 0),
  ]);
}

interface Spot {
  x: number;
  y: number;
  z: number;
  s: number;
}

/** Where the forest of pinnacles stands: along every roof edge, the transept and the apse. */
function pinnacleSpots(): Spot[] {
  const spots: Spot[] = [];
  const rows: Array<[number, number, number]> = [
    [DUOMO.navesWidth / 2, OUTER_AISLE_H, 1],
    [INNER_AISLE_W / 2, INNER_AISLE_H, 1.15],
    [DUOMO.naveWidth / 2, DUOMO.naveHeight, 1.3],
  ];
  const along = [-8, -18, -28, -38, -48, -58, -68, -78, -88, -130, -139];
  for (const z of along) {
    for (const [x, y, s] of rows) {
      spots.push({ x, y, z, s }, { x: -x, y, z, s });
    }
  }
  // Transept arms: their front and back edges, and their end walls.
  const armHalf = DUOMO.transeptWidth / 2;
  const innerFront = CROSSING_Z + (NAVE_END - TRANSEPT_END - 12) / 2;
  const innerBack = CROSSING_Z - (NAVE_END - TRANSEPT_END - 12) / 2;
  for (const x of [33, 39, 45]) {
    for (const sx of [x, -x]) spots.push({ x: sx, y: OUTER_AISLE_H, z: NAVE_END - 1, s: 1 }, { x: sx, y: OUTER_AISLE_H, z: TRANSEPT_END + 1, s: 1 });
  }
  for (const x of [30, 38]) {
    for (const sx of [x, -x]) spots.push({ x: sx, y: INNER_AISLE_H, z: innerFront, s: 1.1 }, { x: sx, y: INNER_AISLE_H, z: innerBack, s: 1.1 });
  }
  for (const z of [-96, -104.5, -113, -121.5]) spots.push({ x: armHalf - 1, y: OUTER_AISLE_H, z, s: 1 }, { x: -armHalf + 1, y: OUTER_AISLE_H, z, s: 1 });
  // Around the apse, each ring on the edge of its own roof.
  const depth = DUOMO.length + CHOIR_END;
  for (const [r, y, s, count, squash] of [
    [DUOMO.navesWidth / 2, OUTER_AISLE_H, 1, 5, 1],
    [INNER_AISLE_W / 2, INNER_AISLE_H, 1.15, 3, 0.7],
  ] as const) {
    for (let k = 0; k < count; k++) {
      const a = Math.PI / 2 + (Math.PI * (k + 1)) / (count + 1);
      spots.push({ x: Math.sin(a) * r * 0.96, y, z: CHOIR_END + Math.cos(a) * depth * squash * 0.96, s });
    }
  }
  // Statues along the gable of the facade.
  for (const x of [12.25, 23.55, -12.25, -23.55]) spots.push({ x, y: facadeTop(x), z: FACADE_DEPTH / 2, s: 0.7 });
  return spots;
}

/**
 * The cathedral itself at 1:1. Local frame: ground at y = 0, the nave starting
 * at z = 0 behind a 3 m facade wall that looks towards +z, and the apse at z = -158.6.
 */
export function buildDuomoModel(): THREE.Group {
  const m = materials();
  const group = new THREE.Group();
  group.name = 'duomo';
  const marble: THREE.BufferGeometry[] = [];
  const bronze: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];

  // Body: five naves stepping up to the central one, the same again in the choir.
  for (const [z0, z1] of [
    [0, NAVE_END],
    [TRANSEPT_END, CHOIR_END],
  ]) {
    const d = z0 - z1;
    const z = (z0 + z1) / 2;
    marble.push(box(DUOMO.navesWidth, OUTER_AISLE_H, d, 0, 0, z));
    marble.push(box(INNER_AISLE_W, INNER_AISLE_H, d, 0, 0, z));
    marble.push(box(DUOMO.naveWidth, DUOMO.naveHeight, d, 0, 0, z));
    marble.push(ridge(DUOMO.naveWidth, 3, DUOMO.naveHeight, z0, z1));
  }
  // Transept: the arms reach out to 92 m, with the main vault crossing at nave height.
  const tDepth = NAVE_END - TRANSEPT_END;
  marble.push(box(DUOMO.transeptWidth, OUTER_AISLE_H, tDepth, 0, 0, CROSSING_Z));
  marble.push(box(DUOMO.transeptWidth - 12, INNER_AISLE_H, tDepth - 12, 0, 0, CROSSING_Z));
  marble.push(box(DUOMO.transeptWidth - 24, DUOMO.naveHeight, DUOMO.naveWidth, 0, 0, CROSSING_Z));
  // Apse, closing the church at its full length.
  const apseDepth = DUOMO.length + CHOIR_END;
  marble.push(apse(DUOMO.navesWidth / 2, OUTER_AISLE_H, apseDepth));
  marble.push(apse(INNER_AISLE_W / 2, INNER_AISLE_H, apseDepth * 0.7));
  marble.push(apse(DUOMO.naveWidth / 2, DUOMO.naveHeight, apseDepth * 0.45));

  // Tiburio over the crossing, the four small spires around it and the main spire.
  marble.push(new THREE.CylinderGeometry(9.5, 9.5, 19, 8).translate(0, DUOMO.naveHeight + 9.5, CROSSING_Z));
  marble.push(new THREE.CylinderGeometry(6, 6.5, 8, 8).translate(0, 70, CROSSING_Z));
  marble.push(new THREE.ConeGeometry(6, 4, 8).translate(0, 76, CROSSING_Z));
  for (const [dx, dz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    marble.push(new THREE.CylinderGeometry(0.9, 1.4, 20, 6).translate(dx * 11, DUOMO.naveHeight + 10, CROSSING_Z + dz * 11));
    marble.push(new THREE.ConeGeometry(1.3, 7, 6).translate(dx * 11, DUOMO.naveHeight + 23.5, CROSSING_Z + dz * 11));
  }
  const spireTop = DUOMO.height - 4.2;
  marble.push(new THREE.CylinderGeometry(0.6, 2.4, spireTop - 78, 8).translate(0, 78 + (spireTop - 78) / 2, CROSSING_Z));

  // Facade: the wall with its gable, six buttresses, five portals, the windows.
  const half = DUOMO.facadeWidth / 2;
  const front = new THREE.Shape([
    new THREE.Vector2(-half, 0),
    new THREE.Vector2(half, 0),
    new THREE.Vector2(half, FACADE_SIDE_H),
    new THREE.Vector2(0, DUOMO.facadeHeight),
    new THREE.Vector2(-half, FACADE_SIDE_H),
  ]);
  marble.push(new THREE.ExtrudeGeometry(front, { depth: FACADE_DEPTH, bevelEnabled: false }));
  const buttresses = [-29.6, -17.5, -7, 7, 17.5, 29.6];
  for (const x of buttresses) marble.push(box(2.6, facadeTop(x) + 2, 2.4, x, 0, FACADE_DEPTH + 1.2));
  const bays: Array<[number, number, number]> = [
    [-23.55, 4.6, 10.5],
    [-12.25, 4.6, 10.5],
    [0, 6.5, 14],
    [12.25, 4.6, 10.5],
    [23.55, 4.6, 10.5],
  ];
  const zFront = FACADE_DEPTH;
  for (const [x, w, h] of bays) {
    marble.push(box(w + 2.4, h + 4, 1.2, x, 0, zFront + 0.6));
    const ped = new THREE.Shape([new THREE.Vector2(-(w + 3.2) / 2, 0), new THREE.Vector2((w + 3.2) / 2, 0), new THREE.Vector2(0, 2.6)]);
    marble.push(new THREE.ExtrudeGeometry(ped, { depth: 1.2, bevelEnabled: false }).translate(x, h + 4, zFront));
    bronze.push(box(w, h, 0.3, x, 0, zFront + 1.35));
    // A baroque window over each side portal, a gothic window above it.
    if (x !== 0) {
      glass.push(box(3, 6, 0.1, x, h + 8, zFront + 0.06));
      glass.push(new THREE.ShapeGeometry(archShape(4, 9)).translate(x, h + 16, zFront + 0.06));
    }
  }
  glass.push(new THREE.ShapeGeometry(archShape(7, 14)).translate(0, 22, zFront + 0.06));

  const body = merge(marble);
  group.add(new THREE.Mesh(body, m.marble));
  group.add(new THREE.Mesh(merge(bronze), m.bronze));
  group.add(new THREE.Mesh(merge(glass), m.glass));

  // The guglie, one instanced mesh. The six facade buttresses get the biggest ones.
  const spots = pinnacleSpots();
  for (const x of buttresses) spots.push({ x, y: facadeTop(x) + 2, z: FACADE_DEPTH + 1.2, s: 1.5 });
  const pinGeo = pinnacleGeometry();
  const pinnacles = new THREE.InstancedMesh(pinGeo, m.marble, spots.length);
  const mat = new THREE.Matrix4();
  spots.forEach((p, i) => pinnacles.setMatrixAt(i, mat.makeScale(p.s, p.s, p.s).setPosition(p.x, p.y, p.z)));
  pinnacles.computeBoundingSphere();
  pinnacles.computeBoundingBox();
  group.add(pinnacles);

  // Neon outlines: the roof lines, gable, buttresses and every guglia.
  const pinEdges = new THREE.EdgesGeometry(pinGeo, 30);
  const outlines: THREE.BufferGeometry[] = [new THREE.EdgesGeometry(body, 30)];
  for (const p of spots) outlines.push(pinEdges.clone().applyMatrix4(mat.makeScale(p.s, p.s, p.s).setPosition(p.x, p.y, p.z)));
  pinEdges.dispose();
  const neon = new THREE.LineSegments(merge(outlines), m.neon);
  neon.name = 'duomo-neon';
  group.add(neon);

  // The Madonnina: gilded, 4.2 m, on top of the main spire.
  const madonnina = new THREE.Mesh(
    merge([
      new THREE.ConeGeometry(0.9, 3.2, 10).translate(0, 1.6, 0),
      new THREE.SphereGeometry(0.42, 10, 8).translate(0, 3.55, 0),
      new THREE.CylinderGeometry(0.06, 0.06, 0.5, 4).rotateZ(-0.6).translate(0.55, 3.9, 0),
    ]),
    m.gold,
  );
  madonnina.position.set(0, spireTop, CROSSING_Z);
  madonnina.name = 'madonnina';
  group.add(madonnina);
  return group;
}

/**
 * The Duomo on its own floating piazza, across from the start straight with
 * the facade looking at the circuit. Seen from the spire hairpins it stands
 * straight ahead, in front of the planet.
 */
/** The piazza in front of, beside and behind the cathedral, in its local frame. */
export const DUOMO_PIAZZA = { front: 20, back: -DUOMO.length - 30, width: 130 } as const;
/** Where the facade stands relative to the Galleria's east arch: ahead and to the left. */
const DUOMO_AHEAD = 214;
const DUOMO_LEFT = 106 - TRACK_HALF_WIDTH;
/** Turned 45 degrees toward the Galleria, so the facade faces you as you come out. */
const DUOMO_YAW = -Math.PI / 4;

/**
 * Where the Duomo stands: well down the start straight on the left, turned
 * toward the Galleria. Coming out of the arcade you see the facade about 25
 * degrees off your heading and almost head on, with the spire behind it.
 * Placed beside it, the facade was 42 degrees off and gone in a moment.
 */
export function duomoSite(track: Track): { position: THREE.Vector3; yaw: number; spire: THREE.Vector3 } {
  const { arm } = galleriaSite(track);
  const exit = arm[arm.length - 1];
  let low = Infinity;
  for (let i = 0; i < track.n; i++) if (track.z[i] < track.z[exit] + 3) low = Math.min(low, track.y[i]);
  const position = new THREE.Vector3(track.x[exit] + DUOMO_AHEAD, low - 3, track.z[exit] - TRACK_HALF_WIDTH - DUOMO_LEFT);
  // The crossing tower carries the Madonnina; rotate its local offset like the model.
  const spire = new THREE.Vector3(0, DUOMO.height, CROSSING_Z).applyAxisAngle(new THREE.Vector3(0, 1, 0), DUOMO_YAW).add(position);
  return { position, yaw: DUOMO_YAW, spire };
}

function placeDuomo(track: Track): THREE.Group {
  const m = materials();
  const site = duomoSite(track);

  const root = new THREE.Group();
  root.name = 'piazza-del-duomo';
  const plazaFront = DUOMO_PIAZZA.front; // piazza in front of the facade, in local z
  const plazaBack = DUOMO_PIAZZA.back;
  const plazaW = DUOMO_PIAZZA.width;
  const plazaD = plazaFront - plazaBack;
  const plazaZ = (plazaFront + plazaBack) / 2;
  root.position.copy(site.position);
  root.rotation.y = site.yaw;

  root.add(new THREE.Mesh(box(plazaW, 2, plazaD, 0, -2, plazaZ), m.deck));
  // Lit edge under the piazza, the same signal stripe the road has.
  const stripe: THREE.BufferGeometry[] = [];
  for (const sz of [1, -1]) stripe.push(box(plazaW + 0.4, 0.25, 0.4, 0, -1.2, plazaZ + (sz * plazaD) / 2));
  for (const sx of [1, -1]) stripe.push(box(0.4, 0.25, plazaD + 0.4, (sx * plazaW) / 2, -1.2, plazaZ));
  root.add(new THREE.Mesh(merge(stripe), m.stripe));
  // Pylons down into the clouds, like the ones under the road.
  const pylonGeo = new THREE.CylinderGeometry(1.6, 2.4, 1, 10, 1, true).translate(0, -0.5, 0);
  const cols = [-50, -17, 17, 50];
  const rows: number[] = [];
  for (let z = plazaFront - 20; z > plazaBack; z -= 50) rows.push(z);
  const pylons = new THREE.InstancedMesh(pylonGeo, m.pylon, cols.length * rows.length);
  const mat = new THREE.Matrix4();
  let k = 0;
  const depthToClouds = root.position.y + 130;
  for (const x of cols) for (const z of rows) pylons.setMatrixAt(k++, mat.makeScale(1, depthToClouds, 1).setPosition(x, -2, z));
  pylons.computeBoundingSphere();
  root.add(pylons);

  const duomo = buildDuomoModel();
  root.add(duomo);

  // Warm floodlight from the piazza onto the facade, as on a night in Milan.
  const flood = new THREE.SpotLight(0xffe2bf, 0.45, 220, Math.PI / 4.5, 0.6, 0);
  flood.position.set(0, 4, plazaFront - 2);
  flood.target.position.set(0, DUOMO.facadeHeight * 0.6, -10);
  root.add(flood, flood.target);

  // A soft gold glow round the Madonnina, so you can find her from across the circuit.
  m.halo ??= new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc04a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo = new THREE.Sprite(m.halo);
  halo.scale.setScalar(22);
  halo.position.set(0, DUOMO.height - 2, CROSSING_Z);
  root.add(halo);
  return root;
}
