/** Seeded randomness and the daily circuit identity. */

/** FNV-1a 32-bit hash of a string. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast and identical in every JS engine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = [
  'Kestrel', 'Glass', 'Ion', 'Cobalt', 'Halcyon', 'Vesper', 'Static', 'Lumen',
  'Nadir', 'Ember', 'Quartz', 'Cinder', 'Orbit', 'Saffron', 'Basalt', 'Mistral',
  'Helix', 'Aurora', 'Graphite', 'Signal', 'Nimbus', 'Tidal', 'Obsidian', 'Zenith',
];
const SECOND = [
  'Loop', 'Ridge', 'Spiral', 'Harbor', 'Causeway', 'Reach', 'Switchback', 'Ring',
  'Narrows', 'Crown', 'Drift', 'Viaduct', 'Meridian', 'Fold', 'Hairpin', 'Gate',
];

/** The circuit epoch. Circuit #1 ran on this day. */
const EPOCH_MS = Date.UTC(2026, 9, 13);

export interface DailyCircuit {
  date: string; // YYYY-MM-DD (UTC)
  number: number;
  seed: number;
  name: string;
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === date;
}

export function circuitFor(date: string): DailyCircuit {
  const seed = hash32(`ghostline:${date}`);
  const pick = rng(seed ^ 0x9e3779b9);
  const name = `${FIRST[Math.floor(pick() * FIRST.length)]} ${SECOND[Math.floor(pick() * SECOND.length)]}`;
  const number = Math.round((Date.parse(`${date}T00:00:00Z`) - EPOCH_MS) / 86_400_000) + 1;
  return { date, number, seed, name };
}

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}
