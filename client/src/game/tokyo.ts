/**
 * Tokyo for the Yamanote circuit: Tokyo Tower and the Imperial Palace inside
 * the ring, Tokyo Station on the road's inside at the start, Shibuya's
 * scramble crossing and Scramble Square on the west side, the Tokyo
 * Metropolitan Government Building at Shinjuku, a torii by the road at
 * Harajuku, Skytree out to the east, Mount Fuji far to the west, a Yamanote
 * E235 on its viaduct beside the road, cherry trees and lanterns at Ueno and
 * a dense lit skyline all round. Scenery only, like Zurich: none of it
 * touches the physics, and nothing here stands on the road.
 *
 * The map is the Yamanote loop shrunk 1:20 (see TOKYO_DRAWING in
 * shared/circuits.ts), while buildings keep their real heights, so the city
 * is squeezed together and a few landmarks are moved off the road to make
 * room. Each one starts at its real position and is pushed just far enough.
 */
import * as THREE from 'three';
import { tokyoPoint } from '../../../shared/circuits.ts';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { Parts, box, frameAt, merge, windowTexture, windowsUv } from './milan.ts';

/** Where pylons and the feet of the skyline end, down in the clouds (which lie at y = -70). */
const FOOT = -95;
/** Pads sit this far below the nearest road, so you look down onto them. Ours. */
const PAD_BELOW = 3;
/** Every pad keeps at least this much air between its edge and the road's edge. Ours. */
export const CLEARANCE = 8;

/** A real position (latitude, longitude) on the world map of the circuit. */
export function fromLatLon(lat: number, lon: number): { x: number; z: number } {
  return tokyoPoint((lon - 139.7) * 903, -(lat - 35.62) * 1110);
}

// Tokyo Tower. Source: Wikipedia (333 m, Main Deck at 150 m, Top Deck at
// 250 m, painted in international orange and white). The real base is about
// 80 m square; ours is 56 m so it fits inside the shrunken ring.
export const TOKYO_TOWER = { lat: 35.6586, lon: 139.7454, height: 333, mainDeck: 150, topDeck: 250, base: 56, latticeTop: 280 } as const;
// Tokyo Skytree. Source: Wikipedia (634 m, triangular plan with 68 m sides at
// the foot turning round as it rises, Tembo Deck at 350 m, Tembo Galleria at 450 m).
export const SKYTREE = { lat: 35.7101, lon: 139.8107, height: 634, side: 68, body: 497, tembo: 350, galleria: 450 } as const;
// Shibuya crossing (the scramble) and Shibuya Scramble Square. Source:
// Wikipedia (Scramble Square 229.7 m). The crossing's size is ours.
export const SHIBUYA = { lat: 35.6595, lon: 139.7004, crossing: 64, scrambleSquare: 229.7 } as const;
// Tokyo Metropolitan Government Building No. 1. Source: Wikipedia (243 m,
// 48 floors, splitting into two towers at the 33rd floor). The plan sizes and
// the split height are ours.
export const TMG = { lat: 35.6896, lon: 139.6917, height: 243, split: 160 } as const;
// Tokyo Station, the Marunouchi building. Source: Wikipedia (red brick, about
// 335 m long, domes at both ends, restored in 2012). Ours is 150 m long to fit.
export const TOKYO_STATION = { lat: 35.6812, lon: 139.7671, length: 150, depth: 20, height: 20 } as const;
export const IMPERIAL_PALACE = { lat: 35.6852, lon: 139.7528 } as const;
// Meiji Jingu's great torii. Source: Wikipedia (12 m tall, 17.1 m across the
// top, pillars 1.2 m thick, unpainted cypress). The gap between the pillars is ours.
export const TORII = { lat: 35.6764, lon: 139.6993, height: 12, width: 17.1, pillar: 1.2, gap: 9.1 } as const;
// JR East E235, the Yamanote line's train. Source: Wikipedia (eleven cars,
// 20 m long and 2.95 m wide, stainless steel with the line's light-green
// stripe, 1067 mm gauge). The car height and viaduct sizes are ours.
export const E235 = { cars: 11, carLength: 20, width: 2.95, height: 3.6, gauge: 1.067 } as const;
/** The viaduct's center line, from the road's center line. */
export const VIADUCT_LANE = TRACK_HALF_WIDTH + 8;
const VIADUCT_WIDTH = 9;
/** Mount Fuji: real direction from the city, our own height and distance (the real one is 3776 m, 100 km off). */
export const MOUNT_FUJI = { lat: 35.3606, lon: 138.7274, distance: 2600, height: 620, radius: 1500 } as const;

/** Signs on the neon atlas, one vertical sign per column. */
const SIGN_WORDS = ['東京', '渋谷', '新宿', '秋葉原'] as const;
const SIGN_COLORS = [0xff3d9a, 0x3de0ff, 0xffd23d, 0x7dff6a] as const;

interface TokyoMaterials {
  deck: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  stripe: THREE.MeshBasicMaterial;
  neon: THREE.LineBasicMaterial;
  wire: THREE.LineBasicMaterial;
  orange: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  skytree: THREE.MeshStandardMaterial;
  skyNeon: THREE.LineBasicMaterial;
  glass: THREE.MeshStandardMaterial;
  office: THREE.MeshStandardMaterial;
  granite: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  slate: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  lawn: THREE.MeshStandardMaterial;
  pine: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  gravel: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  sakura: THREE.MeshStandardMaterial;
  lantern: THREE.MeshBasicMaterial;
  cap: THREE.MeshStandardMaterial;
  lamp: THREE.MeshBasicMaterial;
  windows: THREE.MeshBasicMaterial;
  cabin: THREE.MeshBasicMaterial;
  silver: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  face: THREE.MeshStandardMaterial;
  crossing: THREE.MeshStandardMaterial;
  signs: THREE.MeshBasicMaterial;
  screen: THREE.MeshBasicMaterial;
  neonPink: THREE.LineBasicMaterial;
  neonCyan: THREE.LineBasicMaterial;
  neonAmber: THREE.LineBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
}

