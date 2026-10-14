/**
 * Procedural circuit generation. Pure and deterministic: the browser and the
 * Lambda Web Function build the identical track from the same seed.
 */
import { TAU, dcos, dsin, datan2 } from './dmath.ts';
import { rng } from './seed.ts';

export const TRACK_HALF_WIDTH = 9; // meters, so the road is 18 m wide
export const SAMPLE_SPACING = 2; // meters between centerline samples
export const LAPS = 3;

export interface BoostPad {
  /** Arc-length position of the pad start and end (meters). */
  s0: number;
  s1: number;
  /** Lateral center of the pad (meters, + is left). */
  lateral: number;
  halfWidth: number;
}

export interface Track {
  seed: number;
  /** Number of centerline samples (the loop closes from n-1 back to 0). */
  n: number;
  length: number;
  x: Float64Array;
  z: Float64Array;
  /** Elevation, visual only. */
  y: Float64Array;
  /** Unit tangent. */
  tx: Float64Array;
  tz: Float64Array;
  /** Unit left normal. */
  nx: Float64Array;
  nz: Float64Array;
  /** Arc length at each sample. */
  s: Float64Array;
  /** Signed curvature (1/m), positive turns left. Visual banking and pad placement. */
  k: Float64Array;
  pads: BoostPad[];
  /** Number of generation attempts it took to find a valid layout. */
  attempts: number;
}

export interface Pt {
  x: number;
  z: number;
}

function catmullRom(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    z: 0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

function controlPoints(next: () => number): Pt[] {
  const count = 9 + Math.floor(next() * 5); // 9-13 corners
  const base = 230;
  const pts: Pt[] = [];
  for (let i = 0; i < count; i++) {
    const a = (TAU * i) / count + (next() - 0.5) * (TAU / count) * 0.55;
    // Occasional deep pinches make hairpins; most points stay near the rim.
    const pinch = next() < 0.28 ? 0.42 + next() * 0.2 : 0.72 + next() * 0.28;
    const r = base * pinch;
    pts.push({ x: dcos(a) * r, z: dsin(a) * r });
  }
  return pts;
}

/** Dense spline, then resample by arc length so samples are evenly spaced. */
function buildCenterline(ctrl: Pt[]): Pt[] {
  const dense: Pt[] = [];
  const m = ctrl.length;
  const steps = 60;
  for (let i = 0; i < m; i++) {
    const p0 = ctrl[(i - 1 + m) % m];
    const p1 = ctrl[i];
    const p2 = ctrl[(i + 1) % m];
    const p3 = ctrl[(i + 2) % m];
    for (let j = 0; j < steps; j++) dense.push(catmullRom(p0, p1, p2, p3, j / steps));
  }
  const cum: number[] = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z)));
  }
  const total = cum[dense.length];
  const n = Math.floor(total / SAMPLE_SPACING);
  const out: Pt[] = [];
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const target = (i * total) / n;
    while (cum[seg + 1] < target) seg++;
    const a = dense[seg];
    const b = dense[(seg + 1) % dense.length];
    const t = (target - cum[seg]) / (cum[seg + 1] - cum[seg]);
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
}

function isValidLayout(pts: Pt[], k: Float64Array): boolean {
  const n = pts.length;
  // Tightest corner must still be drivable: radius >= 16 m.
  for (let i = 0; i < n; i++) if (Math.abs(k[i]) > 1 / 16) return false;
  // Non-neighboring parts of the road must not overlap (road width + margin).
  const minGap = TRACK_HALF_WIDTH * 2 + 14;
  const skip = Math.ceil((minGap * 3.5) / SAMPLE_SPACING);
  for (let i = 0; i < n; i += 2) {
    for (let j = i + skip; j < n; j += 2) {
      if (n - (j - i) < skip) continue;
      const dx = pts[i].x - pts[j].x;
      const dz = pts[i].z - pts[j].z;
      if (dx * dx + dz * dz < minGap * minGap) return false;
    }
  }
  return true;
}

