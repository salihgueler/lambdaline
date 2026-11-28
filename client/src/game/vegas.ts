/**
 * Las Vegas for the Strip circuit: the Welcome to Fabulous Las Vegas sign by
 * the start line, the resorts up Las Vegas Boulevard (Mandalay Bay, Luxor and
 * its sky beam, Excalibur, New York-New York, MGM Grand, Bellagio and its
 * fountains, Paris and its Eiffel Tower, Caesars Palace, the Venetian, the
 * Sphere, Wynn), the Stratosphere at the north hairpin, a skyline of casino
 * towers along both legs, palm trees, and the Spring Mountains far to the
 * west. Scenery only, like Zurich: none of it touches the physics, and
 * nothing here stands on the road.
 *
 * The circuit drawing is squashed along the Strip and stretched across it, so
 * the resorts are placed by the drawing (vegasPoint), not by real coordinates.
 * The resorts on the west side of the Boulevard stand inside the loop, between
 * the Boulevard and the I-15 leg; the ones on the east side stand outside it.
 * Heights are real where a source is named. Footprints are ours, shrunk where
 * needed to fit between the two legs. Anything else marked "ours" is an
 * estimate from photos.
 */
import * as THREE from 'three';
import { vegasPoint } from '../../../shared/circuits.ts';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { Parts, box, merge, windowTexture, windowsUv } from './milan.ts';

// Welcome to Fabulous Las Vegas sign. Source: Wikipedia (25 ft, 7.6 m tall,
// 1959, Betty Willis). Drawn at one and a half times its size so it reads from
// the road; the proportions of the board are ours.
export const WELCOME_SIGN = { height: 7.6, scale: 1.5, boardWidth: 9.6, boardHeight: 6.3, postHeight: 3.6 } as const;
/** The sign stands this far before the start line and this far right of the center line. */
export const WELCOME_SITE = { before: 24, offset: -26 } as const;

// Luxor. Source: Wikipedia (30 stories, 357 ft, 109 m; the sky beam from 39
// xenon lamps at the tip). The real base is wider; ours is narrowed to fit.
export const LUXOR = { height: 109, base: 100, beam: 2600 } as const;
// Stratosphere (The Strat). Source: Wikipedia (1,149 ft, 350.2 m). The pod's levels are ours.
export const STRATOSPHERE = { height: 350.2, podBottom: 250, podTop: 290, podRadius: 25 } as const;
// Sphere. Source: Wikipedia (366 ft, 112 m high and 516 ft, 157 m wide).
export const SPHERE = { height: 112, width: 157 } as const;
// Paris Las Vegas. Source: Wikipedia (the Eiffel Tower replica is 541 ft,
// 165 m, half the real 324 m tower). The levels are the real ones halved.
export const EIFFEL = { height: 165, real: 324, base: 62, first: 28.5, second: 58, third: 138 } as const;
// New York-New York. Source: Wikipedia (Empire State replica 529 ft, 161 m;
// Statue of Liberty replica 150 ft, 46 m; the buildings about a third of the real ones).
export const NYNY = { empire: 161, liberty: 46, chrysler: 106 } as const;
// Wynn Las Vegas. Source: Wikipedia (613 ft, 187 m).
export const WYNN = { height: 187 } as const;
// Ours, from photos and floor counts: Mandalay Bay (43 floors), MGM Grand
// (30 floors), Bellagio (36 floors), Caesars, Excalibur, the Venetian and its campanile.
export const MANDALAY = { height: 146 } as const;
export const MGM = { height: 89 } as const;
export const BELLAGIO = { height: 155 } as const;
export const CAESARS = { height: 110 } as const;
export const EXCALIBUR = { height: 80 } as const;
export const VENETIAN = { height: 145, campanile: 92 } as const;

/** The resorts, at points of the circuit drawing (shared/circuits.ts, VEGAS_DRAWING). */
export const SITES = {
  'mandalay-bay': [-17, -2],
  luxor: [-15.5, -16.5],
  excalibur: [-27.5, -30],
  'new-york-new-york': [-19, -41.5],
  bellagio: [-13, -54],
  'caesars-palace': [-9, -68],
  'mgm-grand': [14, -28],
  paris: [13, -46.5],
  venetian: [27, -55],
  sphere: [50, -46],
  wynn: [38, -71],
  stratosphere: [34, -88],
} as const satisfies Record<string, readonly [number, number]>;
export type SiteName = keyof typeof SITES;

/** Pads under the scenery stand this far below the lowest road near them. */
const PAD_BELOW = 6;
/** Pylons reach down to here, well into the clouds at y = -70. */
const PYLON_FOOT = -130;
/** The Spring Mountains stand this far west of the circuit. Ours. */
export const SPRING_DISTANCE = 2000;

interface VegasMaterials {
  deck: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  stripe: THREE.MeshBasicMaterial;
  board: THREE.MeshBasicMaterial;
  boardBack: THREE.MeshBasicMaterial;
  bulbs: THREE.MeshBasicMaterial;
  star: THREE.MeshBasicMaterial;
  blackGlass: THREE.MeshStandardMaterial;
  beam: THREE.MeshBasicMaterial;
  gold: THREE.MeshBasicMaterial;
  pink: THREE.MeshBasicMaterial;
  cyan: THREE.MeshBasicMaterial;
  red: THREE.MeshBasicMaterial;
  blue: THREE.MeshBasicMaterial;
  green: THREE.MeshBasicMaterial;
  warm: THREE.MeshBasicMaterial;
  cream: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  goldGlass: THREE.MeshStandardMaterial;
  bronzeGlass: THREE.MeshStandardMaterial;
  emerald: THREE.MeshStandardMaterial;
  blueGlass: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  roofRed: THREE.MeshStandardMaterial;
  roofBlue: THREE.MeshStandardMaterial;
  roofGold: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  lattice: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  water: THREE.MeshBasicMaterial;
  jet: THREE.MeshBasicMaterial;
  sphere: THREE.MeshBasicMaterial;
  trunk: THREE.MeshStandardMaterial;
  frond: THREE.MeshStandardMaterial;
  beacon: THREE.MeshBasicMaterial;
}

/** Neon: bright enough to bloom, so only for real neon and LEDs. */
function neon(color: number, gain = 1.6): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(gain), toneMapped: false });
}

/** A lit facade: windows as an emissive map, so the walls stay under the bloom threshold. */
function facade(color: number, glow: number, intensity: number, metal = 0.3): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.5,
    metalness: metal,
    emissive: glow,
    emissiveMap: windowTexture(),
    emissiveIntensity: intensity,
    fog: false,
  });
}

