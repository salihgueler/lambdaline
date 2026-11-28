/**
 * Birmingham for the Superprix circuit. Along the road: the Superprix pits
 * and grandstand on Bristol Street, a canal with moored narrowboats beside
 * it, the Holloway Circus pagoda by the start, the Hippodrome inside the
 * ring, a tyre wall round the Haden Circus hairpin, lamps down the Middleway's
 * central reservation and brick terraces close on both sides of narrow
 * Sherlock Street. To the north, at their real directions from the circuit,
 * the city centre: Selfridges at the Bullring, St Martin's church, the
 * Rotunda, Grand Central over New Street station, 103 Colmore Row, the BT
 * Tower and the Library of Birmingham. Spaghetti Junction stands far off to
 * the north-east. Scenery only, like Tokyo: none of it touches the physics,
 * and nothing here stands on the road.
 *
 * The map is the street plan squeezed to 0.55 (see BIRMINGHAM_DRAWING in
 * shared/circuits.ts), while buildings keep their real heights, so the city
 * is pulled in toward the circuit and a few landmarks are pushed off the
 * road. Each one starts at its real position and is moved just far enough.
 */
import * as THREE from 'three';
import { birminghamPoint } from '../../../shared/circuits.ts';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { Parts, box, frameAt, windowTexture, windowsUv } from './milan.ts';
import { CLEARANCE, besideRoad, bounds, clearOfRoad, extents, inwardSign, nearest, placeOn, type Site } from './tokyo.ts';

/** Where pylons and the feet of buildings end, down in the clouds (which lie at y = -70). */
const FOOT = -95;
/** Pads sit this far below the nearest road, so you look down onto them. Ours. */
const PAD_BELOW = 3;

/** Latitude and longitude of the drawing's (0, 0), the corner of Bristol Street and Bromsgrove Street. Ours, read off the street plan. */
const ORIGIN = { lat: 52.4738, lon: -1.9008 } as const;

/** A real position (latitude, longitude) on the world map of the circuit. One drawing unit is about a meter. */
export function fromLatLon(lat: number, lon: number): { x: number; z: number } {
  return birminghamPoint((lon - ORIGIN.lon) * 67900, -(lat - ORIGIN.lat) * 111200);
}

// The landmarks. Heights marked with a source are real; every other size is ours.
// BT Tower. Source: Wikipedia (152 m, a square concrete shaft with the aerial galleries near the top).
export const BT_TOWER = { lat: 52.4838, lon: -1.9038, height: 152, shaft: 12, mastFrom: 122 } as const;
// The Rotunda. Source: Wikipedia (81 m, a round office tower from 1965, now flats).
export const ROTUNDA = { lat: 52.4785, lon: -1.8946, height: 81, radius: 14 } as const;
// 103 Colmore Row. Source: Wikipedia (108 m, completed 2021).
export const COLMORE = { lat: 52.4815, lon: -1.8995, height: 108 } as const;
// Selfridges at the Bullring: a curved blue building covered in aluminium discs (Future Systems, 2003). Sizes ours.
export const SELFRIDGES = { lat: 52.4775, lon: -1.8935, length: 110, height: 30, depth: 66 } as const;
// St Martin in the Bull Ring: sandstone church with a tower and spire. Sizes ours.
export const ST_MARTINS = { lat: 52.4767, lon: -1.8929, spireTop: 60 } as const;
// Grand Central over New Street station, with its mirrored steel skin. Sizes ours.
export const GRAND_CENTRAL = { lat: 52.4776, lon: -1.8986 } as const;
// The Library of Birmingham (Mecanoo, 2013): stacked boxes in gold and silver rings, a rotunda on top. Sizes ours.
export const LIBRARY = { lat: 52.4796, lon: -1.9083, height: 60 } as const;
// The pagoda on Holloway Circus, at the top of Bristol Street. Sizes and tier count ours.
export const PAGODA = { lat: 52.4752, lon: -1.902, tiers: 7, height: 14 } as const;
// Spaghetti Junction, the Gravelly Hill Interchange on the M6 (opened 1972).
// Real direction from the circuit; our own distance and size (the real one is about 5 km away).
export const SPAGHETTI = { lat: 52.5138, lon: -1.8605, distance: 1500 } as const;
// Narrowboats: 7 ft (about 2.1 m) wide to fit the narrow canals. Lengths ours.
export const NARROWBOAT = { width: 2.1, length: 18 } as const;

/** The canal beside Bristol Street, outside the ring: water, then the towpath, from the road's center line. Ours. */
export const CANAL = { from: TRACK_HALF_WIDTH + 6, to: TRACK_HALF_WIDTH + 14, path: TRACK_HALF_WIDTH + 19 } as const;
/** The terraces on Sherlock Street start this far from the center line, on both sides. */
export const TERRACE = { from: TRACK_HALF_WIDTH + 5, depth: 10 } as const;

interface BrumMaterials {
  deck: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  stripe: THREE.MeshBasicMaterial;
  concrete: THREE.MeshStandardMaterial;
  farConcrete: THREE.MeshStandardMaterial;
  terrace: THREE.MeshStandardMaterial;
  office: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  selfridges: THREE.MeshStandardMaterial;
  sandstone: THREE.MeshStandardMaterial;
  slate: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  silver: THREE.MeshStandardMaterial;
  granite: THREE.MeshStandardMaterial;
  roofRed: THREE.MeshStandardMaterial;
  lawn: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  towpath: THREE.MeshStandardMaterial;
  boatGreen: THREE.MeshStandardMaterial;
  boatRed: THREE.MeshStandardMaterial;
  cream: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  tyre: THREE.MeshStandardMaterial;
  boardRed: THREE.MeshStandardMaterial;
  boardWhite: THREE.MeshStandardMaterial;
  seats: THREE.MeshStandardMaterial;
  sodium: THREE.MeshBasicMaterial;
  shop: THREE.MeshBasicMaterial;
  cabin: THREE.MeshBasicMaterial;
  crown: THREE.MeshBasicMaterial;
  screen: THREE.MeshBasicMaterial;
  banner: THREE.MeshBasicMaterial;
  hippodrome: THREE.MeshBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
  neonPink: THREE.LineBasicMaterial;
  trailRed: THREE.LineBasicMaterial;
  trailWhite: THREE.LineBasicMaterial;
}