// Shared between builds, like Zurich's. World.dispose frees geometry only.
let mats: TokyoMaterials | null = null;
function materials(): TokyoMaterials {
  const glow = (c: number, k: number): THREE.Color => new THREE.Color(c).multiplyScalar(k);
  const line = (c: number): THREE.LineBasicMaterial => new THREE.LineBasicMaterial({ color: glow(c, 1.1), toneMapped: false, transparent: true, opacity: 0.9 });
  mats ??= {
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.5, metalness: 0.7 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x8a919c, roughness: 0.3, metalness: 0.9 }),
    stripe: new THREE.MeshBasicMaterial({ color: glow(COLORS.signal, 2.2), toneMapped: false }),
    neon: line(COLORS.ghost),
    wire: new THREE.LineBasicMaterial({ color: 0x9aa4b4, transparent: true, opacity: 0.6 }),
    // Tokyo Tower floodlit by its own Landmark Light: warm, under the bloom threshold.
    orange: new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.5, metalness: 0.3, emissive: 0xff4010, emissiveIntensity: 0.85 }),
    white: new THREE.MeshStandardMaterial({ color: 0xece6dc, roughness: 0.5, metalness: 0.3, emissive: 0x6a5c50, emissiveIntensity: 0.9 }),
    // Skytree's white steel, its lattice lit pale blue (the "Iki" lighting).
    skytree: new THREE.MeshStandardMaterial({
      color: 0x9fb4cc,
      roughness: 0.5,
      metalness: 0.4,
      emissive: 0xffffff,
      emissiveMap: latticeTexture(),
      emissiveIntensity: 0.75,
      fog: false,
    }),
    skyNeon: new THREE.LineBasicMaterial({ color: glow(0x8fd8ff, 1.2), toneMapped: false, transparent: true, opacity: 0.9, fog: false }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x5f7a8c,
      roughness: 0.3,
      metalness: 0.6,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.5,
      fog: false,
    }),
    office: new THREE.MeshStandardMaterial({ color: 0x4c5262, roughness: 0.7, metalness: 0.3, emissive: 0xffffff, emissiveMap: windowTexture(), emissiveIntensity: 0.5 }),
    granite: new THREE.MeshStandardMaterial({
      color: 0x7c7f88,
      roughness: 0.6,
      metalness: 0.3,
      emissive: 0xffffff,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.45,
      fog: false,
    }),
    brick: new THREE.MeshStandardMaterial({ color: 0x9a3e2a, roughness: 0.85, emissive: 0xffffff, emissiveMap: windowTexture(), emissiveIntensity: 0.4 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.8, emissive: 0x4a443c, emissiveIntensity: 0.8 }),
    slate: new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.7, metalness: 0.3, emissive: 0x10141a, emissiveIntensity: 0.8 }),
    copper: new THREE.MeshStandardMaterial({ color: 0x4f7f74, roughness: 0.55, metalness: 0.3, emissive: 0x143832, emissiveIntensity: 0.8 }),
    water: new THREE.MeshStandardMaterial({ color: 0x0f2f4f, roughness: 0.2, metalness: 0.5, emissive: 0x0a2440, emissiveIntensity: 0.9 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x77726a, roughness: 0.9, emissive: 0x2a2722, emissiveIntensity: 0.9 }),
    lawn: new THREE.MeshStandardMaterial({ color: 0x1d3a22, roughness: 0.95, emissive: 0x0a1a0c, emissiveIntensity: 0.8 }),
    pine: new THREE.MeshStandardMaterial({ color: 0x1f3a26, roughness: 0.9, emissive: 0x0c1e10, emissiveIntensity: 0.8 }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.8, emissive: 0x4a4844, emissiveIntensity: 0.8 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.8, emissive: 0x4a2e14, emissiveIntensity: 0.9 }),
    gravel: new THREE.MeshStandardMaterial({ color: 0x8c8678, roughness: 1, emissive: 0x2a2822, emissiveIntensity: 0.8 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x6a5a3a, roughness: 0.4, metalness: 0.8, emissive: 0x2a2010, emissiveIntensity: 0.8 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x2a1c16, roughness: 0.9, emissive: 0x100a08, emissiveIntensity: 0.6 }),
    // Cherry blossom: soft pink with a gentle glow of its own, well under the bloom threshold.
    sakura: new THREE.MeshStandardMaterial({ color: 0xffb7d5, roughness: 0.9, emissive: 0xff8fbf, emissiveIntensity: 0.55, flatShading: true }),
    lantern: new THREE.MeshBasicMaterial({ color: glow(0xff6a3a, 1.4), toneMapped: false }),
    cap: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }),
    lamp: new THREE.MeshBasicMaterial({ color: glow(0xfff1d6, 2), toneMapped: false }),
    windows: new THREE.MeshBasicMaterial({ color: glow(0xffd08a, 1.6), toneMapped: false }),
    // The E235's LED interior is a cool white.
    cabin: new THREE.MeshBasicMaterial({ color: glow(0xe8f2ff, 1.4), toneMapped: false }),
    silver: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.35, metalness: 0.8, emissive: 0x3a3e44, emissiveIntensity: 0.7 }),
    // Yamanote green (uguisu). The exact shade is ours.
    green: new THREE.MeshStandardMaterial({ color: 0x9acd32, roughness: 0.5, emissive: 0x5a8a10, emissiveIntensity: 1 }),
    face: new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.3, metalness: 0.6 }),
    crossing: new THREE.MeshStandardMaterial({ color: 0xffffff, map: crossingTexture(), roughness: 0.8, emissive: 0xffffff, emissiveMap: crossingTexture(), emissiveIntensity: 0.35 }),
    signs: new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false, side: THREE.DoubleSide }),
    screen: new THREE.MeshBasicMaterial({ map: screenTexture(), color: glow(0xffffff, 1.1), toneMapped: false }),
    neonPink: line(0xff3d9a),
    neonCyan: line(0x3de0ff),
    neonAmber: line(0xffb347),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }),
  };
  return mats;
}

// ---------------------------------------------------------------------------
// Textures, all built from bytes so they also load in Node (the neon signs
// draw real characters on a canvas when there is one).

function dataTexture(data: Uint8Array, w: number, h: number, repeat: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h);
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Skytree's lattice: diagonal steel crossing between rings, lit on a dark ground. */
function latticeTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = (x + y) % 32;
      const b = (x - y + 64) % 32;
      const lit = a < 3 || b < 3 || y % 32 < 2;
      const i = (y * size + x) * 4;
      data[i] = lit ? 170 : 16;
      data[i + 1] = lit ? 220 : 24;
      data[i + 2] = lit ? 255 : 40;
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, size, true);
}

/** Meters of road one pixel of the crossing texture covers. */
const CROSSING_PX = 8;

/**
 * The scramble: four zebra crossings round the edges of the junction and
 * two across its diagonals, on dark asphalt with paved corners. Real
 * Japanese zebra bars are 45 cm wide; ours are 50 cm so they read from the road.
 */
function crossingTexture(): THREE.DataTexture {
  const m = SHIBUYA.crossing;
  const size = m * CROSSING_PX;
  const data = new Uint8Array(size * size * 4);
  const inner = 16; // half the junction, meters
  const band = 6; // crosswalk depth, meters
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = px / CROSSING_PX - m / 2;
      const z = py / CROSSING_PX - m / 2;
      let v: [number, number, number] = [38, 38, 44];
      const ax = Math.abs(x);
      const az = Math.abs(z);
      if (ax > inner + band && az > inner + band) v = [72, 66, 74]; // the paved corners
      const bar = (s: number): boolean => ((s % 1) + 1) % 1 < 0.5;
      const edge = (along: number, across: number): boolean => across > inner && across < inner + band && Math.abs(along) < inner && bar(along);
      // Stop lines across each approach.
      if ((ax < inner && az > inner + band + 1 && az < inner + band + 1.4) || (az < inner && ax > inner + band + 1 && ax < inner + band + 1.4)) v = [210, 210, 210];
      if (edge(x, az) || edge(z, ax)) v = [228, 228, 228];
      // The two diagonals, across the middle of the junction.
      if (ax < inner && az < inner) {
        for (const [s, t] of [
          [(x + z) / Math.SQRT2, (x - z) / Math.SQRT2],
          [(x - z) / Math.SQRT2, (x + z) / Math.SQRT2],
        ]) {
          if (Math.abs(t) < band / 2 && bar(s)) v = [228, 228, 228];
        }
      }
      const i = (py * size + px) * 4;
      data[i] = v[0];
      data[i + 1] = v[1];
      data[i + 2] = v[2];
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, size, false);
}

/** A video wall: blocks of bright color, the way a big ad looks from a distance. */
function screenTexture(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const data = new Uint8Array(w * h * 4);
  const palette = [
    [255, 80, 160],
    [60, 200, 255],
    [255, 210, 70],
    [120, 255, 140],
    [180, 110, 255],
    [255, 255, 255],
  ];
  let seed = 41;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let by = 0; by < h; by += 8) {
    for (let bx = 0; bx < w; bx += 16) {
      const c = palette[Math.floor(rnd() * palette.length)];
      const fade = 0.55 + rnd() * 0.45;
      for (let y = by; y < by + 8; y++) {
        for (let x = bx; x < bx + 16; x++) {
          const g = fade * (0.75 + (0.25 * (x - bx)) / 16);
          const i = (y * w + x) * 4;
          data[i] = Math.round(c[0] * g);
          data[i + 1] = Math.round(c[1] * g);
          data[i + 2] = Math.round(c[2] * g);
          data[i + 3] = 255;
        }
      }
    }
  }
  return dataTexture(data, w, h, false);
}

/**
 * Vertical neon signs, one per column: 東京, 渋谷, 新宿 and 秋葉原 drawn on
 * a canvas in the browser. In Node there is no canvas, so the same atlas is
 * built from bytes with a neon frame and blocky glyphs instead.
 */
function signTexture(): THREE.Texture {
  const cols = SIGN_WORDS.length;
  const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 64 * cols;
    canvas.height = 512;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = '#0c0610';
      g.fillRect(0, 0, canvas.width, canvas.height);
      SIGN_WORDS.forEach((word, c) => {
        const color = css(SIGN_COLORS[c]);
        const x0 = c * 64;
        g.shadowColor = color;
        g.shadowBlur = 10;
        g.strokeStyle = color;
        g.lineWidth = 4;
        g.strokeRect(x0 + 6, 6, 52, 500);
        g.fillStyle = '#fff6fb';
        g.font = 'bold 46px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const chars = [...word];
        chars.forEach((ch, k) => g.fillText(ch, x0 + 32, (512 * (k + 1)) / (chars.length + 1)));
      });
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    }
  }
  const cw = 16;
  const w = cw * cols;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  SIGN_WORDS.forEach((word, c) => {
    const col = new THREE.Color(SIGN_COLORS[c]);
    const n = [...word].length;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < cw; x++) {
        const frame = x === 1 || x === cw - 2 || y === 1 || y === h - 2;
        // A blocky glyph per character: a square ring with a bar through it.
        const slot = (y * (n + 1)) / h;
        const k = Math.round(slot);
        const local = (slot - k) * (h / (n + 1));
        const glyph = k >= 1 && k <= n && Math.abs(local) < 6 && x > 3 && x < cw - 4 && (Math.abs(local) > 4 || x === 4 || x === cw - 5 || Math.abs(local) < 1);
        const i = (y * w + c * cw + x) * 4;
        const v = frame ? [col.r * 255, col.g * 255, col.b * 255] : glyph ? [255, 246, 251] : [12, 6, 16];
        data[i] = Math.round(v[0]);
        data[i + 1] = Math.round(v[1]);
        data[i + 2] = Math.round(v[2]);
        data[i + 3] = 255;
      }
    }
  });
  return dataTexture(data, w, h, false);
}