// Shared between builds, like Zurich's. World.dispose frees geometry only.
let mats: VegasMaterials | null = null;
function materials(): VegasMaterials {
  mats ??= {
    deck: new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.5, metalness: 0.7 }),
    stripe: neon(COLORS.ghostDeep, 1.6),
    // The sign is lit by floodlights, not neon: kept under the bloom threshold.
    board: new THREE.MeshBasicMaterial({ map: signTexture(), color: new THREE.Color(0.74, 0.74, 0.74), side: THREE.FrontSide }),
    boardBack: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf2ead6).multiplyScalar(0.55) }),
    bulbs: neon(0xffe7a0, 1.8),
    star: neon(0xff2a2a, 1.4),
    // Black glass with faint lit rooms, as the pyramid looks at night.
    blackGlass: new THREE.MeshStandardMaterial({
      color: 0x0c0e16,
      roughness: 0.15,
      metalness: 0.85,
      emissive: 0xffd9a0,
      emissiveMap: windowTexture(),
      emissiveIntensity: 0.22,
      fog: false,
    }),
    beam: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xdcecff).multiplyScalar(1.4),
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      side: THREE.DoubleSide,
    }),
    gold: neon(0xffc24a),
    pink: neon(0xff3fb4),
    cyan: neon(COLORS.ghost, 1.3),
    red: neon(0xff2a3a),
    blue: neon(0x3a6bff),
    green: neon(0x3dff8a, 1.3),
    warm: neon(0xffd08a, 1.4),
    cream: facade(0xb8ab92, 0xffd9a8, 0.5),
    white: facade(0xc8cbd2, 0xbfd4ff, 0.45, 0.2),
    goldGlass: facade(0x9c7a32, 0xffcf70, 0.55, 0.7),
    bronzeGlass: facade(0x5a4632, 0xffc27a, 0.5, 0.7),
    emerald: facade(0x1d6b45, 0x8dffc0, 0.45, 0.6),
    blueGlass: facade(0x3a4a66, 0xa8c8ff, 0.45, 0.6),
    stone: new THREE.MeshStandardMaterial({ color: 0xa89c88, roughness: 0.85, emissive: 0x3a2e22, emissiveIntensity: 0.8 }),
    roofRed: new THREE.MeshStandardMaterial({ color: 0xa8222a, roughness: 0.6, emissive: 0x4a0a0e, emissiveIntensity: 0.9 }),
    roofBlue: new THREE.MeshStandardMaterial({ color: 0x2244a8, roughness: 0.6, emissive: 0x0a1a4a, emissiveIntensity: 0.9 }),
    roofGold: new THREE.MeshStandardMaterial({ color: 0xc89a2a, roughness: 0.4, metalness: 0.6, emissive: 0x5a3a08, emissiveIntensity: 0.9 }),
    copper: new THREE.MeshStandardMaterial({ color: 0x4f9e8a, roughness: 0.55, metalness: 0.3, emissive: 0x144a3e, emissiveIntensity: 0.9 }),
    brick: new THREE.MeshStandardMaterial({ color: 0x8a4a36, roughness: 0.85, emissive: 0x3a160c, emissiveIntensity: 0.8 }),
    // The replica Eiffel Tower is floodlit gold at night; the lattice stays under the bloom threshold.
    lattice: new THREE.MeshStandardMaterial({ color: 0x6a4420, roughness: 0.5, metalness: 0.6, emissive: 0xc07a28, emissiveIntensity: 0.85, fog: false }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x9a9ca4, roughness: 0.8, emissive: 0x2a2c34, emissiveIntensity: 0.9, fog: false }),
    water: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x1f8fb8).multiplyScalar(0.6) }),
    jet: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xd8f4ff).multiplyScalar(1.2),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    // The exosphere is an LED screen: bright, but kept under the bloom threshold
    // so 157 m of it does not wash the screen out.
    sphere: new THREE.MeshBasicMaterial({ map: sphereTexture(), color: new THREE.Color(0.76, 0.76, 0.76), fog: false }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5a4430, roughness: 0.9, emissive: 0x20160c, emissiveIntensity: 0.8 }),
    frond: new THREE.MeshStandardMaterial({ color: 0x2f7a3e, roughness: 0.8, emissive: 0x0f3a18, emissiveIntensity: 0.9, side: THREE.DoubleSide }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }),
  };
  return mats;
}

// ---------------------------------------------------------------------------
// Textures, built from bytes so they also load in Node

/** A 5 by 7 pixel font, only the letters the sign needs. */
const GLYPHS: Record<string, string[]> = {
  A: [' ### ', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  B: ['#### ', '#   #', '#   #', '#### ', '#   #', '#   #', '#### '],
  C: [' ####', '#    ', '#    ', '#    ', '#    ', '#    ', ' ####'],
  D: ['#### ', '#   #', '#   #', '#   #', '#   #', '#   #', '#### '],
  E: ['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#####'],
  F: ['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#    '],
  G: [' ####', '#    ', '#    ', '#  ##', '#   #', '#   #', ' ####'],
  L: ['#    ', '#    ', '#    ', '#    ', '#    ', '#    ', '#####'],
  M: ['#   #', '## ##', '# # #', '# # #', '#   #', '#   #', '#   #'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #', '#   #', '#   #'],
  O: [' ### ', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  S: [' ####', '#    ', '#    ', ' ### ', '    #', '    #', '#### '],
  T: ['#####', '  #  ', '  #  ', '  #  ', '  #  ', '  #  ', '  #  '],
  U: ['#   #', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  V: ['#   #', '#   #', '#   #', '#   #', ' # # ', ' # # ', '  #  '],
  W: ['#   #', '#   #', '#   #', '# # #', '# # #', '## ##', '#   #'],
};

/** An RGBA canvas in image coordinates (y down), written out bottom-up for a DataTexture. */
class Pixels {
  readonly data: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8Array(w * h * 4);
  }
  set(x: number, y: number, rgb: readonly [number, number, number]): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = ((this.h - 1 - y) * this.w + x) * 4;
    this.data[i] = rgb[0];
    this.data[i + 1] = rgb[1];
    this.data[i + 2] = rgb[2];
    this.data[i + 3] = 255;
  }
  fill(rgb: readonly [number, number, number]): void {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, rgb);
  }
  disc(cx: number, cy: number, r: number, rgb: readonly [number, number, number]): void {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.set(x, y, rgb);
  }
  /** One line of text, centered on cx, `scale` pixels per font pixel. */
  text(s: string, cx: number, top: number, scale: number, advance: number, rgb: readonly [number, number, number]): void {
    const x0 = Math.round(cx - (s.length * advance - (advance - 5 * scale)) / 2);
    [...s].forEach((ch, n) => {
      const g = GLYPHS[ch];
      if (!g) return;
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++)
          if (g[r][c] === '#') for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) this.set(x0 + n * advance + c * scale + dx, top + r * scale + dy, rgb);
    });
  }
  texture(): THREE.DataTexture {
    const tex = new THREE.DataTexture(this.data, this.w, this.h);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
}

const SIGN_W = 256;
const SIGN_H = 160;
/** The board outline, x across in [-0.5, 0.5] and y up in [0, 1]: a stretched diamond with a flat top for the star. */
const BOARD: Array<[number, number]> = [
  [-0.18, 1],
  [0.18, 1],
  [0.5, 0.52],
  [0.2, 0],
  [-0.2, 0],
  [-0.5, 0.52],
];

/** The face of the sign: WELCOME on silver dollars, TO FABULOUS, LAS VEGAS, NEVADA. */
function signTexture(): THREE.DataTexture {
  const red = [214, 32, 44] as const;
  const blue = [28, 72, 176] as const;
  const p = new Pixels(SIGN_W, SIGN_H);
  p.fill([246, 240, 224]);
  const cx = SIGN_W / 2;
  // Seven silver dollars, a red letter on each.
  const word = 'WELCOME';
  for (let n = 0; n < word.length; n++) {
    const x = cx + (n - 3) * 21;
    p.disc(x, 42, 10, [150, 154, 164]);
    p.disc(x, 42, 8.5, [255, 255, 255]);
    p.text(word[n], x + 0.5, 35, 2, 12, red);
  }
  p.text('TO FABULOUS', cx, 62, 2, 12, blue);
  p.text('LAS VEGAS', cx, 82, 3, 18, red);
  p.text('NEVADA', cx, 112, 2, 12, blue);
  return p.texture();
}

/**
 * The Sphere's exosphere showing its famous eye: white with a blue iris that
 * looks out along local +z, over a grid of darker LED pucks.
 */