// Shared between builds, like Tokyo's. World.dispose frees geometry only.
let mats: BrumMaterials | null = null;
function materials(): BrumMaterials {
  const glow = (c: number, k: number): THREE.Color => new THREE.Color(c).multiplyScalar(k);
  const line = (c: number, fog = true): THREE.LineBasicMaterial => new THREE.LineBasicMaterial({ color: glow(c, 1.1), toneMapped: false, transparent: true, opacity: 0.9, fog });
  const lit = (color: number, roughness: number, k: number, fog = true): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.3, emissive: 0xffffff, emissiveMap: windowTexture(), emissiveIntensity: k, fog });
  mats ??= {
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.5, metalness: 0.7 }),
    stripe: new THREE.MeshBasicMaterial({ color: glow(COLORS.signal, 2.2), toneMapped: false }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.9, emissive: 0x2c2c2a, emissiveIntensity: 0.9 }),
    farConcrete: new THREE.MeshStandardMaterial({ color: 0x5c6070, roughness: 0.9, emissive: 0x262834, emissiveIntensity: 0.9, fog: false }),
    // Red Birmingham brick with lit windows.
    terrace: lit(0x8c3a28, 0.85, 0.4),
    office: lit(0x4c5262, 0.7, 0.5),
    glass: lit(0x5f7a8c, 0.3, 0.5, false),
    // Grand Central's stainless steel mirrors the sky.
    mirror: new THREE.MeshStandardMaterial({ color: 0xb8c4d4, roughness: 0.15, metalness: 0.95, emissive: 0x2a3446, emissiveIntensity: 0.9, fog: false }),
    // Selfridges: deep blue with the discs lit silver by its floodlights.
    selfridges: new THREE.MeshStandardMaterial({
      color: 0x1a3f8c,
      roughness: 0.4,
      metalness: 0.6,
      emissive: 0xffffff,
      emissiveMap: discTexture(),
      emissiveIntensity: 0.7,
      fog: false,
    }),
    sandstone: new THREE.MeshStandardMaterial({ color: 0xb0745a, roughness: 0.85, emissive: 0x5a3020, emissiveIntensity: 0.9, fog: false }),
    slate: new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.7, metalness: 0.3, emissive: 0x10141a, emissiveIntensity: 0.8 }),
    // The library's rings, gold below and silver above, lit from within.
    gold: new THREE.MeshStandardMaterial({ color: 0xc8a040, roughness: 0.4, metalness: 0.8, emissive: 0xffd27a, emissiveMap: filigreeTexture(), emissiveIntensity: 0.9, fog: false }),
    silver: new THREE.MeshStandardMaterial({ color: 0xb4bcc8, roughness: 0.35, metalness: 0.8, emissive: 0xdfe8ff, emissiveMap: filigreeTexture(), emissiveIntensity: 0.7, fog: false }),
    granite: new THREE.MeshStandardMaterial({ color: 0xa8a49a, roughness: 0.7, emissive: 0x5a5448, emissiveIntensity: 0.9 }),
    roofRed: new THREE.MeshStandardMaterial({ color: 0x9a2a22, roughness: 0.6, emissive: 0x4a1010, emissiveIntensity: 0.9 }),
    lawn: new THREE.MeshStandardMaterial({ color: 0x1d3a22, roughness: 0.95, emissive: 0x0a1a0c, emissiveIntensity: 0.8 }),
    water: new THREE.MeshStandardMaterial({ color: 0x0f2a3a, roughness: 0.15, metalness: 0.6, emissive: 0x08202e, emissiveIntensity: 0.9 }),
    towpath: new THREE.MeshStandardMaterial({ color: 0x6a5a4a, roughness: 1, emissive: 0x241c14, emissiveIntensity: 0.8 }),
    boatGreen: new THREE.MeshStandardMaterial({ color: 0x1f5a3a, roughness: 0.5, emissive: 0x0c2a18, emissiveIntensity: 0.9 }),
    boatRed: new THREE.MeshStandardMaterial({ color: 0x8c1f22, roughness: 0.5, emissive: 0x3a0a0c, emissiveIntensity: 0.9 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.6, emissive: 0x4a4434, emissiveIntensity: 0.8 }),
    black: new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.6 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.95 }),
    boardRed: new THREE.MeshStandardMaterial({ color: 0xd8262a, roughness: 0.6, emissive: 0x8a1012, emissiveIntensity: 0.8 }),
    boardWhite: new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.6, emissive: 0x6a6a6a, emissiveIntensity: 0.8 }),
    seats: new THREE.MeshStandardMaterial({ color: 0x2a4a8c, roughness: 0.7, emissive: 0x10224a, emissiveIntensity: 0.9 }),
    // Old sodium street lights: the orange glow of a British city at night.
    sodium: new THREE.MeshBasicMaterial({ color: glow(0xffa040, 1.8), toneMapped: false }),
    shop: new THREE.MeshBasicMaterial({ color: glow(0xffe0a8, 1.5), toneMapped: false }),
    cabin: new THREE.MeshBasicMaterial({ color: glow(0xffc878, 1.4), toneMapped: false }),
    crown: new THREE.MeshBasicMaterial({ color: glow(0x7df9ff, 1.4), toneMapped: false, fog: false }),
    screen: new THREE.MeshBasicMaterial({ color: glow(0x9ad8ff, 1.3), toneMapped: false, fog: false, side: THREE.DoubleSide }),
    banner: new THREE.MeshBasicMaterial({ map: textTexture('SUPERPRIX', 0xff6a2b), toneMapped: false, side: THREE.DoubleSide }),
    hippodrome: new THREE.MeshBasicMaterial({ map: textTexture('HIPPODROME', 0xff3d9a), toneMapped: false, side: THREE.DoubleSide }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }),
    neonPink: line(0xff3d9a),
    trailRed: line(0xff3a2a, false),
    trailWhite: line(0xfff1d6, false),
  };
  return mats;
}