/** A plane showing one sign of the atlas, facing +z, its foot at y = 0. */
function signPlane(column: number, w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (column + uv.getX(i)) / SIGN_WORDS.length);
  return geo;
}

/** Turn a plane that faces +z to face one of the four sides, then move it there. */
function facing(geo: THREE.BufferGeometry, side: 'px' | 'nx' | 'pz' | 'nz', x: number, y: number, z: number): THREE.BufferGeometry {
  const turn = { pz: 0, px: Math.PI / 2, nz: Math.PI, nx: -Math.PI / 2 }[side];
  return geo.rotateY(turn).translate(x, y, z);
}

// ---------------------------------------------------------------------------
// Sites: where each landmark's pad goes

/** A pad in world space: center, the height of its top, its turn, and its half sizes along local x and z. */
export interface Site {
  x: number;
  z: number;
  y: number;
  yaw: number;
  hw: number;
  hd: number;
}

export type SiteName = 'station' | 'torii' | 'crossing' | 'scrambleSquare' | 'shinjuku' | 'tower' | 'palace' | 'skytree';

export function nearest(track: Track, x: number, z: number): { i: number; d: number } {
  let best = Infinity;
  let bi = 0;
  for (let i = 0; i < track.n; i++) {
    const d = Math.hypot(track.x[i] - x, track.z[i] - z);
    if (d < best) {
      best = d;
      bi = i;
    }
  }
  return { i: bi, d: best };
}

/** Distance from a world point to a site's rectangle, in the ground plane. */
export function rectDistance(s: Site, x: number, z: number): number {
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  const dx = x - s.x;
  const dz = z - s.z;
  // World to the site's frame: the inverse of rotation.y = yaw.
  const lx = dx * c - dz * n;
  const lz = dx * n + dz * c;
  return Math.hypot(Math.max(Math.abs(lx) - s.hw, 0), Math.max(Math.abs(lz) - s.hd, 0));
}

/** Closest the road's center line comes to a site's rectangle. */
export function roadDistance(track: Track, s: Site): { i: number; d: number } {
  let best = Infinity;
  let bi = 0;
  for (let i = 0; i < track.n; i++) {
    const d = rectDistance(s, track.x[i], track.z[i]);
    if (d < best) {
      best = d;
      bi = i;
    }
  }
  return { i: bi, d: best };
}

/** Push a site away from the road until its edge is `need` meters from the center line. */
export function clearOfRoad(track: Track, s: Site, need: number): void {
  for (let it = 0; it < 80; it++) {
    const { i, d } = roadDistance(track, s);
    if (d >= need) return;
    const ux = s.x - track.x[i];
    const uz = s.z - track.z[i];
    const len = Math.hypot(ux, uz) || 1;
    s.x += (ux / len) * (need - d + 1);
    s.z += (uz / len) * (need - d + 1);
  }
}

/** A site's footprint as a world-space axis-aligned rectangle. */
export function bounds(s: Site): { x0: number; x1: number; z0: number; z1: number } {
  const c = Math.abs(Math.cos(s.yaw));
  const n = Math.abs(Math.sin(s.yaw));
  const ex = s.hw * c + s.hd * n;
  const ez = s.hw * n + s.hd * c;
  return { x0: s.x - ex, x1: s.x + ex, z0: s.z - ez, z1: s.z + ez };
}

/** +1 if a sample frame's local +x (see frameAt) points into the ring, -1 if it points out. */
export function inwardSign(track: Track): number {
  let area = 0;
  for (let i = 0; i < track.n; i++) {
    const j = (i + 1) % track.n;
    area += track.x[i] * track.z[j] - track.x[j] * track.z[i];
  }
  return area > 0 ? -1 : 1;
}

/** Unit vector across the road at a sample, pointing the way frameAt's local +x does. */
function across(track: Track, i: number): { x: number; z: number } {
  const len = Math.hypot(track.tx[i], track.tz[i]);
  return { x: track.tz[i] / len, z: -track.tx[i] / len };
}

/** A pad beside the road at a sample, its local +x pointing `side` (+1 in, -1 out of the ring). */
export function besideRoad(track: Track, i: number, side: number, hw: number, hd: number): Site {
  const a = across(track, i);
  const s = side * inwardSign(track);
  const ox = a.x * s;
  const oz = a.z * s;
  const off = TRACK_HALF_WIDTH + CLEARANCE + hw + 2;
  // rotation.y = yaw turns local (1, 0, 0) onto (cos yaw, 0, -sin yaw).
  return { x: track.x[i] + ox * off, z: track.z[i] + oz * off, y: 0, yaw: Math.atan2(-oz, ox), hw, hd };
}

function atReal(lat: number, lon: number, hw: number, hd: number): Site {
  const p = fromLatLon(lat, lon);
  return { x: p.x, z: p.z, y: 0, yaw: 0, hw, hd };
}

/**
 * Every landmark pad. Each starts at its real place, is pushed clear of the
 * road, then clear of the pads placed before it (the order is priority).
 */
export function tokyoSites(track: Track): Record<SiteName, Site> {
  const station = nearest(track, fromLatLon(TOKYO_STATION.lat, TOKYO_STATION.lon).x, fromLatLon(TOKYO_STATION.lat, TOKYO_STATION.lon).z).i;
  const yoyogi = tokyoPoint(-2.5, -74);
  const shibuya = fromLatLon(SHIBUYA.lat, SHIBUYA.lon);
  const sites: Record<SiteName, Site> = {
    station: besideRoad(track, station, 1, 22, 82),
    crossing: atReal(SHIBUYA.lat, SHIBUYA.lon, 55, 55),
    // Scramble Square stands just east of Shibuya station, inside the ring: east is -x.
    scrambleSquare: { x: shibuya.x - 60, z: shibuya.z, y: 0, yaw: 0, hw: 35, hd: 35 },
    // The torii stands at the shrine's north end toward Yoyogi, a little up
    // the road from the real one, so it clears Shibuya's pad. Ours.
    torii: besideRoad(track, nearest(track, yoyogi.x, yoyogi.z).i, -1, 20, 22),
    shinjuku: atReal(TMG.lat, TMG.lon, 85, 72),
    tower: atReal(TOKYO_TOWER.lat, TOKYO_TOWER.lon, 35, 35),
    palace: atReal(IMPERIAL_PALACE.lat, IMPERIAL_PALACE.lon, 60, 60),
    skytree: atReal(SKYTREE.lat, SKYTREE.lon, 45, 45),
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
        // Out along the axis that needs the shorter move.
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

export function placeOn(group: THREE.Group, s: Site): THREE.Group {
  group.position.set(s.x, s.y, s.z);
  group.rotation.y = s.yaw;
  return group;
}

// ---------------------------------------------------------------------------
// Shared pieces

/** A thin box from a to b. */
export function strut(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const geo = new THREE.BoxGeometry(t, t, dir.length());
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize()));
  const mid = a.clone().add(b).multiplyScalar(0.5);
  return geo.translate(mid.x, mid.y, mid.z);
}

/** A cherry tree: a dark trunk and a few soft pink clouds of blossom. Sizes are ours. */
function cherryTree(parts: Parts, x: number, y: number, z: number, scale: number, seed: number): void {
  const k = materials();
  const h = 3.2 * scale;
  parts.add(k.trunk, new THREE.CylinderGeometry(0.25 * scale, 0.4 * scale, h, 6).translate(x, y + h / 2, z));
  for (let b = 0; b < 4; b++) {
    const a = seed * 1.7 + b * 1.9;
    const r = (1.9 + 0.5 * Math.sin(seed + b)) * scale;
    const dx = Math.cos(a) * 1.6 * scale * (b === 0 ? 0 : 1);
    const dz = Math.sin(a) * 1.6 * scale * (b === 0 ? 0 : 1);
    parts.add(k.sakura, new THREE.IcosahedronGeometry(r, 1).scale(1, 0.75, 1).translate(x + dx, y + h + (b === 0 ? 1.4 : 0.6) * scale, z + dz));
  }
}

/** A red paper lantern (chōchin) hanging with its foot at y. */
function lantern(parts: Parts, x: number, y: number, z: number): void {
  const k = materials();
  parts.add(k.lantern, new THREE.SphereGeometry(0.4, 10, 8).scale(1, 1.35, 1).translate(x, y + 0.6, z));
  parts.add(k.cap, new THREE.CylinderGeometry(0.28, 0.28, 0.12, 10).translate(x, y + 1.16, z));
  parts.add(k.cap, new THREE.CylinderGeometry(0.28, 0.28, 0.12, 10).translate(x, y + 0.04, z));
}