function sphereTexture(): THREE.DataTexture {
  const w = 512;
  const h = 256;
  const p = new Pixels(w, h);
  const theta = sphereTheta();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // The same mapping as SphereGeometry: u around from -x, v down from the top.
      const phi = ((x + 0.5) / w) * Math.PI * 2;
      const t = ((y + 0.5) / h) * theta;
      const dx = -Math.cos(phi) * Math.sin(t);
      const dy = Math.cos(t);
      const dz = Math.sin(phi) * Math.sin(t);
      // The eye looks a little down, at the road.
      const a = Math.acos(THREE.MathUtils.clamp(dz * 0.97 - dy * 0.24, -1, 1));
      let c: [number, number, number];
      if (a < 0.13) c = [8, 10, 18];
      else if (a < 0.36) {
        const r = (a - 0.13) / 0.23;
        const streak = 0.75 + 0.25 * Math.sin(Math.atan2(dy, dx) * 40);
        c = [Math.round((40 + 60 * r) * streak), Math.round((110 + 80 * r) * streak), Math.round((200 + 50 * r) * streak)];
      } else if (a < 0.39) c = [20, 30, 60];
      else {
        // Sclera, shading to a pink rim with a few veins.
        const rim = THREE.MathUtils.clamp((a - 1.2) / 0.8, 0, 1);
        const vein = Math.abs(Math.sin(Math.atan2(dy, dx) * 9 + a * 6)) < 0.04 && a > 0.7 ? 0.6 : 1;
        c = [Math.round(250 * (1 - rim * 0.1)), Math.round(244 * vein * (1 - rim * 0.35)), Math.round(240 * vein * (1 - rim * 0.3))];
      }
      // LED pucks: every fourth row and column is the dark gap between them.
      const gap = x % 4 === 0 || y % 4 === 0 ? 0.6 : 1;
      p.set(x, y, [Math.round(c[0] * gap), Math.round(c[1] * gap), Math.round(c[2] * gap)]);
    }
  }
  const tex = p.texture();
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** How far down from the top the Sphere's surface reaches before it meets the ground. */
function sphereTheta(): number {
  const r = SPHERE.width / 2;
  return Math.acos(-(SPHERE.height - r) / r);
}

// ---------------------------------------------------------------------------
// Placing things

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

/** The nearest track sample to a point, and how far its center line is. */
export function nearestRoad(track: Track, x: number, z: number): { i: number; d: number } {
  let i = 0;
  let d = Infinity;
  for (let j = 0; j < track.n; j++) {
    const e = Math.hypot(track.x[j] - x, track.z[j] - z);
    if (e < d) {
      d = e;
      i = j;
    }
  }
  return { i, d };
}

/** Height of a pad at x, z: a little under the lowest road within 220 m. */
function groundAt(track: Track, x: number, z: number): number {
  let low = Infinity;
  for (let j = 0; j < track.n; j++) if (Math.hypot(track.x[j] - x, track.z[j] - z) < 220) low = Math.min(low, track.y[j]);
  if (low === Infinity) for (let j = 0; j < track.n; j++) low = Math.min(low, track.y[j]);
  return low - PAD_BELOW;
}

export interface Site {
  x: number;
  y: number;
  z: number;
  /** rotation.y: turns local +z, the front, toward the nearest road. */
  yaw: number;
}

function faceRoad(track: Track, x: number, z: number): number {
  const { i } = nearestRoad(track, x, z);
  return Math.atan2(track.x[i] - x, track.z[i] - z);
}

/** Where a resort stands, its front toward the Strip. */
export function siteOf(track: Track, name: SiteName): Site {
  const [dx, dy] = SITES[name];
  const p = vegasPoint(dx, dy);
  return { x: p.x, y: groundAt(track, p.x, p.z), z: p.z, yaw: faceRoad(track, p.x, p.z) };
}

/** Where the Welcome sign stands: just before the line, set back on the right, facing the cars coming up. */
export function welcomeSite(track: Track): Site {
  const i = (track.n - Math.round(WELCOME_SITE.before / 2)) % track.n;
  const across = { x: track.tz[i], z: -track.tx[i] };
  const x = track.x[i] + across.x * WELCOME_SITE.offset;
  const z = track.z[i] + across.z * WELCOME_SITE.offset;
  return { x, y: track.y[i] - 2, z, yaw: Math.atan2(-track.tx[i], -track.tz[i]) };
}

/** A box tilted to run from a to b, `w` by `d` thick. */
function strut(a: THREE.Vector3, b: THREE.Vector3, w: number, d = w): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(w, len, d);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(q);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return geo.translate(mid.x, mid.y, mid.z);
}

/** A window slab, UVs scaled so one tile is about 24 m by 28 m (8 floors). */
function slab(w: number, h: number, d: number, x: number, y0: number, z: number): THREE.BufferGeometry {
  return windowsUv(box(w, h, d, x, y0, z), Math.max(w, d) / 24, h / 28);
}

/** A pad on pylons, in a landmark's local frame: top at y = 0, `depth` down to the pylon feet. */
function pad(parts: Parts, w: number, d: number, depth: number, cx = 0, cz = 0): void {
  const k = materials();
  parts.add(k.deck, box(w, 2, d, cx, -2, cz));
  for (const s of [1, -1]) {
    parts.add(k.stripe, box(w, 0.25, 0.4, cx, -1.2, cz + (s * d) / 2));
    parts.add(k.stripe, box(0.4, 0.25, d, cx + (s * w) / 2, -1.2, cz));
  }
  const legs = Math.max(1, Math.round(Math.max(w, d) / 60));
  for (let a = 0; a < legs; a++) {
    for (let b = 0; b < legs; b++) {
      const x = cx + (legs === 1 ? 0 : -w / 2 + 12 + ((w - 24) * a) / (legs - 1));
      const z = cz + (legs === 1 ? 0 : -d / 2 + 12 + ((d - 24) * b) / (legs - 1));
      parts.add(k.steel, new THREE.CylinderGeometry(1.8, 2.6, depth, 10, 1, true).translate(x, -2 - depth / 2, z));
    }
  }
}

interface Landmark {
  /** Pad width and depth, and its center if not under the origin. */
  pad: [number, number, number?, number?];
  /** Palms on the pad, local x and z. */
  palms: Array<[number, number]>;
  /** Builds into the parts; may hand back a named piece to add on its own. */
  build: (parts: Parts) => THREE.Object3D | void;
}

/** Build a landmark on its pad at a site, and note where its palms go. */
function placeLandmark(name: string, site: Site, lm: Landmark, palms: THREE.Vector3[]): THREE.Group {
  const parts = new Parts();
  const depth = site.y - PYLON_FOOT;
  const [w, d, cx = 0, cz = 0] = lm.pad;
  pad(parts, w, d, depth, cx, cz);
  const extra = lm.build(parts);
  const root = new THREE.Group();
  root.name = name;
  root.add(parts.meshes(`${name}-parts`));
  if (extra) root.add(extra);
  root.position.set(site.x, site.y, site.z);
  root.rotation.y = site.yaw;
  const m = new THREE.Matrix4().makeRotationY(site.yaw).setPosition(site.x, site.y, site.z);
  for (const [x, z] of lm.palms) palms.push(new THREE.Vector3(x, 0, z).applyMatrix4(m));
  return root;
}

// ---------------------------------------------------------------------------
// The Welcome sign