// ---------------------------------------------------------------------------
// Textures, built from bytes so they also load in Node

function dataTexture(data: Uint8Array, w: number, h: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Selfridges' skin: rows of round discs, every other row shifted half a disc. */
function discTexture(): THREE.DataTexture {
  const size = 64;
  const cell = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / cell);
      const sx = (x + (row % 2) * (cell / 2)) % cell;
      const d = Math.hypot(sx - cell / 2, (y % cell) - cell / 2);
      const v = d < 5.5 ? 200 - d * 14 : 14;
      const i = (y * size + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = Math.min(255, v + 20);
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, size);
}

/** The library's filigree: rings that overlap their neighbours. */
function filigreeTexture(): THREE.DataTexture {
  const size = 64;
  const cell = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let lit = false;
      for (const [ox, oy] of [
        [0, 0],
        [cell / 2, cell / 2],
      ]) {
        const dx = ((x + ox) % cell) - cell / 2;
        const dy = ((y + oy) % cell) - cell / 2;
        if (Math.abs(Math.hypot(dx, dy) - 6.5) < 1.1) lit = true;
      }
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = lit ? 235 : 10;
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, size);
}

/** A lit sign with one word. In the browser it is drawn on a canvas; in Node it is a plain neon frame. */
function textTexture(word: string, color: number): THREE.Texture {
  const css = `#${color.toString(16).padStart(6, '0')}`;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = '#07080d';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.shadowColor = css;
      g.shadowBlur = 14;
      g.strokeStyle = css;
      g.lineWidth = 5;
      g.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
      g.fillStyle = '#fff6ee';
      g.font = 'bold 84px "IBM Plex Mono", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(word.split('').join(' '), canvas.width / 2, canvas.height / 2 + 4);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    }
  }
  const w = 64;
  const h = 8;
  const data = new Uint8Array(w * h * 4);
  const c = new THREE.Color(color);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const frame = x === 0 || x === w - 1 || y === 0 || y === h - 1;
      const i = (y * w + x) * 4;
      data[i] = frame ? c.r * 255 : 8;
      data[i + 1] = frame ? c.g * 255 : 8;
      data[i + 2] = frame ? c.b * 255 : 12;
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, w, h);
}

// ---------------------------------------------------------------------------
// Sites

export type SiteName = 'pits' | 'pagoda' | 'hippodrome' | 'selfridges' | 'stMartins' | 'rotunda' | 'grandCentral' | 'colmore' | 'library' | 'btTower';

function atReal(lat: number, lon: number, hw: number, hd: number): Site {
  const p = fromLatLon(lat, lon);
  return { x: p.x, z: p.z, y: 0, yaw: 0, hw, hd };
}

function atDrawing(x: number, y: number, hw: number, hd: number): Site {
  const p = birminghamPoint(x, y);
  return { x: p.x, z: p.z, y: 0, yaw: 0, hw, hd };
}

/** The sample nearest a point of the drawing. */
function sampleAt(track: Track, x: number, y: number): number {
  const p = birminghamPoint(x, y);
  return nearest(track, p.x, p.z).i;
}

/** Samples from a to b going forward round the lap, keeping the middle `keep` of them. */
function stretch(track: Track, a: number, b: number, keep: number): number[] {
  const len = (b - a + track.n) % track.n;
  const skip = Math.round((len * (1 - keep)) / 2);
  const out: number[] = [];
  for (let k = skip; k <= len - skip; k++) out.push((a + k) % track.n);
  return out;
}

/**
 * Every landmark pad. Each starts at its real place, is pushed clear of the
 * road, then clear of the pads placed before it (the order is priority).
 */
export function birminghamSites(track: Track): Record<SiteName, Site> {
  const sites: Record<SiteName, Site> = {
    // The pits were on the forecourt of the Bristol Street Motors dealership, beside the start. Ours are inside the ring.
    pits: besideRoad(track, 40, 1, 16, 70),
    pagoda: atReal(PAGODA.lat, PAGODA.lon, 14, 14),
    // The Hippodrome is on Hurst Street, between Bristol Street and Sherlock Street. Its position here is ours.
    hippodrome: atDrawing(230, 70, 30, 24),
    selfridges: atReal(SELFRIDGES.lat, SELFRIDGES.lon, 60, 38),
    stMartins: atReal(ST_MARTINS.lat, ST_MARTINS.lon, 16, 30),
    rotunda: atReal(ROTUNDA.lat, ROTUNDA.lon, 18, 18),
    grandCentral: atReal(GRAND_CENTRAL.lat, GRAND_CENTRAL.lon, 62, 38),
    colmore: atReal(COLMORE.lat, COLMORE.lon, 18, 16),
    library: atReal(LIBRARY.lat, LIBRARY.lon, 38, 34),
    btTower: atReal(BT_TOWER.lat, BT_TOWER.lon, 14, 14),
  };
  const order = Object.keys(sites) as SiteName[];
  const need = TRACK_HALF_WIDTH + CLEARANCE;
  const gap = 12;
  for (let pass = 0; pass < 6; pass++) {
    for (let a = 0; a < order.length; a++) {
      const s = sites[order[a]];
      clearOfRoad(track, s, need);
      for (let b = 0; b < a; b++) {
        const p = bounds(sites[order[b]]);
        const q = bounds(s);
        const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) + gap;
        const oz = Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0) + gap;
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) s.x += (s.x > (p.x0 + p.x1) / 2 ? 1 : -1) * ox;
        else s.z += (s.z > (p.z0 + p.z1) / 2 ? 1 : -1) * oz;
      }
      clearOfRoad(track, s, need);
    }
  }
  for (const name of order) {
    const s = sites[name];
    s.y = track.y[nearest(track, s.x, s.z).i] - PAD_BELOW;
  }
  return sites;
}

