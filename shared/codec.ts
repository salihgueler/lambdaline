/**
 * Input log codec. Each tick is one byte (5 input bits); runs of the same byte
 * are stored as [value, count] pairs and base64url encoded. The Pacer, whose
 * steering flips almost every tick, is close to the worst case at about
 * 4 KB for a 75-second run; steadier driving packs smaller.
 */
import { INPUT_MASK, MAX_TICKS } from './sim.ts';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REV = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) REV[B64.charCodeAt(i)] = i;

function toBase64Url(bytes: Uint8Array): string {
  // Collect the characters and join once. Building the string with += leaves
  // V8 a rope of thousands of tiny pieces, about 25 times the string's size,
  // and a store that keeps the string keeps the whole rope.
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out.push(B64[(n >> 18) & 63], B64[(n >> 12) & 63]);
    if (i + 1 < bytes.length) out.push(B64[(n >> 6) & 63]);
    if (i + 2 < bytes.length) out.push(B64[n & 63]);
  }
  return out.join('');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const v = [0, 0, 0, 0];
    const len = Math.min(4, text.length - i);
    for (let j = 0; j < len; j++) {
      const code = text.charCodeAt(i + j);
      const r = code < 128 ? REV[code] : -1;
      if (r < 0) return null;
      v[j] = r;
    }
    const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    out[o++] = (n >> 16) & 255;
    if (len > 2) out[o++] = (n >> 8) & 255;
    if (len > 3) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

export function encodeInputs(inputs: ArrayLike<number>): string {
  const pairs: number[] = [];
  let i = 0;
  while (i < inputs.length) {
    const v = inputs[i] & INPUT_MASK;
    let run = 1;
    while (i + run < inputs.length && (inputs[i + run] & INPUT_MASK) === v && run < 255) run++;
    pairs.push(v, run);
    i += run;
  }
  return toBase64Url(Uint8Array.from(pairs));
}

/** Returns null for anything malformed, oversized or with unknown input bits. */
export function decodeInputs(text: string): Uint8Array | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > 40_000) return null;
  const bytes = fromBase64Url(text);
  if (!bytes || bytes.length % 2 !== 0) return null;
  let total = 0;
  for (let i = 1; i < bytes.length; i += 2) {
    if (bytes[i] === 0) return null;
    total += bytes[i];
  }
  if (total > MAX_TICKS) return null;
  const out = new Uint8Array(total);
  let o = 0;
  for (let i = 0; i < bytes.length; i += 2) {
    const v = bytes[i];
    if (v > INPUT_MASK) return null;
    out.fill(v, o, o + bytes[i + 1]);
    o += bytes[i + 1];
  }
  return out;
}