/** Tangents and signed curvature of an evenly sampled closed centerline. */
function frame(pts: Pt[]): { tx: Float64Array; tz: Float64Array; k: Float64Array } {
  const n = pts.length;
  const tx = new Float64Array(n);
  const tz = new Float64Array(n);
  const k = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    tx[i] = dx / len;
    tz[i] = dz / len;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const h = (i - 1 + n) % n;
    // Signed turn between neighbors over 2 samples; positive when the road bends left.
    const cross = tx[h] * tz[j] - tz[h] * tx[j];
    const dot = tx[h] * tx[j] + tz[h] * tz[j];
    k[i] = -datan2(cross, dot) / (2 * SAMPLE_SPACING);
  }
  return { tx, tz, k };
}

/** A random circuit from a seed. Retries until the layout is drivable. */
export function generateTrack(seed: number): Track {
  let attempts = 0;
  for (;;) {
    attempts++;
    const next = rng((seed + Math.imul(attempts, 0x2545f491)) >>> 0);
    const pts = buildCenterline(controlPoints(next));
    const { tx, tz, k } = frame(pts);
    if (!isValidLayout(pts, k) && attempts < 400) continue;
    return finishTrack(seed, pts, tx, tz, k, next, attempts);
  }
}

/**
 * A circuit that traces a drawn outline: a closed polygon whose corners are
 * rounded with the given radii (meters). The start line sits `startFrac` of
 * the way along edge `startEdge`, so the grid is always on a straight.
 * Throws if the outline is not drivable, which the tests catch.
 */
export function shapedTrack(seed: number, outline: Pt[], radii: number[], startEdge: number, startFrac: number): Track {
  const m = outline.length;
  const arcs = outline.map((_, i) => fillet(outline, radii, i));
  const dense: Pt[] = [];
  let startAt = -1;
  for (let i = 0; i < m; i++) {
    // The arc around corner i, then the straight to the next corner, every 4 m.
    dense.push(...arcs[i]);
    const b = arcs[i][arcs[i].length - 1];
    const c = arcs[(i + 1) % m][0];
    const dx = c.x - b.x;
    const dz = c.z - b.z;
    const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / 4));
    for (let j = 1; j < steps; j++) {
      if (i === startEdge && startAt < 0 && j / steps >= startFrac) startAt = dense.length;
      dense.push({ x: b.x + (dx * j) / steps, z: b.z + (dz * j) / steps });
    }
  }
  if (startAt < 0) throw new Error('start edge too short');
  // Rotate so the first sample is the start line.
  const rotated = [...dense.slice(startAt), ...dense.slice(0, startAt)];
  const pts = resample(rotated);
  const { tx, tz, k } = frame(pts);
  if (!isValidLayout(pts, k)) throw new Error(`outline for seed ${seed} is not drivable`);
  return finishTrack(seed, pts, tx, tz, k, rng(seed), 1);
}

/** Points of the rounded corner at outline vertex i, entry to exit. */
function fillet(outline: Pt[], radii: number[], i: number): Pt[] {
  const m = outline.length;
  const p = outline[i];
  const prev = outline[(i - 1 + m) % m];
  const next = outline[(i + 1) % m];
  const ux = p.x - prev.x;
  const uz = p.z - prev.z;
  const ul = Math.sqrt(ux * ux + uz * uz);
  const vx = next.x - p.x;
  const vz = next.z - p.z;
  const vl = Math.sqrt(vx * vx + vz * vz);
  const turn = datan2((ux / ul) * (vz / vl) - (uz / ul) * (vx / vl), (ux / ul) * (vx / vl) + (uz / ul) * (vz / vl));
  const half = Math.abs(turn) / 2;
  // Tangent length, capped so two corners never claim more than an edge.
  let r = radii[i];
  let t = (r * dsin(half)) / dcos(half);
  const cap = Math.min(ul, vl) * 0.48;
  if (t > cap) {
    t = cap;
    r = (t * dcos(half)) / dsin(half);
  }
  const ax = p.x - (ux / ul) * t;
  const az = p.z - (uz / ul) * t;
  const sign = turn > 0 ? 1 : -1;
  // Center sits r away from the entry point, on the inside of the turn.
  const cx = ax - sign * (uz / ul) * r;
  const cz = az + sign * (ux / ul) * r;
  const a0 = datan2(az - cz, ax - cx);
  const segs = Math.max(2, Math.ceil((Math.abs(turn) * r) / 3));
  const arc: Pt[] = [];
  for (let j = 0; j <= segs; j++) {
    const a = a0 + (turn * j) / segs;
    arc.push({ x: cx + dcos(a) * r, z: cz + dsin(a) * r });
  }
  return arc;
}