/** A pad with lit edges and pylons down into the clouds, its top at local y = 0. */
function pad(parts: Parts, s: Site, every = 60): void {
  const k = materials();
  const w = s.hw * 2;
  const d = s.hd * 2;
  parts.add(k.deck, box(w, 2, d, 0, -2, 0));
  parts.add(k.stripe, box(w, 0.25, 0.4, 0, -1.2, s.hd));
  parts.add(k.stripe, box(w, 0.25, 0.4, 0, -1.2, -s.hd));
  parts.add(k.stripe, box(0.4, 0.25, d, s.hw, -1.2, 0));
  parts.add(k.stripe, box(0.4, 0.25, d, -s.hw, -1.2, 0));
  const depth = s.y - 2 - FOOT;
  const nx = Math.max(1, Math.round(w / every));
  const nz = Math.max(1, Math.round(d / every));
  for (let a = 0; a < nx; a++) {
    for (let b = 0; b < nz; b++) {
      const x = -s.hw + (w * (a + 0.5)) / nx;
      const z = -s.hd + (d * (b + 0.5)) / nz;
      parts.add(k.steel, new THREE.CylinderGeometry(1.8, 2.6, depth, 10, 1, true).translate(x, -2 - depth / 2, z));
    }
  }
}

/** A sodium street lamp: a post and a head reaching `reach` meters toward -x. */
function lamp(parts: Parts, x: number, y: number, z: number, h: number, reach: number, m?: THREE.Matrix4): void {
  const k = materials();
  const g = (geo: THREE.BufferGeometry, mat: THREE.Material): void => parts.add(mat, geo, m);
  g(box(0.25, h, 0.25, x, y, z), k.steel);
  g(box(Math.abs(reach), 0.18, 0.18, x - reach / 2, y + h - 0.2, z), k.steel);
  g(box(0.7, 0.25, 0.4, x - reach, y + h - 0.45, z), k.sodium);
}

// ---------------------------------------------------------------------------
// The build

/** The landmarks of the Birmingham circuit. */
export function buildBirmingham(track: Track): THREE.Group {
  const brum = new THREE.Group();
  brum.name = 'birmingham';
  const sites = birminghamSites(track);
  brum.add(
    placeOn(buildPits(sites.pits), sites.pits),
    placeOn(buildPagoda(sites.pagoda), sites.pagoda),
    placeOn(buildHippodrome(sites.hippodrome), sites.hippodrome),
    placeOn(buildSelfridges(sites.selfridges), sites.selfridges),
    placeOn(buildStMartins(sites.stMartins), sites.stMartins),
    placeOn(onPad(buildRotunda(), sites.rotunda, 'rotunda'), sites.rotunda),
    placeOn(buildGrandCentral(sites.grandCentral), sites.grandCentral),
    placeOn(onPad(buildColmore(), sites.colmore, 'colmore-row'), sites.colmore),
    placeOn(buildLibrary(sites.library), sites.library),
    placeOn(onPad(buildBtTower(), sites.btTower, 'bt-tower'), sites.btTower),
    placeCanal(track),
    placeSherlockStreet(track),
    placeMiddleway(track),
    placeTyreWall(track),
    placeSkyline(track, sites),
    placeSpaghetti(),
  );
  return brum;
}

/** A tower built on its own, set on a pad. */
function onPad(tower: THREE.Group, s: Site, name: string): THREE.Group {
  const parts = new Parts();
  pad(parts, s);
  const g = new THREE.Group();
  g.name = name;
  g.add(parts.meshes(`${name}-pad`), tower);
  return g;
}

// ---------------------------------------------------------------------------
// Towers

/** BT Tower on its own, foot at y = 0: the shaft, the aerial galleries and the mast. */
export function buildBtTower(): THREE.Group {
  const k = materials();
  const t = BT_TOWER;
  const parts = new Parts();
  parts.add(k.farConcrete, box(t.shaft, t.mastFrom, t.shaft, 0, 0, 0));
  // Galleries stepping out near the top, each with a lit band under it.
  for (const [y, w] of [
    [92, 20],
    [101, 22],
    [110, 20],
  ] as const) {
    parts.add(k.farConcrete, box(w, 6, w, 0, y, 0));
    parts.add(k.crown, box(w + 0.2, 0.6, w + 0.2, 0, y - 0.6, 0));
  }
  parts.add(k.farConcrete, box(9, 4, 9, 0, t.mastFrom - 4, 0));
  parts.add(k.steel, box(2.4, t.height - t.mastFrom - 1.6, 2.4, 0, t.mastFrom, 0));
  parts.add(k.beacon, box(1.6, 1.6, 1.6, 0, t.height - 1.6, 0));
  return parts.meshes('bt-tower-body');
}