function pine(parts: Parts, x: number, y: number, z: number, h: number): void {
  const k = materials();
  parts.add(k.trunk, new THREE.CylinderGeometry(0.3, 0.45, h * 0.35, 6).translate(x, y + h * 0.175, z));
  parts.add(k.pine, new THREE.ConeGeometry(h * 0.28, h * 0.75, 7).translate(x, y + h * 0.25 + h * 0.375, z));
}

/** Neon outline of a box's top edges and corners, for the lit rooflines. */
function outline(lines: THREE.BufferGeometry[], geo: THREE.BufferGeometry): void {
  lines.push(new THREE.EdgesGeometry(geo, 25));
}

// ---------------------------------------------------------------------------
// The build

/** The landmarks of the Tokyo circuit. */
export function buildTokyo(track: Track): THREE.Group {
  const tokyo = new THREE.Group();
  tokyo.name = 'tokyo';
  const sites = tokyoSites(track);
  tokyo.add(
    placeOn(towerOnPad(sites.tower), sites.tower),
    placeOn(skytreeOnPad(sites.skytree), sites.skytree),
    placeOn(buildCrossing(sites.crossing), sites.crossing),
    placeOn(buildScrambleSquare(sites.scrambleSquare), sites.scrambleSquare),
    placeOn(buildShinjuku(sites.shinjuku), sites.shinjuku),
    placeOn(buildStation(sites.station), sites.station),
    placeOn(buildPalace(sites.palace), sites.palace),
    placeOn(buildTorii(sites.torii), sites.torii),
    placeViaduct(track),
    placeUeno(track),
    placeSkyline(track, sites),
    placeFuji(),
  );
  return tokyo;
}

// ---------------------------------------------------------------------------
// Tokyo Tower

/** Half the tower's width at a height: wide splayed legs narrowing fast, as on the real one. Ours. */
export function towerHalfWidth(y: number): number {
  return 1.6 + (TOKYO_TOWER.base / 2 - 1.6) * Math.pow(Math.max(0, 1 - y / 300), 2.1);
}

/** Tokyo Tower on its own, foot at y = 0: the lattice, both decks and the antenna. */
export function buildTokyoTower(): THREE.Group {
  const k = materials();
  const t = TOKYO_TOWER;
  const parts = new Parts();
  // Eleven bands of orange and white, orange at the foot and the top. The band count is ours.
  const band = (y: number): THREE.Material => (Math.floor(y / (t.height / 11)) % 2 === 0 ? k.orange : k.white);
  const levels: number[] = [0];
  while (levels[levels.length - 1] < t.latticeTop) {
    const y = levels[levels.length - 1];
    levels.push(Math.min(t.latticeTop, y + towerHalfWidth(y) * 1.1 + 3));
  }
  const corner = (j: number, y: number): THREE.Vector3 => {
    const h = towerHalfWidth(y);
    const sx = j === 0 || j === 3 ? 1 : -1;
    const sz = j < 2 ? 1 : -1;
    return new THREE.Vector3(sx * h, y, sz * h);
  };
  for (let l = 0; l + 1 < levels.length; l++) {
    const y0 = levels[l];
    const y1 = levels[l + 1];
    const m = band((y0 + y1) / 2);
    const thick = Math.max(0.45, towerHalfWidth(y0) * 0.06);
    for (let j = 0; j < 4; j++) {
      const n = (j + 1) % 4;
      parts.add(m, strut(corner(j, y0), corner(j, y1), thick * 1.8));
      parts.add(m, strut(corner(j, y1), corner(n, y1), thick));
      parts.add(m, strut(corner(j, y0), corner(n, y1), thick * 0.8));
      parts.add(m, strut(corner(n, y0), corner(j, y1), thick * 0.8));
    }
  }
  // The great arches between the legs at the foot.
  for (let j = 0; j < 4; j++) {
    const a = corner(j, 0);
    const b = corner((j + 1) % 4, 0);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y = 22;
    parts.add(k.orange, strut(a.clone().setY(6), mid, 1.6));
    parts.add(k.orange, strut(mid, b.clone().setY(6), 1.6));
  }
  // Main Deck: two floors of glass round the tower.
  const md = towerHalfWidth(t.mainDeck) * 2 + 10;
  parts.add(k.white, box(md, 12, md, 0, t.mainDeck - 6, 0));
  parts.add(k.windows, box(md + 0.2, 2.6, md + 0.2, 0, t.mainDeck - 3.5, 0));
  parts.add(k.windows, box(md + 0.2, 2.6, md + 0.2, 0, t.mainDeck + 1.5, 0));
  const td = towerHalfWidth(t.topDeck) * 2 + 7;
  parts.add(k.white, box(td, 7, td, 0, t.topDeck - 3.5, 0));
  parts.add(k.windows, box(td + 0.2, 2.4, td + 0.2, 0, t.topDeck - 1.2, 0));
  // The antenna from the top of the lattice, banded like the rest.
  const antenna = (y0: number, y1: number, r0: number, r1: number): void => {
    for (let y = y0; y < y1; y += 8) {
      const top = Math.min(y1, y + 8);
      const r = (v: number): number => r0 + ((r1 - r0) * (v - y0)) / (y1 - y0);
      parts.add(band((y + top) / 2), new THREE.CylinderGeometry(r(top), r(y), top - y, 10).translate(0, (y + top) / 2, 0));
    }
  };
  antenna(t.latticeTop, 300, 1.6, 1.2);
  antenna(300, t.height - 1, 0.8, 0.3);
  parts.add(k.beacon, box(1.4, 1.4, 1.4, 0, t.height - 1.4, 0));
  return parts.meshes('tokyo-tower');
}

function towerOnPad(s: Site): THREE.Group {
  const root = new THREE.Group();
  const parts = new Parts();
  pad(parts, s);
  // Shiba Park's cherry trees round the foot.
  for (let a = 0; a < 10; a++) {
    const ang = (a / 10) * Math.PI * 2 + 0.3;
    const r = s.hw - 4;
    cherryTree(parts, Math.cos(ang) * r, 0, Math.sin(ang) * r, 1.1, a);
  }
  root.name = 'tokyo-tower-site';
  root.add(parts.meshes('tokyo-tower-pad'), buildTokyoTower());
  return root;
}

// ---------------------------------------------------------------------------
// Skytree

/** Skytree's radius at an angle and height: a triangle at the foot turning into a circle. Ours, after the real plan. */
function skytreeRadius(theta: number, y: number): number {
  const s = SKYTREE;
  const inr = s.side / (2 * Math.sqrt(3));
  const size = 6 + (inr - 6) * Math.pow(Math.max(0, 1 - y / s.body), 1.3);
  const third = (Math.PI * 2) / 3;
  const phi = ((((theta + Math.PI / 2) % third) + third) % third) - third / 2;
  const tri = size / Math.cos(phi);
  const t = THREE.MathUtils.smoothstep(y, 0, s.tembo);
  return tri + (size * 1.08 - tri) * t;
}

/** Skytree on its own, foot at y = 0. */
export function buildSkytree(): THREE.Group {
  const k = materials();
  const s = SKYTREE;
  const parts = new Parts();
  const body = new THREE.CylinderGeometry(1, 1, s.body, 36, 48, true).translate(0, s.body / 2, 0);
  const pos = body.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const r = skytreeRadius(Math.atan2(z, x), y);
    const len = Math.hypot(x, z) || 1;
    pos.setXYZ(i, (x / len) * r, y, (z / len) * r);
  }
  body.computeVertexNormals();
  parts.add(k.skytree, windowsUv(body, 8, 70));
  const rings: number[] = [];
  const ring = (y: number, r: number): void => {
    for (let a = 0; a < 32; a++) {
      const a0 = (a / 32) * Math.PI * 2;
      const a1 = ((a + 1) / 32) * Math.PI * 2;
      rings.push(Math.cos(a0) * r, y, Math.sin(a0) * r, Math.cos(a1) * r, y, Math.sin(a1) * r);
    }
  };
  // Tembo Deck: three floors of glass. Tembo Galleria: the glass ring above it.
  parts.add(k.skytree, new THREE.CylinderGeometry(19, 17, 15, 36).translate(0, s.tembo - 5, 0));
  parts.add(k.cabin, new THREE.CylinderGeometry(19.15, 18.4, 5, 36, 1, true).translate(0, s.tembo - 3, 0));
  parts.add(k.skytree, new THREE.CylinderGeometry(13, 12, 8, 36).translate(0, s.galleria - 2, 0));
  parts.add(k.cabin, new THREE.CylinderGeometry(13.15, 12.7, 3, 36, 1, true).translate(0, s.galleria - 0.5, 0));
  ring(s.tembo + 10.5, 19.5);
  ring(s.tembo - 5.5, 17.5);
  ring(s.galleria + 6.5, 13.3);
  for (let y = 60; y < s.tembo - 10; y += 60) ring(y, skytreeRadius(0, y) + 0.5);
  // The antenna above the body.
  parts.add(k.skytree, new THREE.CylinderGeometry(1.2, 3.4, s.height - s.body - 2, 12).translate(0, (s.body + s.height - 2) / 2, 0));
  for (const y of [520, 560, 600]) ring(y, 3.4 - ((y - s.body) / (s.height - s.body)) * 2 + 0.3);
  parts.add(k.beacon, box(2, 2, 2, 0, s.height - 2, 0));
  const g = parts.meshes('skytree');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(rings, 3));
  g.add(new THREE.LineSegments(geo, k.skyNeon));
  return g;
}

