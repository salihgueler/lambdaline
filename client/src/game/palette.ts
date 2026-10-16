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

// Hue bands other ghosts may use, in degrees: green through blue, and pink.
// They skip the player's orange, the boost-pad yellow, and the violets and
// purples so no other ghost can be mistaken for your own lavender one.
const HUE_BANDS: Array<[number, number]> = [
  [70, 235],
  [320, 350],
];
const HUE_SPAN = HUE_BANDS.reduce((n, [a, b]) => n + (b - a), 0);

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
 * A random color per ghost, picked fresh every time a set of ghosts is built.
 * Ghosts in the same set are spread around the hue wheel so no two share a
 * color. `random` is injectable for tests.
 */
export function ghostColors(ghosts: Array<{ self?: boolean }>, random: () => number = Math.random): number[] {
  // Evenly spaced slots along the allowed hues, turned by a random amount and
  // handed out in random order. Even spacing keeps a full board of 10 others
  // about 20 degrees apart; the randomness makes every race look different.
  const others = ghosts.filter((g) => !g.self).length;
  const step = HUE_SPAN / Math.max(others, 1);
  const offset = random() * HUE_SPAN;
  const slots = Array.from({ length: others }, (_, k) => offset + k * step);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  let next = 0;
  return ghosts.map((g) => (g.self ? SELF_GHOST : hsl(hueAt(slots[next++]), 1, 0.68)));
}

export const cssHex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