/** The Rotunda on its own, foot at y = 0: a round tower with a lit crown. */
export function buildRotunda(): THREE.Group {
  const k = materials();
  const r = ROTUNDA;
  const parts = new Parts();
  const body = r.height - 6;
  parts.add(k.glass, windowsUv(new THREE.CylinderGeometry(r.radius, r.radius, body, 40, 1, true).translate(0, body / 2, 0), 12, body / 4));
  parts.add(k.farConcrete, new THREE.CylinderGeometry(r.radius - 0.5, r.radius - 0.5, 0.5, 40).translate(0, body, 0));
  parts.add(k.crown, new THREE.CylinderGeometry(r.radius + 0.3, r.radius + 0.3, 5, 40, 1, true).translate(0, body + 2.5, 0));
  parts.add(k.farConcrete, new THREE.CylinderGeometry(r.radius, r.radius, 1, 40).translate(0, r.height - 0.5, 0));
  return parts.meshes('rotunda-body');
}

/** 103 Colmore Row on its own, foot at y = 0: a slim glass tower with a stepped top. */
export function buildColmore(): THREE.Group {
  const k = materials();
  const h = COLMORE.height;
  const parts = new Parts();
  parts.add(k.glass, windowsUv(box(30, h - 10, 26, 0, 0, 0), 1.4, (h - 10) / 4));
  parts.add(k.glass, windowsUv(box(24, 6, 20, 0, h - 10, 0), 1.1, 1.5));
  parts.add(k.crown, box(24.4, 0.6, 20.4, 0, h - 4.6, 0));
  parts.add(k.farConcrete, box(18, 4, 14, 0, h - 4, 0));
  return parts.meshes('colmore-row-body');
}

// ---------------------------------------------------------------------------
// The city centre

function buildSelfridges(s: Site): THREE.Group {
  const k = materials();
  const f = SELFRIDGES;
  const parts = new Parts();
  pad(parts, s);
  // A sphere squashed into the building's flowing shape, its lower half pressed flat into a base.
  const geo = new THREE.SphereGeometry(1, 64, 32);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // A slight wave along its length, so it reads as a curve and not an egg.
    pos.setXYZ(i, x, y < 0 ? y * 0.2 : y * (1 - 0.15 * Math.cos(x * 3)), pos.getZ(i));
  }
  geo.scale(f.length / 2, f.height - 5, f.depth / 2).translate(0, 5, 0);
  geo.computeVertexNormals();
  parts.add(k.selfridges, windowsUv(geo, 40, 12));
  const g = parts.meshes('selfridges');
  return g;
}

function buildStMartins(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  parts.add(k.sandstone, box(14, 14, 40, 0, 0, 4));
  // The pitched roof: a three-sided prism along the nave.
  parts.add(k.slate, new THREE.CylinderGeometry(8.4, 8.4, 40, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).scale(1, 0.55, 1).translate(0, 14, 4));
  // Lit windows down both sides.
  for (let w = -12; w <= 20; w += 6) for (const sx of [1, -1]) parts.add(k.cabin, box(0.2, 5, 1.6, sx * 7.05, 4, w));
  parts.add(k.sandstone, box(9, 30, 9, 0, 0, -20));
  parts.add(k.cabin, box(9.2, 0.4, 9.2, 0, 28, -20));
  parts.add(k.sandstone, new THREE.ConeGeometry(4.6, ST_MARTINS.spireTop - 30, 8).translate(0, 30 + (ST_MARTINS.spireTop - 30) / 2, -20));
  return parts.meshes('st-martins');
}

function buildGrandCentral(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  const w = s.hw * 2 - 6;
  const d = s.hd * 2 - 6;
  parts.add(k.mirror, box(w, 16, d, 0, 0, 0));
  parts.add(k.farConcrete, box(w - 4, 3, d - 4, 0, 16, 0));
  // The media eyes on the front: big oval screens set in the mirror.
  for (const sx of [-0.25, 0.25]) {
    const eye = new THREE.CircleGeometry(1, 40).scale(14, 6, 1).translate(sx * w, 9, d / 2 + 0.3);
    parts.add(k.screen, eye);
    parts.add(k.screen, new THREE.CircleGeometry(1, 40).scale(14, 6, 1).rotateY(Math.PI).translate(sx * w, 9, -d / 2 - 0.3));
  }
  parts.add(k.crown, box(w + 0.2, 0.4, d + 0.2, 0, 15.6, 0));
  return parts.meshes('grand-central');
}

function buildLibrary(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  parts.add(k.glass, windowsUv(box(60, 14, 52, 0, 0, 0), 2.5, 3));
  // The gold box overhangs the base, the silver one steps back on top of it.
  parts.add(k.gold, windowsUv(box(70, 18, 62, 0, 14, 0), 14, 3.6));
  parts.add(k.silver, windowsUv(box(58, 18, 50, 0, 32, 0), 12, 3.6));
  parts.add(k.gold, windowsUv(new THREE.CylinderGeometry(10, 10, 10, 32, 1, true).translate(0, 55, 0), 8, 2));
  parts.add(k.farConcrete, new THREE.CylinderGeometry(10, 10, 0.5, 32).translate(0, LIBRARY.height - 0.25, 0));
  parts.add(k.lawn, box(40, 0.4, 34, 0, 50, 0)); // the roof garden
  return parts.meshes('library');
}

// ---------------------------------------------------------------------------
// By the road