function skytreeOnPad(s: Site): THREE.Group {
  const root = new THREE.Group();
  const parts = new Parts();
  pad(parts, s);
  root.name = 'skytree-site';
  root.add(parts.meshes('skytree-pad'), buildSkytree());
  return root;
}

// ---------------------------------------------------------------------------
// Shibuya

/** A block with lit windows standing on y = 0. */
function block(parts: Parts, m: THREE.Material, w: number, h: number, d: number, x: number, z: number, lines?: THREE.BufferGeometry[]): void {
  const geo = windowsUv(box(w, h, d, x, 0, z), Math.max(w, d) / 24, h / 28);
  if (lines) outline(lines, geo);
  parts.add(m, geo);
}

/** Shibuya's scramble on its pad, the buildings on its corners with their screens, and Hachikō. */
function buildCrossing(s: Site): THREE.Group {
  const k = materials();
  const root = new THREE.Group();
  root.name = 'shibuya-crossing';
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  pad(parts, s);
  const c = SHIBUYA.crossing;
  parts.add(k.crossing, new THREE.PlaneGeometry(c, c).rotateX(-Math.PI / 2).translate(0, 0.05, 0));
  // Pavement round the junction.
  parts.add(k.gravel, box(s.hw * 2, 0.2, s.hd * 2 - c, 0, -0.15, 0));
  const inner = c / 2;
  const span = s.hw - inner;
  const mid = inner + span / 2;
  // Corner blocks. +x is west and +z north on this pad; the station (and the road) is to the east.
  const corners: Array<{ x: number; z: number; h: number }> = [
    { x: mid, z: mid, h: 52 }, // QFRONT, its whole face a screen
    { x: mid, z: -mid, h: 0 }, // Shibuya 109, built below
    { x: -mid, z: mid, h: 44 },
    { x: -mid, z: -mid, h: 38 },
  ];
  corners.forEach((b, n) => {
    const toX: 'px' | 'nx' = b.x > 0 ? 'nx' : 'px';
    const toZ: 'pz' | 'nz' = b.z > 0 ? 'nz' : 'pz';
    const fx = b.x - Math.sign(b.x) * (span / 2 - 1.5 + 0.15);
    const fz = b.z - Math.sign(b.z) * (span / 2 - 1.5 + 0.15);
    if (b.h === 0) {
      // Shibuya 109: a round silver tower on the corner. Height ours.
      const geo = windowsUv(new THREE.CylinderGeometry(8, 8, 46, 24).translate(b.x, 23, b.z), 2, 46 / 28);
      outline(lines, new THREE.CylinderGeometry(8.1, 8.1, 46, 24, 1, true).translate(b.x, 23, b.z));
      parts.add(k.glass, geo);
      parts.add(k.screen, new THREE.PlaneGeometry(7, 5).rotateY(Math.PI / 4).translate(b.x - 5.9, 40, b.z + 5.9));
      return;
    }
    block(parts, k.office, span - 3, b.h, span - 3, b.x, b.z, lines);
    // A big screen on the face toward the crossing, a vertical sign on the other.
    parts.add(k.screen, facing(new THREE.PlaneGeometry(span - 6, b.h * 0.45).translate(0, (b.h * 0.45) / 2, 0), toX, fx, b.h * 0.45, b.z));
    parts.add(k.signs, facing(signPlane(n % SIGN_WORDS.length, 3.2, 14), toZ, b.x + Math.sign(b.x) * 4, b.h - 20, fz));
    parts.add(k.screen, facing(new THREE.PlaneGeometry(10, 6).translate(0, 3, 0), toZ, b.x - Math.sign(b.x) * 3, 8, fz));
  });
  // Hachikō on the station side, on his plinth among a few trees.
  const hachiko = new Parts();
  const hx = -inner - span / 2;
  const hz = 10;
  hachiko.add(k.stone, box(2.2, 1.4, 2.2, hx, 0, hz));
  hachiko.add(k.bronze, box(0.6, 0.55, 1.2, hx, 2.0, hz));
  hachiko.add(k.bronze, box(0.42, 0.42, 0.5, hx, 2.45, hz - 0.75));
  hachiko.add(k.bronze, box(0.2, 0.25, 0.2, hx - 0.14, 2.87, hz - 0.78));
  hachiko.add(k.bronze, box(0.2, 0.25, 0.2, hx + 0.14, 2.87, hz - 0.78));
  for (const [lx, lz] of [
    [-0.2, -0.45],
    [0.2, -0.45],
    [-0.2, 0.45],
    [0.2, 0.45],
  ]) {
    hachiko.add(k.bronze, box(0.14, 0.6, 0.14, hx + lx, 1.4, hz + lz));
  }
  const dog = hachiko.meshes('hachiko');
  for (let t = 0; t < 4; t++) cherryTree(parts, hx + (t % 2 ? 6 : -6), 0, -16 + t * 10, 0.9, t + 20);
  for (let l = 0; l < 8; l++) {
    const z = -inner + 4 + l * 8;
    parts.add(k.steel, box(0.2, 6, 0.2, -inner - 1.5, 0, z));
    parts.add(k.lamp, box(0.8, 0.3, 0.8, -inner - 1.5, 6, z));
  }
  root.add(parts.meshes('shibuya-pad'), dog);
  const neon = new THREE.LineSegments(merge(lines), k.neonPink);
  root.add(neon);
  return root;
}

function buildScrambleSquare(s: Site): THREE.Group {
  const k = materials();
  const h = SHIBUYA.scrambleSquare;
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  pad(parts, s);
  // A tall slab, a crown set back on it and the open rooftop of Shibuya Sky. Proportions ours.
  block(parts, k.glass, 52, 172, 44, 0, 0, lines);
  const crown = windowsUv(box(46, 40, 38, 0, 172, 0), 46 / 24, 40 / 28);
  outline(lines, crown);
  parts.add(k.glass, crown);
  const top = box(40, h - 212, 32, 0, 212, 0);
  outline(lines, top);
  parts.add(k.steel, top);
  parts.add(k.beacon, box(1.6, 1.6, 1.6, 0, h, 0));
  parts.add(k.signs, facing(signPlane(1, 6, 26), 'px', 26.3, 30, 0));
  parts.add(k.signs, facing(signPlane(1, 6, 26), 'nz', 0, 30, -22.3));
  const g = parts.meshes('shibuya-scramble-square');
  g.add(new THREE.LineSegments(merge(lines), k.neonCyan));
  return g;
}

// ---------------------------------------------------------------------------
// Shinjuku

/** The Tokyo Metropolitan Government Building No. 1 on its own, foot at y = 0, facing east (-x). */
export function buildTmg(): THREE.Group {
  const k = materials();
  const t = TMG;
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  // The lower block, its long side north to south.
  const base = windowsUv(box(46, t.split, 104, 0, 0, 0), 104 / 24, t.split / 28);
  outline(lines, base);
  parts.add(k.granite, base);
  for (const sz of [1, -1]) {
    const z = sz * 30;
    const shaft = windowsUv(box(40, 46, 40, 0, t.split, z), 40 / 24, 46 / 28);
    outline(lines, shaft);
    parts.add(k.granite, shaft);
    // The tops turn to a square set corner-on, as on the real towers.
    const cap = windowsUv(new THREE.CylinderGeometry(21, 21, t.height - t.split - 46, 4).rotateY(Math.PI / 4).translate(0, t.split + 46 + (t.height - t.split - 46) / 2, z), 1.5, 1.4);
    outline(lines, cap);
    parts.add(k.granite, cap);
    parts.add(k.windows, box(40.3, 2.5, 40.3, 0, t.split + 40, z)); // the observation floors
    parts.add(k.beacon, box(1.6, 1.6, 1.6, 0, t.height, z));
  }
  const g = parts.meshes('tmg');
  g.add(new THREE.LineSegments(merge(lines), materials().neonCyan));
  return g;
}