function buildWelcomeSign(parts: Parts): void {
  const k = materials();
  const s = WELCOME_SIGN;
  const bw = s.boardWidth;
  const bh = s.boardHeight;
  const y0 = s.postHeight;
  const outline = BOARD.map(([x, y]) => new THREE.Vector2(x * bw, y * bh));
  // Face: the UVs of a ShapeGeometry are its x, y, so map them onto the texture.
  const face = new THREE.ShapeGeometry(new THREE.Shape(outline));
  const uv = face.getAttribute('uv');
  const pos = face.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / bw + 0.5, pos.getY(i) / bh);
  parts.add(k.board, face.translate(0, y0, 0.36));
  parts.add(k.boardBack, new THREE.ShapeGeometry(new THREE.Shape(outline)).rotateY(Math.PI).translate(0, y0, -0.36));
  // The rim, a little bigger than the board, and the bulbs that chase round it.
  const rim = new THREE.Shape(BOARD.map(([x, y]) => new THREE.Vector2(x * (bw + 0.5), y * (bh + 0.5) - 0.25)));
  parts.add(k.steel, new THREE.ExtrudeGeometry(rim, { depth: 0.6, bevelEnabled: false }).translate(0, y0, -0.3));
  const bulbs: THREE.BufferGeometry[] = [];
  for (let e = 0; e < BOARD.length; e++) {
    const [ax, ay] = BOARD[e];
    const [bx, by] = BOARD[(e + 1) % BOARD.length];
    const len = Math.hypot((bx - ax) * bw, (by - ay) * bh);
    const count = Math.max(2, Math.round(len / 0.55));
    for (let n = 0; n < count; n++) {
      const t = n / count;
      const x = (ax + (bx - ax) * t) * (bw + 0.2);
      const y = (ay + (by - ay) * t) * (bh + 0.2) - 0.1 + y0;
      for (const f of [0.42, -0.42]) bulbs.push(new THREE.SphereGeometry(0.11, 6, 4).translate(x, y, f));
    }
  }
  parts.add(k.bulbs, merge(bulbs));
  // The star on top, red with a gold rim, up to the full height.
  const top = s.height * s.scale;
  const starR = (top - y0 - bh) / 2 + 0.3;
  const star = (r: number): THREE.Shape => {
    const pts: THREE.Vector2[] = [];
    for (let n = 0; n < 16; n++) {
      const a = (n * Math.PI) / 8 + Math.PI / 2;
      const rr = n % 2 === 0 ? r : r * 0.45;
      pts.push(new THREE.Vector2(Math.cos(a) * rr, Math.sin(a) * rr));
    }
    return new THREE.Shape(pts);
  };
  const cy = top - starR;
  parts.add(k.gold, new THREE.ExtrudeGeometry(star(starR), { depth: 0.5, bevelEnabled: false }).translate(0, cy, -0.25));
  parts.add(k.star, new THREE.ExtrudeGeometry(star(starR * 0.78), { depth: 0.7, bevelEnabled: false }).translate(0, cy, -0.35));
  // Two posts under the board.
  for (const x of [-0.13 * bw, 0.13 * bw]) parts.add(k.steel, box(0.45, y0 + 0.4, 0.45, x, 0, 0));
  // A low floodlit planter at its foot, as on the real median.
  parts.add(k.stone, box(bw * 0.9, 0.5, 3, 0, 0, 0));
  parts.add(k.warm, box(bw * 0.9, 0.12, 0.12, 0, 0.5, 1.5));
}

// ---------------------------------------------------------------------------
// The resorts, each in its own frame: front toward +z, base at y = 0

function mandalayBay(parts: Parts): void {
  const k = materials();
  // Three wings in a Y, stepping down as they reach out, all gold glass.
  for (let w = 0; w < 3; w++) {
    const turn = new THREE.Matrix4().makeRotationY((w * Math.PI * 2) / 3 + Math.PI / 3);
    for (let step = 0; step < 3; step++) {
      const h = MANDALAY.height - w * 6 - step * 14;
      const z = 10 + step * 10;
      parts.add(k.goldGlass, slab(16, h, 10.5, 0, 0, z), turn.clone());
    }
    parts.add(k.gold, box(16.4, 0.6, 0.6, 0, MANDALAY.height - w * 6 - 2, 15), turn.clone());
  }
  parts.add(k.goldGlass, new THREE.CylinderGeometry(9, 9, MANDALAY.height + 4, 6).translate(0, (MANDALAY.height + 4) / 2, 0));
  parts.add(k.gold, new THREE.CylinderGeometry(9.3, 9.3, 1, 6).translate(0, MANDALAY.height + 2.5, 0));
  // The podium and its marquee.
  parts.add(k.cream, slab(56, 12, 14, 0, 0, 22));
  parts.add(k.gold, box(30, 3, 0.4, 0, 12.5, 29.2));
}

function luxor(parts: Parts): void {
  const k = materials();
  const l = LUXOR;
  const r = l.base / Math.SQRT2;
  const pyramid = new THREE.ConeGeometry(r, l.height, 4, 8, true).rotateY(Math.PI / 4).translate(0, l.height / 2, 0);
  parts.add(k.blackGlass, windowsUv(pyramid, (l.base * 4) / 24, l.height / 22));
  // LED strips up the four edges.
  const apex = new THREE.Vector3(0, l.height, 0);
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    parts.add(k.cyan, strut(new THREE.Vector3((sx * l.base) / 2, 0, (sz * l.base) / 2), apex, 0.7));
  }
  parts.add(k.cyan, box(l.base + 1, 0.5, 0.5, 0, 0.2, l.base / 2));
  // The sky beam from the tip, straight up.
  parts.add(k.beam, new THREE.CylinderGeometry(3.4, 1.4, l.beam, 16, 1, true).translate(0, l.height + l.beam / 2, 0));
  parts.add(k.beam, new THREE.CylinderGeometry(7, 1.4, 120, 16, 1, true).translate(0, l.height + 60, 0));
  parts.add(k.warm, new THREE.SphereGeometry(2.2, 10, 8).translate(0, l.height + 0.5, 0));
  // The obelisk out front.
  parts.add(k.stone, new THREE.CylinderGeometry(0.9, 2, 26, 4).rotateY(Math.PI / 4).translate(l.base / 2 - 6, 13, l.base / 2 + 2));
  parts.add(k.gold, new THREE.ConeGeometry(1, 2.4, 4).rotateY(Math.PI / 4).translate(l.base / 2 - 6, 27.2, l.base / 2 + 2));
}

function excalibur(parts: Parts): void {
  const k = materials();
  const e = EXCALIBUR;
  // Two white hotel wings in an L, with red pyramid roofs on their ends.
  parts.add(k.white, slab(52, e.height, 13, -2, 0, -18));
  parts.add(k.white, slab(13, e.height, 40, -22, 0, 2));
  for (const [x, z] of [
    [-22, -18],
    [22, -18],
    [-22, 20],
  ]) {
    parts.add(k.roofRed, new THREE.ConeGeometry(10, 12, 4).rotateY(Math.PI / 4).translate(x, e.height + 6, z));
  }
  // The castle: turrets with red, blue and gold cones.
  const roofs = [k.roofRed, k.roofBlue, k.roofGold];
  const turrets: Array<[number, number, number, number]> = [
    [-6, 8, 5, 34],
    [6, 8, 5, 38],
    [-14, 18, 4, 28],
    [14, 16, 4, 30],
    [0, 20, 6, 44],
    [-4, 26, 3.4, 22],
    [8, 25, 3.4, 24],
    [20, 4, 4, 26],
  ];
  turrets.forEach(([x, z, r, h], n) => {
    parts.add(k.white, new THREE.CylinderGeometry(r, r, h, 14).translate(x, h / 2, z));
    parts.add(roofs[n % 3], new THREE.ConeGeometry(r * 1.25, r * 2.6, 14).translate(x, h + r * 1.3, z));
    parts.add(k.warm, box(r * 0.6, 2, 0.2, x, h - 6, z + r));
  });
  parts.add(k.stone, box(44, 14, 10, 4, 0, 18));
  parts.add(k.red, box(26, 2.4, 0.4, 4, 15, 23.3));
}

function statueOfLiberty(parts: Parts, x: number, z: number): void {
  const k = materials();
  const top = NYNY.liberty;
  parts.add(k.stone, box(8, 12, 8, x, 0, z));
  parts.add(k.copper, new THREE.CylinderGeometry(1.6, 3.4, 20, 10).translate(x, 22, z));
  parts.add(k.copper, new THREE.CylinderGeometry(1.2, 1.5, 3, 10).translate(x, 33.5, z));
  parts.add(k.copper, new THREE.SphereGeometry(1.7, 10, 8).translate(x, 36.2, z));
  // The seven rays of the crown, fanned round the front of the head.
  for (let n = 0; n < 7; n++) {
    const a = ((n - 3) * Math.PI) / 8;
    const head = new THREE.Vector3(x, 37, z);
    parts.add(k.copper, strut(head, head.clone().add(new THREE.Vector3(Math.sin(a) * 2.6, 1.6, Math.cos(a) * 2.6)), 0.28));
  }
  // The raised right arm and the torch.
  parts.add(k.copper, strut(new THREE.Vector3(x + 1.8, 31, z), new THREE.Vector3(x + 2.6, top - 4, z), 1.1));
  parts.add(k.gold, new THREE.CylinderGeometry(1, 0.6, 1.6, 8).translate(x + 2.6, top - 3.4, z));
  parts.add(k.gold, new THREE.ConeGeometry(0.9, 2.6, 8).translate(x + 2.6, top - 1.3, z));
  // The tablet in the left arm.
  parts.add(k.copper, box(1.8, 3.2, 0.6, x - 2.4, 26, z + 1));
}