/** The Superprix pits and grandstand: garages facing the road, seats behind, and the banner. */
function buildPits(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  const len = s.hd * 2 - 4;
  // The road is on local -x. The garage row faces it.
  parts.add(k.concrete, box(8, 6, len, -s.hw + 6, 0, 0));
  const doors = 10;
  for (let d = 0; d < doors; d++) {
    const z = -len / 2 + (len * (d + 0.5)) / doors;
    parts.add(k.shop, box(0.2, 3.6, len / doors - 2, -s.hw + 1.9, 0.2, z));
  }
  // The grandstand steps up away from the road, under a canopy.
  for (let r = 0; r < 6; r++) parts.add(k.seats, box(2, 1 + r * 1.2, len - 10, -s.hw + 11 + r * 2, 6, 0));
  parts.add(k.steel, box(16, 0.4, len - 6, -s.hw + 15, 16, 0));
  for (let z = -len / 2 + 8; z < len / 2; z += 16) parts.add(k.steel, box(0.4, 10, 0.4, -s.hw + 22, 6, z));
  // The banner along the front of the canopy, facing the road.
  parts.add(k.banner, new THREE.PlaneGeometry(56, 7).rotateY(-Math.PI / 2).translate(-s.hw + 6.8, 9.6, 0));
  parts.add(k.stripe, box(0.3, 0.3, len, -s.hw + 6.9, 6, 0));
  return parts.meshes('superprix-pits');
}

/** The pagoda on Holloway Circus: a granite tower of shrinking tiers on the roundabout's lawn. */
function buildPagoda(s: Site): THREE.Group {
  const k = materials();
  const p = PAGODA;
  const parts = new Parts();
  pad(parts, s);
  parts.add(k.lawn, new THREE.CylinderGeometry(s.hw - 1, s.hw - 1, 0.4, 32).translate(0, 0.2, 0));
  parts.add(k.granite, new THREE.CylinderGeometry(3.2, 3.6, 1.2, 8).translate(0, 0.4, 0));
  const tier = (p.height - 3) / p.tiers;
  for (let t = 0; t < p.tiers; t++) {
    const r = 2.4 - t * 0.22;
    const y = 1.6 + t * tier;
    parts.add(k.granite, new THREE.CylinderGeometry(r * 0.75, r * 0.8, tier * 0.6, 8).translate(0, y + (tier * 0.6) / 2, 0));
    parts.add(k.roofRed, new THREE.ConeGeometry(r * 1.25, tier * 0.4, 8, 1, true).translate(0, y + tier * 0.6 + tier * 0.2, 0));
  }
  parts.add(k.granite, new THREE.ConeGeometry(0.4, 1.4, 8).translate(0, p.height - 0.7, 0));
  // Floodlights round its foot.
  for (let a = 0; a < 4; a++) parts.add(k.sodium, box(0.5, 0.4, 0.5, Math.cos((a * Math.PI) / 2) * 5, 0.4, Math.sin((a * Math.PI) / 2) * 5));
  return parts.meshes('pagoda');
}

/** The Hippodrome: the theatre's glass front with its lit sign. */
function buildHippodrome(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  const w = s.hw * 2 - 8;
  const d = s.hd * 2 - 8;
  parts.add(k.office, windowsUv(box(w, 22, d, 0, 0, 0), 2, 4));
  parts.add(k.slate, box(w - 10, 8, d - 10, 0, 22, 0)); // the fly tower
  for (const side of [1, -1]) {
    parts.add(k.shop, box(w - 6, 7, 0.3, 0, 1, side * (d / 2 + 0.2)));
    parts.add(k.hippodrome, new THREE.PlaneGeometry(w - 6, 4).rotateY(side > 0 ? 0 : Math.PI).translate(0, 12, side * (d / 2 + 0.35)));
  }
  const g = parts.meshes('hippodrome');
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.4, 22, d + 0.4).translate(0, 11, 0)), k.neonPink));
  return g;
}

/** Samples of Bristol Street the canal runs beside, from just past the grid to before the Bristol Street Motors bend. */
export function canalSamples(track: Track): number[] {
  return stretch(track, 0, sampleAt(track, 60, 560), 0.8);
}

/** A canal beside Bristol Street, outside the ring, with narrowboats moored along the towpath. The real canal runs further west. */
function placeCanal(track: Track): THREE.Group {
  const k = materials();
  const side = -inwardSign(track);
  const samples = canalSamples(track);
  const parts = new Parts();
  const w = CANAL.to - CANAL.from;
  const mid = side * (CANAL.from + w / 2);
  const water = -3;
  samples.forEach((i, n) => {
    const m = frameAt(track, i, true);
    parts.add(k.water, box(w, 0.4, 2.1, mid, water - 0.4, 0), m);
    parts.add(k.terrace, box(0.8, 2.6, 2.1, side * (CANAL.from - 0.4), water - 0.4, 0), m);
    parts.add(k.terrace, box(0.8, 2.6, 2.1, side * (CANAL.to + 0.4), water - 0.4, 0), m);
    parts.add(k.towpath, box(CANAL.path - CANAL.to - 0.8, 0.6, 2.1, side * (CANAL.to + 0.8 + (CANAL.path - CANAL.to - 0.8) / 2), water + 1.6, 0), m);
    if (n % 10 === 0) {
      const depth = track.y[i] + water - 0.4 - FOOT;
      parts.add(k.terrace, box(w + 1.6, depth, 2.2, mid, water - 0.4 - depth, 0), m);
      lamp(parts, side * (CANAL.path - 1), water + 2.2, 0, 4.2, side * 1.2, m);
    }
  });
  const boats = new Parts();
  const lane = side * (CANAL.to - NARROWBOAT.width / 2 - 0.8);
  for (let b = 0; b < 4; b++) {
    const i = samples[6 + b * 20];
    const m = frameAt(track, i, true);
    const hull = b % 2 === 0 ? k.boatGreen : k.boatRed;
    const len = NARROWBOAT.length;
    boats.add(hull, box(NARROWBOAT.width, 1, len, lane, water, 0), m);
    boats.add(k.cream, box(NARROWBOAT.width - 0.2, 1.3, len - 5, lane, water + 1, -0.5), m);
    boats.add(k.cabin, box(NARROWBOAT.width - 0.15, 0.4, len - 7, lane, water + 1.5, -0.5), m);
    boats.add(k.black, box(NARROWBOAT.width - 0.1, 0.15, len - 5, lane, water + 2.3, -0.5), m);
    boats.add(hull, box(NARROWBOAT.width - 0.6, 0.6, 1.4, lane, water + 0.6, len / 2 - 0.4), m);
    boats.add(k.black, box(0.15, 0.8, 0.15, lane, water + 2.45, 2), m); // the chimney
  }
  const root = new THREE.Group();
  root.name = 'canal';
  root.add(parts.meshes('canal-banks'), boats.meshes('narrowboats'));
  return root;
}