function buildShinjuku(s: Site): THREE.Group {
  const k = materials();
  const root = new THREE.Group();
  root.name = 'shinjuku-towers';
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  pad(parts, s);
  const tmg = buildTmg();
  tmg.position.set(-10, 0, 10);
  // Building No. 2 behind it to the south-west (163 m, Wikipedia), stepped.
  block(parts, k.granite, 40, 140, 44, 60, -46, lines);
  parts.add(k.granite, windowsUv(box(30, 23, 34, 60, 140, -46), 30 / 24, 1));
  // Park Tower (235 m, Wikipedia): three square towers stepping up, each with a pyramid roof.
  for (const [x, z, h] of [
    [72, 54, 235],
    [52, 54, 212],
    [62, 34, 192],
  ]) {
    block(parts, k.glass, 18, h - 12, 18, x, z, lines);
    parts.add(k.slate, new THREE.ConeGeometry(12.7, 12, 4).rotateY(Math.PI / 4).translate(x, h - 6, z));
    parts.add(k.beacon, box(1.4, 1.4, 1.4, x, h, z));
  }
  // Mode Gakuen Cocoon Tower (204 m, Wikipedia) toward the station: an oval that narrows, wrapped in white.
  const cocoon = new THREE.CylinderGeometry(1, 1, 204, 24, 12).translate(0, 102, 0);
  const pos = cocoon.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const r = 9 + 7 * Math.sin(Math.PI * Math.min(1, (y + 20) / 230));
    pos.setXYZ(i, pos.getX(i) * r * 1.3, y, pos.getZ(i) * r);
  }
  cocoon.computeVertexNormals();
  cocoon.translate(-56, 0, -48);
  parts.add(k.glass, windowsUv(cocoon, 4, 204 / 28));
  outline(lines, cocoon);
  parts.add(k.signs, facing(signPlane(2, 6, 24), 'nx', -s.hw + 1, 8, 40));
  root.add(parts.meshes('shinjuku-pad'), tmg, new THREE.LineSegments(merge(lines), k.neonCyan));
  return root;
}

// ---------------------------------------------------------------------------
// Tokyo Station

/** The Marunouchi building on its plaza. Local +x points into the ring (to the palace), z along the road. */
function buildStation(s: Site): THREE.Group {
  const k = materials();
  const t = TOKYO_STATION;
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  pad(parts, s);
  const x = -s.hw + t.depth / 2 + 3;
  const half = t.length / 2;
  const main = windowsUv(box(t.depth, t.height, t.length, x, 0, 0), t.length / 24, 1.2);
  parts.add(k.brick, main);
  outline(lines, box(t.depth, t.height, t.length, x, 0, 0));
  // White stone bands between the floors and along the cornice.
  for (const y of [6.5, 13]) parts.add(k.stone, box(t.depth + 0.3, 0.6, t.length + 0.3, x, y, 0));
  parts.add(k.stone, box(t.depth + 0.6, 1, t.length + 0.6, x, t.height, 0));
  // The slate roof.
  const ridge = new THREE.Shape([new THREE.Vector2(-t.depth / 2 - 0.5, 0), new THREE.Vector2(t.depth / 2 + 0.5, 0), new THREE.Vector2(0, 6)]);
  parts.add(k.slate, new THREE.ExtrudeGeometry(ridge, { depth: t.length - 30, bevelEnabled: false }).translate(x, t.height + 1, -half + 15));
  // The central pavilion and the two domes at the ends. Heights ours.
  parts.add(k.brick, windowsUv(box(t.depth + 4, 26, 24, x, 0, 0), 1, 1));
  parts.add(k.slate, new THREE.ConeGeometry(14, 8, 4).rotateY(Math.PI / 4).translate(x, 30, 0));
  for (const sz of [1, -1]) {
    const z = sz * (half - 12);
    const drum = new THREE.CylinderGeometry(12, 12, 26, 8).translate(x, 13, z);
    parts.add(k.brick, windowsUv(drum, 2, 1));
    outline(lines, drum);
    parts.add(k.stone, new THREE.CylinderGeometry(12.6, 12.6, 1, 8).translate(x, 26.5, z));
    parts.add(k.slate, new THREE.SphereGeometry(12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1).translate(x, 27, z));
    parts.add(k.copper, new THREE.CylinderGeometry(0.4, 1.4, 6, 8).translate(x, 40, z));
  }
  // Lamps along the plaza on the palace side.
  for (let z = -half + 6; z <= half - 6; z += 12) {
    parts.add(k.steel, box(0.25, 5, 0.25, s.hw - 3, 0, z));
    parts.add(k.lamp, box(0.9, 0.4, 0.9, s.hw - 3, 5, z));
  }
  parts.add(k.signs, facing(signPlane(0, 3, 12), 'px', x + t.depth / 2 + 2.3, 7, 0));
  const g = parts.meshes('tokyo-station');
  g.add(new THREE.LineSegments(merge(lines), k.neonAmber));
  return g;
}

// ---------------------------------------------------------------------------
// The Imperial Palace

/** The palace grounds: a moat round high stone walls, pines, the Fushimi turret, Nijūbashi and cherry trees. Sizes ours. */
function buildPalace(s: Site): THREE.Group {
  const k = materials();
  const parts = new Parts();
  pad(parts, s);
  const walls = 44; // half the walled grounds
  const top = 7;
  // The moat in a ring round the walls.
  const outer = s.hw - 2;
  const moat = outer - walls;
  for (const sg of [1, -1]) {
    parts.add(k.water, box(outer * 2, 0.6, moat, 0, 0, sg * (walls + moat / 2)));
    parts.add(k.water, box(moat, 0.6, walls * 2, sg * (walls + moat / 2), 0, 0));
  }
  // The stone walls (ishigaki) and the grounds on top.
  parts.add(k.wall, box(walls * 2, top, walls * 2, 0, 0, 0));
  parts.add(k.lawn, box(walls * 2 - 4, 0.4, walls * 2 - 4, 0, top, 0));
  // The palace itself: long low halls with green copper roofs.
  for (const [x, z, w, d] of [
    [8, 6, 44, 16],
    [8, -16, 26, 12],
  ]) {
    parts.add(k.plaster, box(w, 6, d, x, top, z));
    const roof = new THREE.Shape([new THREE.Vector2(-d / 2 - 1.5, 0), new THREE.Vector2(d / 2 + 1.5, 0), new THREE.Vector2(0, 4)]);
    parts.add(k.copper, new THREE.ExtrudeGeometry(roof, { depth: w + 2, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - w / 2 - 1, top + 6, z));
  }
  // Fushimi-yagura on the east corner, near the bridge: two white storeys under dark roofs.
  const fx = -walls + 10;
  const fz = -walls + 10;
  parts.add(k.plaster, box(14, 6, 10, fx, top, fz));
  parts.add(k.slate, new THREE.ConeGeometry(11, 3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.75).translate(fx, top + 7.5, fz));
  parts.add(k.plaster, box(9, 4, 6.5, fx, top + 8, fz));
  parts.add(k.slate, new THREE.ConeGeometry(7.5, 3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.75).translate(fx, top + 13.5, fz));
  // Nijūbashi across the moat on the east side (toward the station), with its lamps.
  parts.add(k.stone, box(moat + 2, 3, 7, -(walls + moat / 2), 0, 14));
  for (const z of [10.8, 17.2]) {
    for (const xo of [-moat / 3, moat / 3]) {
      parts.add(k.steel, box(0.3, 3, 0.3, -(walls + moat / 2) + xo, 3, z));
      parts.add(k.lamp, box(0.8, 0.8, 0.8, -(walls + moat / 2) + xo, 6, z));
    }
  }
  // Black pines on the grounds and cherry trees along the west walls (Chidorigafuchi).
  let seed = 5;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let p = 0; p < 34; p++) {
    const x = (rnd() * 2 - 1) * (walls - 5);
    const z = (rnd() * 2 - 1) * (walls - 5);
    const inHall = Math.abs(x - 8) < 26 && z > -24 && z < 16;
    const inTurret = Math.abs(x - fx) < 10 && Math.abs(z - fz) < 9;
    if (!inHall && !inTurret) pine(parts, x, top, z, 7 + rnd() * 5);
  }
  for (let z = -walls + 6; z < walls - 4; z += 8) cherryTree(parts, walls - 5, top, z, 1, z);
  return parts.meshes('imperial-palace');
}

// ---------------------------------------------------------------------------
// The torii at Harajuku

