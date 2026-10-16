/** Palette shared by the 3D world and the CSS. Keep in sync with styles.css. */
export const COLORS = {
  ink: 0x05070d,
  night: 0x0a0f1e,
  horizon: 0x2b1838,
  dusk: 0x55305c,
  signal: 0xff6a2b, // player
  signalHot: 0xffb347,
  ghost: 0x7df9ff,
  ghostDeep: 0x2fb7ff,
  rail: 0x9fe8ff,
  deck: 0x0c0f16,
  boost: 0xffd23f,
  cloud: 0x1b1533,
};

export const CSS = {
  signal: '#ff6a2b',
  ghost: '#7df9ff',
  boost: '#ffd23f',
};

/** Your own ghost keeps one fixed color so you can always spot it. */
export const SELF_GHOST = 0xc8a6ff;

// Hue bands other ghosts may use, in degrees. They skip the player's orange,
// the boost-pad yellow and your own ghost's lavender.
const HUE_BANDS: Array<[number, number]> = [
  [70, 250],
  [290, 345],
];
const HUE_SPAN = HUE_BANDS.reduce((n, [a, b]) => n + (b - a), 0);
const MIN_GAP = 18;

function hash(text: string): number {
  // FNV-1a: cheap and stable, so a driver keeps their color across races.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** HSL (degrees, 0-1, 0-1) to a 0xRRGGBB number, without pulling three.js into the UI bundle. */
function hsl(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

function hueAt(pos: number): number {
  let p = ((pos % HUE_SPAN) + HUE_SPAN) % HUE_SPAN;
  for (const [a, b] of HUE_BANDS) {
    if (p < b - a) return a + p;
    p -= b - a;
  }
  return HUE_BANDS[0][0];
}

/**
 * A color per ghost id. The color comes from a hash of the id, so it looks random
 * but stays the same for a driver. Ghosts in the same race are pushed apart so no
 * two share a color.
 */
export function ghostColors(ghosts: Array<{ id: string; self?: boolean }>): number[] {
  const used: number[] = [];
  return ghosts.map((g) => {
    if (g.self) return SELF_GHOST;
    let pos = hash(g.id) % HUE_SPAN;
    for (let tries = 0; tries < 24; tries++) {
      const hue = hueAt(pos);
      if (used.every((u) => Math.min(Math.abs(u - hue), 360 - Math.abs(u - hue)) >= MIN_GAP)) break;
      pos += 137.5; // golden angle: the next free spot is far from the last one
    }
    const hue = hueAt(pos);
    used.push(hue);
    return hsl(hue, 1, 0.68);
  });
}

export const cssHex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