/** Samples of Sherlock Street, the narrow urban straight north from the interchange. */
export function sherlockSamples(track: Track): number[] {
  return stretch(track, sampleAt(track, 420, 560), sampleAt(track, 470, 60), 0.78);
}

/** Red brick terraces with lit shop fronts close on both sides of Sherlock Street, and sodium lamps. */
function placeSherlockStreet(track: Track): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const samples = sherlockSamples(track);
  samples.forEach((i, n) => {
    const m = frameAt(track, i, true);
    for (const side of [1, -1]) {
      if ((n + (side > 0 ? 0 : 4)) % 8 === 0) {
        const h = 8 + ((n * 7 + (side > 0 ? 3 : 0)) % 4) * 1.4;
        const len = 14.5;
        const x = side * (TERRACE.from + TERRACE.depth / 2);
        const tall = h - FOOT + track.y[i];
        parts.add(k.terrace, windowsUv(box(TERRACE.depth, tall, len, x, FOOT - track.y[i], 0), 2, tall / 3.2), m);
        parts.add(k.slate, box(TERRACE.depth - 2, 1.6, len - 0.6, x, h, 0), m);
        parts.add(k.slate, box(0.9, 1.6, 0.9, x + side * 2, h + 1.6, len / 2 - 1.5), m); // a chimney
        parts.add(k.shop, box(0.2, 2.6, len - 3, side * (TERRACE.from + 0.1), 0.4, 0), m);
      }
      if ((n + (side > 0 ? 0 : 6)) % 12 === 0) lamp(parts, side * (TERRACE.from - 0.8), 0, 0, 6, side * 1.4, m);
    }
  });
  return parts.meshes('sherlock-street');
}

/** Samples of the Middleway's south carriageway, between the interchange and Halfords Corner. */
export function middlewaySamples(track: Track): number[] {
  return stretch(track, sampleAt(track, 330, 700), sampleAt(track, 960, 760), 0.7);
}

/** Lamps down the central reservation, halfway between the two carriageways of Belgrave Middleway. */
function placeMiddleway(track: Track): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const samples = middlewaySamples(track);
  const ring = (a: number, b: number): number => Math.min(Math.abs(a - b), track.n - Math.abs(a - b));
  samples.forEach((i, n) => {
    if (n % 10 !== 0) return;
    // The nearest sample of the other carriageway, well round the lap.
    let j = -1;
    let best = Infinity;
    for (let q = 0; q < track.n; q++) {
      if (ring(q, i) < 80) continue;
      const d = Math.hypot(track.x[q] - track.x[i], track.z[q] - track.z[i]);
      if (d < best) {
        best = d;
        j = q;
      }
    }
    const x = (track.x[i] + track.x[j]) / 2;
    const z = (track.z[i] + track.z[j]) / 2;
    if (nearest(track, x, z).d < TRACK_HALF_WIDTH + 6) return;
    const y = Math.min(track.y[i], track.y[j]) - 1.2;
    const yaw = Math.atan2(track.tx[i], track.tz[i]);
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    parts.add(k.lawn, box(4, 0.8, 20, 0, -0.8, 0), m);
    parts.add(k.steel, box(0.3, y - FOOT, 0.3, 0, FOOT - y, 0), m);
    parts.add(k.steel, box(0.35, 11, 0.35, 0, 0, 0), m);
    for (const sx of [1, -1]) {
      parts.add(k.steel, box(2.4, 0.18, 0.18, sx * 1.2, 10.6, 0), m);
      parts.add(k.sodium, box(0.8, 0.25, 0.45, sx * 2.4, 10.35, 0), m);
    }
  });
  return parts.meshes('middleway-lamps');
}

/** Samples round the Haden Circus hairpin. */
export function hairpinSamples(track: Track): number[] {
  const c = sampleAt(track, 1010, 705);
  const out: number[] = [];
  for (let d = -22; d <= 22; d++) out.push((c + d + track.n) % track.n);
  return out;
}

/** Tyres stacked three high round the outside of Halfords Corner, behind red and white boards. */
function placeTyreWall(track: Track): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const side = -inwardSign(track);
  hairpinSamples(track).forEach((i, n) => {
    const m = frameAt(track, i, true);
    parts.add(n % 2 === 0 ? k.boardRed : k.boardWhite, box(0.2, 1.1, 2.1, side * (TRACK_HALF_WIDTH + 4), -0.2, 0), m);
    for (const row of [0, 1]) {
      for (let t = 0; t < 3; t++) {
        parts.add(k.tyre, new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12).translate(side * (TRACK_HALF_WIDTH + 4.8 + row * 0.8), -0.05 + t * 0.32, 0), m);
      }
    }
    if (n % 8 === 0) {
      const depth = track.y[i] - 0.4 - FOOT;
      parts.add(k.steel, new THREE.CylinderGeometry(0.8, 1.2, depth, 8, 1, true).translate(side * (TRACK_HALF_WIDTH + 5), -0.4 - depth / 2, 0), m);
    }
    parts.add(k.deck, box(2.4, 0.4, 2.1, side * (TRACK_HALF_WIDTH + 5.1), -0.6, 0), m);
  });
  return parts.meshes('tyre-wall');
}