/** Meiji Jingu's great torii on its own, foot at y = 0, the path along local x and the crossbeam along z. */
export function buildToriiGate(): THREE.Group {
  const k = materials();
  const t = TORII;
  const parts = new Parts();
  for (const sz of [1, -1]) {
    parts.add(k.wood, new THREE.CylinderGeometry(t.pillar / 2, t.pillar / 2 + 0.08, t.height - 1.4, 16).translate(0, (t.height - 1.4) / 2, (sz * t.gap) / 2));
    parts.add(k.cap, new THREE.CylinderGeometry(t.pillar / 2 + 0.2, t.pillar / 2 + 0.2, 0.6, 16).translate(0, 0.3, (sz * t.gap) / 2));
  }
  // Kasagi and shimaki (the two top beams), with the ends turned up a little; nuki (the tie beam) below.
  parts.add(k.wood, box(1.5, 0.6, t.width - 1.6, 0, t.height - 1.4, 0));
  parts.add(k.wood, box(1.7, 0.8, t.width - 1.2, 0, t.height - 0.8, 0));
  for (const sz of [1, -1]) parts.add(k.wood, box(1.7, 0.8, 1.2, 0, t.height - 0.6, sz * (t.width / 2 - 0.5)));
  parts.add(k.wood, box(0.9, 0.9, t.gap + 3.6, 0, t.height - 3.8, 0));
  parts.add(k.wood, box(0.6, 1.8, 0.6, 0, t.height - 2.9, 0)); // the gakuzuka strut between them
  return parts.meshes('torii-gate');
}

/** The torii on its pad beside the road: local +x points away from the road, down the approach to the shrine. */
function buildTorii(s: Site): THREE.Group {
  const k = materials();
  const root = new THREE.Group();
  root.name = 'torii';
  const parts = new Parts();
  pad(parts, s);
  parts.add(k.gravel, box(s.hw * 2, 0.15, 7, 0, 0, 0));
  // Stone lanterns (tōrō) along the approach.
  for (const x of [2, 12]) {
    for (const sz of [1, -1]) {
      const z = sz * 5.5;
      parts.add(k.stone, box(0.9, 1.6, 0.9, x, 0, z));
      parts.add(k.lamp, box(1.0, 0.8, 1.0, x, 1.6, z));
      parts.add(k.stone, new THREE.ConeGeometry(1.1, 0.8, 4).rotateY(Math.PI / 4).translate(x, 2.8, z));
    }
  }
  // The shrine forest behind.
  let seed = 9;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let p = 0; p < 26; p++) {
    const x = -2 + rnd() * (s.hw + 1);
    const sz = rnd() < 0.5 ? -1 : 1;
    const z = sz * (6 + rnd() * (s.hd - 8));
    pine(parts, x, 0, z, 12 + rnd() * 8);
  }
  const gate = buildToriiGate();
  gate.position.set(-s.hw + 6, 0, 0);
  root.add(parts.meshes('torii-pad'), gate);
  return root;
}

// ---------------------------------------------------------------------------
// The Yamanote viaduct and its train

/** Samples of the road the viaduct runs beside: from just before Tokyo Station down past Shimbashi. */
export function viaductSamples(track: Track): number[] {
  const out: number[] = [];
  const start = track.n - 60;
  for (let k = 0; k < 190; k++) out.push((start + k) % track.n);
  return out;
}

function placeViaduct(track: Track): THREE.Group {
  const k = materials();
  const side = -inwardSign(track); // outside the ring
  const lane = side * VIADUCT_LANE;
  const samples = viaductSamples(track);
  const parts = new Parts();
  const lines: THREE.BufferGeometry[] = [];
  const wires: number[] = [];
  const deckTop = -1;
  samples.forEach((i, n) => {
    const m = frameAt(track, i, true);
    parts.add(k.deck, box(VIADUCT_WIDTH, 1.6, 2.1, lane, deckTop - 1.6, 0), m);
    for (const r of [-E235.gauge / 2, E235.gauge / 2]) parts.add(k.rail, box(0.12, 0.14, 2.1, lane + r, deckTop, 0), m);
    parts.add(k.stripe, box(0.3, 0.25, 2.1, lane + side * (VIADUCT_WIDTH / 2 + 0.1), deckTop - 0.9, 0), m);
    // Brick piers down into the clouds, like the old arches at Yūrakuchō.
    if (n % 8 === 0) {
      const depth = track.y[i] + deckTop - 1.6 - FOOT;
      parts.add(k.brick, box(VIADUCT_WIDTH - 1, depth, 2.4, lane, deckTop - 1.6 - depth, 0), m);
    }
    // Catenary masts on the outer edge, the wire over the track.
    if (n % 12 === 0) {
      const mx = lane + side * (VIADUCT_WIDTH / 2 - 0.4);
      parts.add(k.steel, box(0.3, 7, 0.3, mx, deckTop, 0), m);
      parts.add(k.steel, box(VIADUCT_WIDTH / 2, 0.2, 0.2, lane + (side * VIADUCT_WIDTH) / 4, deckTop + 6.4, 0), m);
    }
  });
  for (let n = 0; n + 12 < samples.length; n += 12) {
    const p = new THREE.Vector3(lane, deckTop + 5.8, 0).applyMatrix4(frameAt(track, samples[n], true));
    const q = new THREE.Vector3(lane, deckTop + 5.8, 0).applyMatrix4(frameAt(track, samples[n + 12], true));
    wires.push(p.x, p.y, p.z, q.x, q.y, q.z);
  }
  const root = new THREE.Group();
  root.name = 'yamanote-viaduct';
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  root.add(parts.meshes('yamanote-viaduct-deck'), new THREE.LineSegments(wireGeo, k.wire));
  if (lines.length) root.add(new THREE.LineSegments(merge(lines), k.neon));
  root.add(placeTrain(track, samples, lane, deckTop));
  return root;
}

/** An eleven-car E235 standing on the viaduct, each car following the curve. */
function placeTrain(track: Track, samples: number[], lane: number, deckTop: number): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const e = E235;
  const step = e.carLength / 2; // samples per car
  const first = Math.floor((samples.length - e.cars * step) / 2);
  const floor = deckTop + 1.1;
  for (let c = 0; c < e.cars; c++) {
    const i = samples[first + c * step + step / 2];
    const m = frameAt(track, i, true);
    const len = e.carLength - 0.6;
    parts.add(k.silver, box(e.width, e.height, len, lane, floor, 0), m);
    parts.add(k.cabin, box(e.width + 0.04, 0.9, len - 2, lane, floor + 1.7, 0), m);
    parts.add(k.green, box(e.width + 0.06, 0.35, len, lane, floor + 1.15, 0), m);
    parts.add(k.green, box(e.width + 0.06, 0.2, len, lane, floor + 2.85, 0), m);
    parts.add(k.steel, box(e.width - 0.6, 0.5, len - 4, lane, floor + e.height, 0), m);
    parts.add(k.face, box(e.width - 0.3, 0.9, len - 1, lane, floor - 0.9, 0), m); // bogies and underframe
    // Doors: four pairs a side, dark gaps with the green on them.
    for (const dz of [-7.2, -2.4, 2.4, 7.2]) {
      for (const sx of [1, -1]) parts.add(k.green, box(0.08, 2.0, 1.3, lane + (sx * (e.width + 0.08)) / 2, floor + 0.3, dz), m);
    }
    if (c === 2 || c === 8) parts.add(k.steel, box(1.6, 0.8, 0.2, lane, floor + e.height + 0.5, 0), m); // pantographs
    // The black faces at both ends, with headlights.
    if (c === 0 || c === e.cars - 1) {
      const z = (c === 0 ? -1 : 1) * (len / 2 + 0.05);
      parts.add(k.face, box(e.width - 0.1, e.height - 0.4, 0.3, lane, floor + 0.2, z), m);
      parts.add(k.green, box(e.width - 0.2, 0.3, 0.32, lane, floor + 2.4, z), m);
      for (const sx of [1, -1]) parts.add(k.lamp, box(0.4, 0.25, 0.34, lane + sx * 0.95, floor + 0.7, z), m);
    }
  }
  return parts.meshes('yamanote-train');
}

// ---------------------------------------------------------------------------
// Ueno: cherry trees and lanterns along the road

/** Samples of the road the Ueno promenade runs beside. */
export function uenoSamples(track: Track): number[] {
  const p = tokyoPoint(69.5, -104.3);
  const c = nearest(track, p.x, p.z).i;
  const out: number[] = [];
  for (let k = -40; k <= 40; k++) out.push((c + k + track.n) % track.n);
  return out;
}

/** The promenade's inner and outer edge, from the road's center line. */
export const PROMENADE = { from: TRACK_HALF_WIDTH + 3, to: TRACK_HALF_WIDTH + 19 } as const;