/** Resample a dense closed polyline to SAMPLE_SPACING by arc length. */
function resample(dense: Pt[]): Pt[] {
  const cum: number[] = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z)));
  }
  const total = cum[dense.length];
  const n = Math.floor(total / SAMPLE_SPACING);
  const out: Pt[] = [];
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const target = (i * total) / n;
    while (cum[seg + 1] < target) seg++;
    const a = dense[seg];
    const b = dense[(seg + 1) % dense.length];
    const t = (target - cum[seg]) / (cum[seg + 1] - cum[seg]);
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
}

function finishTrack(seed: number, pts: Pt[], tx: Float64Array, tz: Float64Array, k: Float64Array, next: () => number, attempts: number): Track {
  const n = pts.length;
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const y = new Float64Array(n);
  const nx = new Float64Array(n);
  const nz = new Float64Array(n);
  const s = new Float64Array(n);
  // Left normal in a right-handed, y-up world where heading 0 points +z.
  for (let i = 0; i < n; i++) {
    x[i] = pts[i].x;
    z[i] = pts[i].z;
    nx[i] = tz[i];
    nz[i] = -tx[i];
    s[i] = i * SAMPLE_SPACING;
  }
  let length = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    length += Math.sqrt((x[j] - x[i]) * (x[j] - x[i]) + (z[j] - z[i]) * (z[j] - z[i]));
    if (j !== 0) s[j] = length;
  }

  // Rolling elevation: a few slow waves around the loop.
  const ph1 = next() * TAU;
  const ph2 = next() * TAU;
  const ph3 = next() * TAU;
  const a1 = 6 + next() * 8;
  const a2 = 3 + next() * 5;
  const a3 = 1 + next() * 2;
  for (let i = 0; i < n; i++) {
    const u = (TAU * s[i]) / length;
    y[i] = a1 * dsin(u + ph1) + a2 * dsin(2 * u + ph2) + a3 * dsin(5 * u + ph3);
  }

  const pads = placePads(n, s, k, length, next);
  return { seed, n, length, x, y, z, tx, tz, nx, nz, s, k, pads, attempts };
}

/** Boost pads go on straights, never in the first 80 m. */
function placePads(n: number, s: Float64Array, k: Float64Array, length: number, next: () => number): BoostPad[] {
  const pads: BoostPad[] = [];
  const want = 3 + Math.floor(next() * 3);
  const window = 14; // samples that must stay straight around the pad
  const candidates: number[] = [];
  for (let i = 40; i < n - window; i++) {
    let straight = true;
    for (let j = -window; j <= window; j++) {
      if (Math.abs(k[(i + j + n) % n]) > 0.012) {
        straight = false;
        break;
      }
    }
    if (straight) candidates.push(i);
  }
  for (let tries = 0; tries < 60 && pads.length < want && candidates.length > 0; tries++) {
    const i = candidates[Math.floor(next() * candidates.length)];
    const s0 = s[i];
    if (pads.some((p) => Math.abs(p.s0 - s0) < length / (want + 2))) continue;
    const lateral = (next() - 0.5) * TRACK_HALF_WIDTH * 0.9;
    pads.push({ s0, s1: s0 + 10, lateral, halfWidth: 2.6 });
  }
  pads.sort((a, b) => a.s0 - b.s0);
  return pads;
}