function newYorkNewYork(parts: Parts): void {
  const k = materials();
  const n = NYNY;
  // The Empire State Building, stepped, with its mast.
  parts.add(k.cream, slab(20, 100, 20, 0, 0, -14));
  parts.add(k.cream, slab(15, 28, 15, 0, 100, -14));
  parts.add(k.cream, slab(10, 12, 10, 0, 128, -14));
  parts.add(k.white, new THREE.CylinderGeometry(2.5, 3.2, 10, 8).translate(0, 145, -14));
  parts.add(k.steel, new THREE.CylinderGeometry(0.4, 1.2, n.empire - 150, 6).translate(0, 150 + (n.empire - 150) / 2, -14));
  parts.add(k.beacon, box(1.2, 1.2, 1.2, 0, n.empire, -14));
  parts.add(k.warm, box(15.4, 0.5, 15.4, 0, 127.5, -14));
  // The Chrysler Building's crown: arches stepping in, lit, and the spire.
  parts.add(k.white, slab(14, 70, 14, -20, 0, -4));
  for (let s = 0; s < 5; s++) {
    const r = 8 - s * 1.4;
    parts.add(k.white, new THREE.CylinderGeometry(r * 0.88, r, 5, 8).rotateY(Math.PI / 8).translate(-20, 70 + s * 5 + 2.5, -4));
    parts.add(k.warm, new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.6, 8, 1, true).rotateY(Math.PI / 8).translate(-20, 70 + s * 5 + 0.6, -4));
  }
  parts.add(k.white, new THREE.ConeGeometry(1.4, n.chrysler - 95, 8).translate(-20, 95 + (n.chrysler - 95) / 2, -4));
  // The rest of the skyline.
  const towers: Array<[number, number, number, number, number]> = [
    [20, -8, 16, 18, 92],
    [12, -26, 14, 14, 78],
    [-18, -24, 16, 12, 64],
    [20, 12, 14, 12, 52],
    [-24, 16, 12, 12, 40],
  ];
  for (const [x, z, w, d, h] of towers) {
    parts.add(k.cream, slab(w, h, d, x, 0, z));
    parts.add(k.cream, slab(w * 0.7, 8, d * 0.7, x, h, z));
  }
  // Brooklyn Bridge along the front, and the Statue of Liberty on the corner.
  parts.add(k.stone, box(48, 2, 4, -4, 8, 24));
  for (const x of [-18, 10]) parts.add(k.stone, box(3, 18, 4, x, 0, 24));
  parts.add(k.warm, box(48, 0.3, 0.3, -4, 10.2, 26.1));
  statueOfLiberty(parts, 22, 22);
}

function mgmGrand(parts: Parts): void {
  const k = materials();
  const h = MGM.height;
  // Emerald glass wings in a cross, stepping down at the ends.
  for (let w = 0; w < 4; w++) {
    const turn = new THREE.Matrix4().makeRotationY((w * Math.PI) / 2 + Math.PI / 4);
    parts.add(k.emerald, slab(16, h, 24, 0, 0, 18), turn.clone());
    parts.add(k.emerald, slab(16, h - 16, 10, 0, 0, 35), turn.clone());
    parts.add(k.green, box(16.4, 0.6, 0.6, 0, h - 2, 30.2), turn.clone());
  }
  parts.add(k.emerald, slab(18, h + 6, 18, 0, 0, 0));
  parts.add(k.gold, box(18.4, 1, 18.4, 0, h + 6, 0));
  // The lion out front, a gold block on a plinth.
  parts.add(k.stone, box(10, 8, 10, 0, 0, 40));
  parts.add(k.roofGold, box(4, 6, 9, 0, 8, 40));
  parts.add(k.roofGold, box(4.4, 4.4, 4.4, 0, 12, 43));
}

function bellagio(parts: Parts): void {
  const k = materials();
  const b = BELLAGIO;
  // The curved tower, concave toward the lake, highest in the middle.
  const R = 60;
  const center = 36;
  for (let s = -3; s <= 3; s++) {
    const a = s * 0.155;
    const h = b.height - Math.abs(s) * 13;
    const m = new THREE.Matrix4().makeRotationY(-a).setPosition(R * Math.sin(a), 0, center - R * Math.cos(a));
    parts.add(k.cream, slab(9.6, h, 15, 0, 0, 0), m.clone());
    parts.add(k.roofRed, box(9.6, 4, 12, 0, h, 0), m.clone());
  }
  parts.add(k.warm, box(30, 3, 0.4, 0, 14, -16));
  // The lake in front, the lit rim and the fountain jets in an arc.
  const lake: THREE.Vector2[] = [];
  for (let n = 0; n <= 24; n++) {
    const a = Math.PI * (n / 24);
    lake.push(new THREE.Vector2(Math.cos(a) * 34, -(4 + Math.sin(a) * 26)));
  }
  lake.push(new THREE.Vector2(-34, -2), new THREE.Vector2(34, -2));
  // Shape y becomes world -z when laid flat, so the lake runs from z = 2 to z = 30.
  const shape = new THREE.Shape(lake.reverse());
  parts.add(k.water, new THREE.ShapeGeometry(shape, 24).rotateX(-Math.PI / 2).translate(0, 0.3, 0));
  parts.add(k.stone, box(72, 0.6, 1.2, 0, 0, 2));
  const rim: THREE.BufferGeometry[] = [];
  for (let n = 0; n < 24; n++) {
    const a0 = Math.PI * (n / 24);
    const a1 = Math.PI * ((n + 1) / 24);
    rim.push(strut(new THREE.Vector3(Math.cos(a0) * 34.4, 0.8, 4 + Math.sin(a0) * 26.4), new THREE.Vector3(Math.cos(a1) * 34.4, 0.8, 4 + Math.sin(a1) * 26.4), 0.3));
  }
  parts.add(k.cyan, merge(rim));
  let seed = 41;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 17; n++) {
    const a = 0.25 + (Math.PI - 0.5) * (n / 16);
    const h = 18 + rnd() * 34 + (n % 4 === 0 ? 24 : 0);
    const x = Math.cos(a) * 24;
    const z = 4 + Math.sin(a) * 17;
    parts.add(k.jet, new THREE.CylinderGeometry(0.5, 1.6, h, 8, 1, true).translate(x, h / 2, z));
    parts.add(k.jet, new THREE.SphereGeometry(2.4, 8, 6).scale(1, 0.6, 1).translate(x, h, z));
  }
}