function placeUeno(track: Track): THREE.Group {
  const k = materials();
  const side = inwardSign(track); // Ueno Park is inside the ring
  const samples = uenoSamples(track);
  const parts = new Parts();
  const wires: number[] = [];
  const w = PROMENADE.to - PROMENADE.from;
  const mid = side * (PROMENADE.from + w / 2);
  const top = -1.2;
  const wireAt = side * (PROMENADE.from + 2.5);
  let last: THREE.Vector3 | null = null;
  samples.forEach((i, n) => {
    const m = frameAt(track, i, true);
    parts.add(k.gravel, box(w, 1, 2.1, mid, top - 1, 0), m);
    parts.add(k.stripe, box(0.3, 0.25, 2.1, side * PROMENADE.from, top - 0.6, 0), m);
    parts.add(k.stripe, box(0.3, 0.25, 2.1, side * PROMENADE.to, top - 0.6, 0), m);
    if (n % 12 === 0) {
      const depth = track.y[i] + top - 1 - FOOT;
      parts.add(k.steel, new THREE.CylinderGeometry(1.4, 2, depth, 10, 1, true).translate(mid, top - 1 - depth / 2, 0), m);
    }
    if (n % 5 === 2) cherryTree(parts, side * (PROMENADE.from + 10 + (n % 2) * 3), top, 0, 1 + ((n * 7) % 5) * 0.08, n);
    // Posts carry a wire of paper lanterns along the road side of the walk.
    if (n % 6 === 0) {
      parts.add(k.steel, box(0.2, 4.2, 0.2, wireAt, top, 0), m);
      const p = new THREE.Vector3(wireAt, top + 4.1, 0).applyMatrix4(m);
      if (last) wires.push(last.x, last.y, last.z, p.x, p.y, p.z);
      last = p;
    }
  });
  // A paper lantern under the wire at every other sample, placed in world space.
  const lanterns = new THREE.Group();
  lanterns.name = 'lanterns';
  const world = new Parts();
  samples.forEach((i, n) => {
    if (n % 2 !== 1) return;
    const p = new THREE.Vector3(wireAt, top, 0).applyMatrix4(frameAt(track, i, true));
    lantern(world, p.x, p.y + 2.6, p.z);
    world.add(k.cap, box(0.04, 0.5, 0.04, p.x, p.y + 3.65, p.z));
  });
  lanterns.add(world.meshes('paper-lanterns'));
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  lanterns.add(new THREE.LineSegments(wireGeo, k.wire));
  const root = new THREE.Group();
  root.name = 'ueno-park';
  const trees = parts.meshes('sakura');
  root.add(trees, lanterns);
  return root;
}

// ---------------------------------------------------------------------------
// The skyline

/** Track extents, for placing the far scenery. */
export function extents(track: Track): { xMin: number; xMax: number; zMin: number; zMax: number } {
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

/** How far the skyline blocks keep from the road's center line, before their own size. Clears the viaduct and the promenade. */
export const SKYLINE_CLEAR = PROMENADE.to + 6;
/** How far past the circuit the skyline reaches. */
const SKYLINE_REACH = 380;

/**
 * Dense blocks of offices rising out of the clouds, inside the ring and all
 * round it, with vertical neon signs, a few rooftop screens, lit rooflines
 * and red beacons on the tall ones. Laid out from a fixed seed.
 */
function placeSkyline(track: Track, sites: Record<SiteName, Site>): THREE.Group {
  const k = materials();
  const { xMin, xMax, zMin, zMax } = extents(track);
  const keepOut = Object.values(sites).map((s) => {
    const b = bounds(s);
    return { x0: b.x0 - 14, x1: b.x1 + 14, z0: b.z0 - 14, z1: b.z1 + 14 };
  });
  const parts = new Parts();
  const neon: THREE.BufferGeometry[][] = [[], [], []];
  let seed = 31;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const step = 30;
  for (let x = xMin - SKYLINE_REACH; x <= xMax + SKYLINE_REACH; x += step) {
    for (let z = zMin - SKYLINE_REACH; z <= zMax + SKYLINE_REACH; z += step) {
      const w = 12 + rnd() * 14;
      const d = 12 + rnd() * 14;
      const tall = rnd();
      const h = tall > 0.93 ? 120 + rnd() * 70 : 18 + rnd() * rnd() * 95;
      const cx = x + (rnd() - 0.5) * (step - w);
      const cz = z + (rnd() - 0.5) * (step - d);
      const skip = rnd() < 0.3;
      const sign = rnd();
      const col = Math.floor(rnd() * SIGN_WORDS.length);
      if (skip) continue;
      const near = nearest(track, cx, cz);
      if (near.d < SKYLINE_CLEAR + Math.hypot(w, d) / 2) continue;
      if (keepOut.some((r) => cx + w / 2 > r.x0 && cx - w / 2 < r.x1 && cz + d / 2 > r.z0 && cz - d / 2 < r.z1)) continue;
      const roof = track.y[near.i] + h;
      const tall2 = roof - FOOT;
      parts.add(k.office, windowsUv(box(w, tall2, d, cx, FOOT, cz), Math.max(w, d) / 24, tall2 / 28));
      // Face the sign toward the road.
      const dx = track.x[near.i] - cx;
      const dz = track.z[near.i] - cz;
      const side: 'px' | 'nx' | 'pz' | 'nz' = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'px' : 'nx') : dz > 0 ? 'pz' : 'nz';
      const off = side === 'px' || side === 'nx' ? w / 2 + 0.3 : d / 2 + 0.3;
      const fx = side === 'px' ? cx + off : side === 'nx' ? cx - off : cx;
      const fz = side === 'pz' ? cz + off : side === 'nz' ? cz - off : cz;
      if (sign < 0.3 && h > 30) parts.add(k.signs, facing(signPlane(col, 3, 12), side, fx, roof - 18, fz));
      else if (sign < 0.38 && h > 20) parts.add(k.screen, facing(new THREE.PlaneGeometry(Math.min(w, d) * 0.8, 6).translate(0, 3, 0), side, fx, roof - 10, fz));
      if (sign > 0.8) neon[col % 3].push(new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.4, 0.01, d + 0.4).translate(cx, roof, cz)));
      if (h > 100) parts.add(k.beacon, box(1.4, 1.4, 1.4, cx, roof, cz));
    }
  }
  const root = parts.meshes('tokyo-skyline');
  [k.neonPink, k.neonCyan, k.neonAmber].forEach((mat, n) => {
    if (neon[n].length) root.add(new THREE.LineSegments(merge(neon[n]), mat));
  });
  return root;
}

// ---------------------------------------------------------------------------
// Mount Fuji

/** Smooth value noise in [0, 1], from a fixed hash so every build is the same. Same as Zurich's. */
function noise(x: number, z: number): number {
  const hash = (i: number, j: number): number => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
}

/** Fuji's height at a point from its own center: concave flanks, a flat top with the crater in it. */
export function fujiHeight(x: number, z: number): number {
  const f = MOUNT_FUJI;
  const r = Math.hypot(x, z);
  let h = f.height * Math.pow(Math.max(0, 1 - r / f.radius), 1.7);
  h = Math.min(h, f.height * 0.95);
  const crater = 45;
  if (r < crater) h -= (1 - r / crater) * f.height * 0.04;
  // Gentle ridges and gullies on the lower slopes.
  h += (noise(x / 110, z / 110) - 0.5) * 40 * (1 - h / f.height);
  return Math.max(0, h);
}

/** Where Fuji stands: in its real direction from the city, MOUNT_FUJI.distance from the middle of the map. */
export function fujiSite(): { x: number; z: number } {
  const p = fromLatLon(MOUNT_FUJI.lat, MOUNT_FUJI.lon);
  const len = Math.hypot(p.x, p.z);
  return { x: (p.x / len) * MOUNT_FUJI.distance, z: (p.z / len) * MOUNT_FUJI.distance };
}

let fujiMat: THREE.MeshBasicMaterial | null = null;

/**
 * A heightfield like Zurich's Alps, its moonlit shading baked into vertex
 * colors, with snow fingers running down the gullies from the summit.
 */
function placeFuji(): THREE.Group {
  const f = MOUNT_FUJI;
  const size = f.radius * 2.3;
  const geo = new THREE.PlaneGeometry(size, size, 180, 180).rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, fujiHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  const light = new THREE.Vector3(-0.6, 0.55, 0.45).normalize();
  const rock = new THREE.Color(0x323a58);
  const snow = new THREE.Color(0xeef2ff);
  const haze = new THREE.Color(COLORS.cloud);
  const c = new THREE.Color();
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const n = new THREE.Vector3(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const lit = 0.35 + 0.65 * Math.max(0, n.dot(light));
    const a = Math.atan2(z, x);
    const finger = noise(Math.cos(a) * 26 + 40, Math.sin(a) * 26 + 40);
    const line = f.height * 0.62 - 150 * finger * finger;
    const white = y > line ? Math.min(1, (y - line) / 20) : 0;
    c.copy(rock).lerp(snow, white).multiplyScalar(lit);
    c.lerp(haze, THREE.MathUtils.clamp(1 - (y - 20) / 140, 0, 1) * 0.85);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  fujiMat ??= new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const mesh = new THREE.Mesh(geo, fujiMat);
  mesh.name = 'mount-fuji-slopes';
  const root = new THREE.Group();
  root.name = 'mount-fuji';
  const s = fujiSite();
  // Its foot is lost in the clouds, which lie at y = -70.
  root.position.set(s.x, -110, s.z);
  root.add(mesh);
  return root;
}