// ---------------------------------------------------------------------------
// The skyline

/** How far the skyline blocks keep from the road's center line, before their own size. Clears the canal and the terraces. */
export const SKYLINE_CLEAR = CANAL.path + 8;
const SKYLINE_REACH = 380;

/** Brick and office blocks rising out of the clouds round the circuit, mostly low, a few tall ones with red beacons. */
function placeSkyline(track: Track, sites: Record<SiteName, Site>): THREE.Group {
  const k = materials();
  const { xMin, xMax, zMin, zMax } = extents(track);
  const keepOut = Object.values(sites).map((s) => {
    const b = bounds(s);
    return { x0: b.x0 - 14, x1: b.x1 + 14, z0: b.z0 - 14, z1: b.z1 + 14 };
  });
  const parts = new Parts();
  let seed = 53;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const step = 32;
  for (let x = xMin - SKYLINE_REACH; x <= xMax + SKYLINE_REACH; x += step) {
    for (let z = zMin - SKYLINE_REACH; z <= zMax + SKYLINE_REACH; z += step) {
      const w = 12 + rnd() * 16;
      const d = 12 + rnd() * 16;
      const tall = rnd();
      const h = tall > 0.95 ? 70 + rnd() * 45 : 10 + rnd() * rnd() * 55;
      const cx = x + (rnd() - 0.5) * (step - w);
      const cz = z + (rnd() - 0.5) * (step - d);
      const brick = rnd() < 0.55;
      if (rnd() < 0.3) continue;
      const near = nearest(track, cx, cz);
      if (near.d < SKYLINE_CLEAR + Math.hypot(w, d) / 2) continue;
      if (keepOut.some((r) => cx + w / 2 > r.x0 && cx - w / 2 < r.x1 && cz + d / 2 > r.z0 && cz - d / 2 < r.z1)) continue;
      const roof = track.y[near.i] + h;
      const tall2 = roof - FOOT;
      parts.add(brick && h < 40 ? k.terrace : k.office, windowsUv(box(w, tall2, d, cx, FOOT, cz), Math.max(w, d) / 24, tall2 / 28));
      if (h > 80) parts.add(k.beacon, box(1.4, 1.4, 1.4, cx, roof, cz));
    }
  }
  return parts.meshes('birmingham-skyline');
}

// ---------------------------------------------------------------------------
// Spaghetti Junction

/** Where Spaghetti Junction stands: in its real direction from the circuit, SPAGHETTI.distance from the middle of the map. */
export function spaghettiSite(): { x: number; z: number } {
  const p = fromLatLon(SPAGHETTI.lat, SPAGHETTI.lon);
  const c = birminghamPoint(505, 350);
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const len = Math.hypot(dx, dz);
  return { x: c.x + (dx / len) * SPAGHETTI.distance, z: c.z + (dz / len) * SPAGHETTI.distance };
}

/**
 * Looping slip roads on four levels round the motorway, on concrete columns
 * down into the clouds, with the red and white streaks of traffic on them.
 */
function placeSpaghetti(): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const red: number[] = [];
  const white: number[] = [];
  const width = 12;
  const levels: Array<{ r: number; h: number; from: number; to: number; cx: number; cz: number }> = [
    { r: 120, h: 8, from: 0.2, to: 4.4, cx: -90, cz: 0 },
    { r: 100, h: 17, from: 3.3, to: 7.6, cx: 90, cz: 20 },
    { r: 150, h: 26, from: 1.6, to: 5.2, cx: 0, cz: -60 },
    { r: 80, h: 35, from: -1.2, to: 2.6, cx: 30, cz: 70 },
  ];
  const deck = (ax: number, az: number, bx: number, bz: number, h: number, column: boolean): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(bx - ax, bz - az);
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition((ax + bx) / 2, h, (az + bz) / 2);
    parts.add(k.farConcrete, box(width, 1.4, len + 0.4, 0, -1.4, 0), m);
    if (column) parts.add(k.farConcrete, box(2, h + 60, 2, 0, -60 - 1.4, 0), m);
    for (const [lane, list] of [
      [-3, red],
      [3, white],
    ] as const) {
      const ox = Math.cos(yaw) * lane;
      const oz = -Math.sin(yaw) * lane;
      list.push(ax + ox, h + 0.4, az + oz, bx + ox, h + 0.4, bz + oz);
    }
  };
  for (const l of levels) {
    const steps = Math.ceil(((l.to - l.from) * l.r) / 12);
    for (let s = 0; s < steps; s++) {
      const a = l.from + ((l.to - l.from) * s) / steps;
      const b = l.from + ((l.to - l.from) * (s + 1)) / steps;
      deck(l.cx + Math.cos(a) * l.r, l.cz + Math.sin(a) * l.r, l.cx + Math.cos(b) * l.r, l.cz + Math.sin(b) * l.r, l.h, s % 3 === 0);
    }
  }
  // The M6 straight through the middle, on the second level.
  for (let s = -12; s < 12; s++) deck(s * 24, -20 + s * 4, (s + 1) * 24, -20 + (s + 1) * 4, 13, s % 2 === 0);
  const root = new THREE.Group();
  root.name = 'spaghetti-junction';
  const body = parts.meshes('spaghetti-decks');
  root.add(body);
  for (const [list, mat] of [
    [red, k.trailRed],
    [white, k.trailWhite],
  ] as const) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    root.add(new THREE.LineSegments(geo, mat));
  }
  const s = spaghettiSite();
  // Its feet are lost in the clouds, which lie at y = -70.
  root.position.set(s.x, -40, s.z);
  return root;
}