function caesarsPalace(parts: Parts): void {
  const k = materials();
  const h = CAESARS.height;
  // The Augustus and Palace towers, white with blue-lit windows, and a domed rotunda.
  parts.add(k.white, slab(58, h, 15, 0, 0, -18));
  parts.add(k.blueGlass, box(58.4, 3, 15.4, 0, h, -18));
  parts.add(k.white, slab(15, h - 18, 40, -26, 0, 0));
  parts.add(k.blue, box(58.6, 0.6, 0.6, 0, h + 3, -10.2));
  parts.add(k.stone, new THREE.CylinderGeometry(12, 12, 18, 20).translate(16, 9, 8));
  parts.add(k.stone, new THREE.SphereGeometry(12, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(16, 18, 8));
  parts.add(k.gold, new THREE.CylinderGeometry(12.2, 12.2, 0.6, 20, 1, true).translate(16, 18, 8));
  // The colonnade along the front.
  for (let n = 0; n < 11; n++) parts.add(k.stone, new THREE.CylinderGeometry(0.8, 0.9, 13, 10).translate(-28 + n * 4.4, 6.5, 26));
  parts.add(k.stone, box(48, 2.4, 4, -6, 13, 26));
  parts.add(k.warm, box(48, 0.3, 0.3, -6, 14.6, 28.1));
  parts.add(k.stone, box(50, 1, 6, -6, 0, 26));
}

/** The Eiffel Tower replica, at half the real size, centered on x, z. */
function eiffelTower(parts: Parts, x0: number, z0: number): void {
  const k = materials();
  const e = EIFFEL;
  const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x0 + x, y, z0 + z);
  // Each level: half its width, and the height it is at.
  const levels: Array<[number, number]> = [
    [e.base / 2, 0],
    [17, e.first],
    [9, e.second],
    [2.4, e.third],
  ];
  const corners = [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ] as const;
  for (let l = 0; l + 1 < levels.length; l++) {
    const [r0, y0] = levels[l];
    const [r1, y1] = levels[l + 1];
    const w = l === 0 ? 6 : l === 1 ? 4 : 2.4;
    for (const [sx, sz] of corners) parts.add(k.lattice, strut(at(sx * r0, y0, sz * r0), at(sx * r1, y1, sz * r1), w));
    // Cross bracing on each face.
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c];
      const [bx, bz] = corners[(c + 1) % 4];
      const steps = l === 2 ? 4 : 2;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ra = r0 + (r1 - r0) * t0;
        const rb = r0 + (r1 - r0) * t1;
        const ya = y0 + (y1 - y0) * t0;
        const yb = y0 + (y1 - y0) * t1;
        parts.add(k.lattice, strut(at(ax * ra, ya, az * ra), at(bx * rb, yb, bz * rb), 0.5));
        parts.add(k.lattice, strut(at(bx * ra, ya, bz * ra), at(ax * rb, yb, az * rb), 0.5));
      }
    }
  }
  // The arches between the legs at the foot.
  for (let c = 0; c < 4; c++) {
    const arch = new THREE.TorusGeometry(e.base / 2 - 6, 0.9, 6, 20, Math.PI).translate(0, 4, 0);
    const m = new THREE.Matrix4().makeRotationY((c * Math.PI) / 2).setPosition(x0, 0, z0);
    parts.add(k.lattice, arch.translate(0, 0, e.base / 2 - 4), m);
  }
  // Platforms, their lit rims, and the top.
  parts.add(k.lattice, box(38, 3, 38, x0, e.first, z0));
  parts.add(k.gold, box(38.6, 0.5, 38.6, x0, e.first + 3, z0));
  parts.add(k.lattice, box(20, 2.5, 20, x0, e.second, z0));
  parts.add(k.gold, box(20.6, 0.5, 20.6, x0, e.second + 2.5, z0));
  parts.add(k.lattice, box(6, 5, 6, x0, e.third, z0));
  parts.add(k.gold, box(6.4, 0.5, 6.4, x0, e.third + 5, z0));
  parts.add(k.steel, new THREE.CylinderGeometry(0.3, 0.9, e.height - e.third - 5, 6).translate(x0, e.third + 5 + (e.height - e.third - 5) / 2, z0));
  parts.add(k.beacon, box(1.2, 1.2, 1.2, x0, e.height - 0.6, z0));
}

/** Paris, with the Eiffel Tower as its own named group so the tests can measure it. */
function paris(parts: Parts): THREE.Object3D {
  const k = materials();
  const tower = new Parts();
  // The hotel behind, with a blue mansard roof in the Paris style. Heights ours.
  parts.add(k.cream, slab(64, 100, 15, 0, 0, -38));
  parts.add(k.roofBlue, box(64, 6, 15, 0, 100, -38));
  parts.add(k.stone, box(64, 12, 8, 0, 0, -27));
  // The Montgolfier balloon sign, clear of the tower's legs.
  const bx = 33;
  const bz = -18;
  parts.add(k.steel, box(3, 14, 3, bx, 0, bz));
  parts.add(k.roofBlue, new THREE.SphereGeometry(7, 16, 12).scale(1, 1.15, 1).translate(bx, 22, bz));
  parts.add(k.gold, new THREE.TorusGeometry(7.05, 0.3, 6, 24).rotateX(Math.PI / 2).translate(bx, 22, bz));
  parts.add(k.pink, new THREE.TorusGeometry(5.6, 0.3, 6, 24).rotateX(Math.PI / 2).translate(bx, 27, bz));
  eiffelTower(tower, 0, 8);
  return tower.meshes('eiffel-tower');
}

function venetian(parts: Parts): void {
  const k = materials();
  const v = VENETIAN;
  // The hotel: a wide slab with wings, red-roofed, and the Doge's Palace front.
  parts.add(k.cream, slab(62, v.height, 15, 0, 0, -22));
  parts.add(k.cream, slab(15, v.height - 15, 30, -24, 0, -2));
  parts.add(k.cream, slab(15, v.height - 25, 30, 24, 0, -2));
  parts.add(k.roofRed, box(62.4, 3, 15.4, 0, v.height, -22));
  parts.add(k.brick, box(42, 16, 12, -4, 0, 16));
  for (let n = 0; n < 10; n++) parts.add(k.warm, box(2, 4, 0.3, -22 + n * 4, 3, 22.1));
  // The campanile, as at St Mark's: brick shaft, lit belfry, green pyramid, the gold angel.
  const cx = 24;
  const cz = 20;
  const shaft = v.campanile * 0.56;
  parts.add(k.brick, box(10, shaft, 10, cx, 0, cz));
  parts.add(k.stone, box(10.6, 10, 10.6, cx, shaft, cz));
  for (let f = 0; f < 4; f++) {
    const m = new THREE.Matrix4().makeRotationY((f * Math.PI) / 2).setPosition(cx, 0, cz);
    for (const x of [-2.6, 0, 2.6]) parts.add(k.warm, box(1.6, 6, 0.2, x, shaft + 2, 5.35), m.clone());
  }
  parts.add(k.brick, box(8.4, 7, 8.4, cx, shaft + 10, cz));
  parts.add(k.copper, new THREE.ConeGeometry(6, v.campanile - shaft - 19, 4).rotateY(Math.PI / 4).translate(cx, shaft + 17 + (v.campanile - shaft - 19) / 2, cz));
  parts.add(k.gold, new THREE.SphereGeometry(0.9, 8, 6).translate(cx, v.campanile - 1.4, cz));
}

function sphere(parts: Parts): void {
  const k = materials();
  const r = SPHERE.width / 2;
  const theta = sphereTheta();
  parts.add(k.sphere, new THREE.SphereGeometry(r, 72, 40, 0, Math.PI * 2, 0, theta).translate(0, SPHERE.height - r, 0));
  // The plinth it sits in, with a lit ring.
  const foot = r * Math.sin(theta);
  parts.add(k.deck, new THREE.CylinderGeometry(foot + 2, foot + 4, 3, 48).translate(0, 1.5, 0));
  parts.add(k.cyan, new THREE.TorusGeometry(foot + 2.2, 0.35, 6, 64).rotateX(Math.PI / 2).translate(0, 3, 0));
}

function wynn(parts: Parts): void {
  const k = materials();
  // The bronze curve, concave toward the Strip, stepping down at its ends.
  const R = 80;
  for (let s = -4; s <= 4; s++) {
    const a = s * 0.1;
    const h = WYNN.height - Math.abs(s) * 6;
    const m = new THREE.Matrix4().makeRotationY(-a).setPosition(R * Math.sin(a), 0, 60 - R * Math.cos(a));
    parts.add(k.bronzeGlass, slab(8.2, h, 15, 0, 0, 0), m.clone());
    if (Math.abs(s) < 3) parts.add(k.gold, box(8.2, 0.6, 0.4, 0, h - 3, 7.6), m.clone());
  }
  parts.add(k.stone, box(60, 10, 14, 0, 0, 2));
  // The mountain with its waterfall in front, green and lit.
  parts.add(k.frond, new THREE.ConeGeometry(10, 18, 7).translate(-18, 9, 10));
  parts.add(k.jet, box(3, 14, 0.4, -18, 1, 16.5));

}

function stratosphere(parts: Parts): void {
  const k = materials();
  const s = STRATOSPHERE;
  // Three tapering legs round a core, up to the pod.
  parts.add(k.concrete, new THREE.CylinderGeometry(5.5, 8, s.podBottom, 16).translate(0, s.podBottom / 2, 0));
  for (let l = 0; l < 3; l++) {
    const turn = new THREE.Matrix4().makeRotationY((l * Math.PI * 2) / 3);
    const leg = new THREE.BoxGeometry(4, s.podBottom, 18, 1, 12, 1).translate(0, s.podBottom / 2, 9);
    const pos = leg.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / s.podBottom;
      pos.setZ(i, pos.getZ(i) * (1 - 0.62 * t));
    }
    leg.computeVertexNormals();
    parts.add(k.concrete, leg, turn);
  }
  // The pod: stacked rings, the window band lit, a pink neon ring underneath.
  const b = s.podBottom;
  parts.add(k.concrete, new THREE.CylinderGeometry(s.podRadius - 4, 9, 10, 24).translate(0, b + 5, 0));
  parts.add(k.concrete, new THREE.CylinderGeometry(s.podRadius, s.podRadius - 4, 8, 24).translate(0, b + 14, 0));
  parts.add(k.warm, new THREE.CylinderGeometry(s.podRadius + 0.1, s.podRadius + 0.1, 3.5, 24, 1, true).translate(0, b + 20, 0));
  parts.add(k.concrete, new THREE.CylinderGeometry(s.podRadius - 3, s.podRadius, 6, 24).translate(0, b + 24.5, 0));
  parts.add(k.warm, new THREE.CylinderGeometry(s.podRadius - 2.9, s.podRadius - 2.9, 2.5, 24, 1, true).translate(0, b + 29, 0));
  parts.add(k.concrete, new THREE.CylinderGeometry(s.podRadius - 9, s.podRadius - 3, 10, 24).translate(0, b + 30.5, 0));
  parts.add(k.pink, new THREE.TorusGeometry(s.podRadius - 4.2, 0.45, 6, 48).rotateX(Math.PI / 2).translate(0, b + 0.5, 0));
  parts.add(k.pink, new THREE.TorusGeometry(s.podRadius + 0.3, 0.4, 6, 48).rotateX(Math.PI / 2).translate(0, b + 18, 0));
  // The mast, with the Big Shot ride frame, and its beacons.
  const mastFoot = s.podTop;
  parts.add(k.steel, new THREE.CylinderGeometry(1, 2.6, s.height - mastFoot, 8).translate(0, mastFoot + (s.height - mastFoot) / 2, 0));
  parts.add(k.steel, new THREE.CylinderGeometry(3.4, 3.4, 40, 6, 1, true).translate(0, mastFoot + 20, 0));
  for (const y of [mastFoot + 40, s.height - 18, s.height]) parts.add(k.beacon, box(1.6, 1.6, 1.6, 0, y - 0.8, 0));
  // The casino podium at its foot, with a marquee.
  parts.add(k.cream, slab(40, 14, 26, 0, 0, 12));
  parts.add(k.red, box(26, 3, 0.4, 0, 14.5, 25.3));
}

const LANDMARKS: Record<SiteName, Landmark> = {
  'mandalay-bay': {
    pad: [80, 76, 0, 4],
    palms: [
      [-34, 36],
      [-20, 36],
      [20, 36],
      [34, 36],
    ],
    build: mandalayBay,
  },
  luxor: {
    pad: [LUXOR.base + 8, LUXOR.base + 14, 0, 3],
    palms: [
      [-30, 61],
      [-14, 61],
      [14, 61],
    ],
    build: luxor,
  },
  excalibur: {
    pad: [60, 60, 0, 0],
    palms: [
      [-26, 26],
      [26, 26],
    ],
    build: excalibur,
  },
  'new-york-new-york': {
    pad: [60, 64, 0, 0],
    palms: [[-26, 29]],
    build: newYorkNewYork,
  },
  'mgm-grand': {
    pad: [86, 96, 0, 0],
    palms: [
      [-12, 44],
      [12, 44],
      [-34, 34],
      [34, 34],
    ],
    build: mgmGrand,
  },
  bellagio: {
    pad: [76, 72, 0, 0],
    palms: [
      [-36, 32],
      [36, 32],
    ],
    build: bellagio,
  },
  'caesars-palace': {
    pad: [70, 68, 0, 3],
    palms: [
      [-32, 34],
      [20, 34],
      [32, 30],
    ],
    build: caesarsPalace,
  },
  paris: {
    pad: [80, 90, 0, -4],
    palms: [
      [-36, 38],
      [36, 38],
    ],
    build: paris,
  },
  venetian: {
    pad: [72, 66, 0, 1],
    palms: [
      [-32, 30],
      [10, 30],
    ],
    build: venetian,
  },
  sphere: {
    pad: [168, 168, 0, 0],
    palms: [
      [-78, 78],
      [78, 78],
      [0, 82],
    ],
    build: sphere,
  },
  wynn: {
    pad: [80, 50, 0, -4],
    palms: [
      [-36, 18],
      [36, 18],
    ],
    build: wynn,
  },
  stratosphere: {
    pad: [56, 60, 0, 4],
    palms: [
      [-24, 30],
      [24, 30],
    ],
    build: stratosphere,
  },
};

// ---------------------------------------------------------------------------
// The casino skyline along both legs

export interface SkylineTower {
  x: number;
  z: number;
  y: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
  /** Radius of the pad's footprint, for clearance. */
  radius: number;
}

/** Keep the generic towers this far off the road edge and off the resorts. */
export const SKYLINE_CLEARANCE = 12;

/** Where the generic casino towers go: rows either side of the road, wherever there is room. */
export function skylineSites(track: Track): SkylineTower[] {
  // The resorts' footprints, as circles round their pads.
  const keep: Array<{ x: number; z: number; r: number }> = [];
  for (const name of Object.keys(SITES) as SiteName[]) {
    const s = siteOf(track, name);
    const [w, d, cx = 0, cz = 0] = LANDMARKS[name].pad;
    const c = Math.cos(s.yaw);
    const sn = Math.sin(s.yaw);
    keep.push({ x: s.x + cx * c + cz * sn, z: s.z - cx * sn + cz * c, r: Math.hypot(w, d) / 2 });
  }
  const w0 = welcomeSite(track);
  keep.push({ x: w0.x, z: w0.z, r: 20 });
  let seed = 97;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: SkylineTower[] = [];
  for (let i = 0; i < track.n; i += 11) {
    for (const off of [62, -62, 108, -108, 160, -160]) {
      const w = 22 + rnd() * 18;
      const d = 16 + rnd() * 12;
      const h = 40 + rnd() * 95;
      const across = { x: track.tz[i], z: -track.tx[i] };
      const x = track.x[i] + across.x * off + (rnd() - 0.5) * 20;
      const z = track.z[i] + across.z * off + (rnd() - 0.5) * 20;
      const radius = Math.hypot(w + 8, d + 8) / 2;
      if (nearestRoad(track, x, z).d - radius - TRACK_HALF_WIDTH < SKYLINE_CLEARANCE) continue;
      if (keep.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + radius + 6)) continue;
      if (out.some((t) => Math.hypot(t.x - x, t.z - z) < t.radius + radius + 8)) continue;
      out.push({ x, z, y: groundAt(track, x, z), yaw: faceRoad(track, x, z), w, d, h, radius });
    }
  }
  return out;
}

function placeSkyline(track: Track, palms: THREE.Vector3[]): THREE.Group {
  const k = materials();
  const parts = new Parts();
  const skins = [k.cream, k.white, k.goldGlass, k.blueGlass, k.bronzeGlass];
  const neons = [k.pink, k.cyan, k.gold, k.red, k.blue, k.green];
  skylineSites(track).forEach((t, n) => {
    const m = new THREE.Matrix4().makeRotationY(t.yaw).setPosition(t.x, t.y, t.z);
    const pw = t.w + 8;
    const pd = t.d + 8;
    parts.add(k.deck, box(pw, 2, pd, 0, -2, 0), m);
    parts.add(k.stripe, box(pw, 0.25, 0.4, 0, -1.2, pd / 2), m);
    parts.add(k.steel, new THREE.CylinderGeometry(1.8, 2.6, t.y - PYLON_FOOT, 10, 1, true).translate(0, -2 - (t.y - PYLON_FOOT) / 2, 0), m);
    const skin = skins[n % skins.length];
    const glow = neons[(n * 7) % neons.length];
    const accent = neons[(n * 5 + 2) % neons.length];
    parts.add(skin, slab(t.w, t.h, t.d, 0, 0, 0), m);
    // Setback crown, a neon band round the top and the name blade down the front.
    parts.add(skin, slab(t.w * 0.7, 10, t.d * 0.7, 0, t.h, 0), m);
    parts.add(glow, box(t.w + 0.4, 0.8, t.d + 0.4, 0, t.h - 2, 0), m);
    parts.add(accent, box(1.6, t.h * 0.45, 5, t.w / 2 - 3, t.h * 0.12, t.d / 2 + 1), m);
    // The podium marquee, and a lit sign on the roof of every other tower.
    parts.add(k.stone, box(t.w + 4, 9, 6, 0, 0, t.d / 2 + 2), m);
    parts.add(glow, box(t.w * 0.8, 2.6, 0.4, 0, 9.4, t.d / 2 + 4.2), m);
    if (n % 2 === 0) {
      parts.add(k.steel, box(t.w * 0.6, 1, 1, 0, t.h + 10, 0), m);
      parts.add(accent, box(t.w * 0.6, 6, 0.5, 0, t.h + 11, 0), m);
    }
    for (const sx of [-1, 1]) palms.push(new THREE.Vector3((sx * pw) / 2 - sx * 2.5, 0, pd / 2 - 2).applyMatrix4(m));
  });
  return parts.meshes('casino-skyline');
}

// ---------------------------------------------------------------------------
// Palms

function placePalms(points: THREE.Vector3[]): THREE.Group {
  const k = materials();
  const parts = new Parts();
  let seed = 5;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const p of points) {
    const h = 11 + rnd() * 6;
    const lean = new THREE.Vector3((rnd() - 0.5) * 2, h, (rnd() - 0.5) * 2);
    const top = p.clone().add(lean);
    parts.add(k.trunk, strut(p, top, 0.6));
    const spin = rnd() * Math.PI;
    for (let f = 0; f < 8; f++) {
      const frond = new THREE.BoxGeometry(1.1, 0.08, 5.2).translate(0, 0, 2.6).rotateX(0.45 + rnd() * 0.25).rotateY(spin + (f * Math.PI) / 4);
      parts.add(k.frond, frond.translate(top.x, top.y, top.z));
    }
    parts.add(k.warm, box(0.8, 0.3, 0.8, p.x, p.y, p.z));
  }
  return parts.meshes('palms');
}

// ---------------------------------------------------------------------------
// The Spring Mountains

/** Smooth value noise in [0, 1], from a fixed hash so every build is the same. */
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

/** Ridged noise: sharp crests where plain noise crosses its middle. */
function ridged(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (1 - Math.abs(noise(x * f, z * f) * 2 - 1)) ** 2;
    f *= 2.1;
    amp *= 0.5;
  }
  return sum;
}

/** A summit: x, z, height and how wide its flanks spread, in meters. */
type Summit = [number, number, number, number];

/**
 * A heightfield like Zurich's Alps: the highest summit wins at each point,
 * ridged noise cuts the flanks, the shading is baked into vertex colors from
 * a fixed moonlight direction, and the foot fades into the clouds.
 */
function terrain(width: number, depth: number, segX: number, segZ: number, summits: Summit[], snowLine: number, rockColor: number, snowColor: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ).rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const height = (x: number, z: number): number => {
    let h = 0;
    for (const [sx, sz, sh, w] of summits) {
      const r = Math.hypot((x - sx) / (w * 0.8), (z - sz) / w);
      h = Math.max(h, sh * Math.exp(-(r ** 1.3)));
    }
    return h * (1 - 0.3 + 0.6 * ridged(x / 260, z / 260, 5));
  };
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  // Moonlight from the east, over the city, so the faces you see are lit.
  const light = new THREE.Vector3(-0.7, 0.6, 0.3).normalize();
  const rock = new THREE.Color(rockColor);
  const snow = new THREE.Color(snowColor);
  const haze = new THREE.Color(COLORS.cloud);
  const colors: number[] = [];
  const c = new THREE.Color();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const lit = 0.3 + 0.7 * Math.max(0, n.dot(light));
    const line = snowLine + (noise(pos.getX(i) / 90, pos.getZ(i) / 90) - 0.5) * 70;
    const white = y > line && n.y > 0.5 ? Math.min(1, (y - line) / 25) : 0;
    c.copy(rock).lerp(snow, white).multiplyScalar(lit);
    c.lerp(haze, THREE.MathUtils.clamp(1 - (y - 20) / 140, 0, 1) * 0.85);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainMat ??= new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  return new THREE.Mesh(geo, terrainMat);
}
let terrainMat: THREE.MeshBasicMaterial | null = null;

/**
 * The Spring Mountains, the range west of the city with Mount Charleston
 * (3,633 m, Wikipedia) snow-capped in winter. Far closer and lower than the
 * real range, which is about 50 km away: the shapes and heights are ours.
 * West is +x on this map.
 */
function placeSpringMountains(track: Track): THREE.Group {
  const { xMax, zMin, zMax } = extents(track);
  const summits: Summit[] = [
    [-120, -2200, 360, 340],
    [60, -1700, 430, 360],
    [-80, -1150, 500, 380],
    [100, -600, 560, 400],
    // Charleston Peak, the highest, a little north of the middle.
    [0, -50, 640, 440],
    [-140, 450, 580, 400],
    [80, 950, 520, 380],
    [-60, 1450, 450, 360],
    [120, 1950, 380, 340],
    [-100, 2400, 320, 300],
    // Lower foothills toward the city.
    [-420, -900, 200, 360],
    [-450, 300, 220, 380],
    [-400, 1300, 180, 340],
  ];
  const range = terrain(1400, 5600, 70, 280, summits, 500, 0x4a3a46, 0xe4e8f4);
  range.name = 'spring-mountains-range';
  const g = new THREE.Group();
  g.name = 'spring-mountains';
  g.add(range);
  g.position.set(xMax + SPRING_DISTANCE, -110, (zMin + zMax) / 2);
  return g;
}

// ---------------------------------------------------------------------------

/** The landmarks of the Las Vegas circuit. */
export function buildVegas(track: Track): THREE.Group {
  const vegas = new THREE.Group();
  vegas.name = 'vegas';
  const palms: THREE.Vector3[] = [];

  const sign = welcomeSite(track);
  vegas.add(
    placeLandmark(
      'welcome-sign',
      sign,
      {
        pad: [18, 10, 0, 0],
        palms: [
          [-7.5, 3],
          [7.5, 3],
        ],
        build: buildWelcomeSign,
      },
      palms,
    ),
  );

  for (const name of Object.keys(SITES) as SiteName[]) vegas.add(placeLandmark(name, siteOf(track, name), LANDMARKS[name], palms));
  vegas.add(placeSkyline(track, palms), placePalms(palms), placeSpringMountains(track));
  return vegas;
}
