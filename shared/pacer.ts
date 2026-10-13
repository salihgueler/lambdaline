/**
 * The Pacer: a simple autopilot that drives the daily circuit so there is
 * always a ghost to chase, even before anyone has raced. It is also a test
 * fixture: every generated track must be finishable by it.
 */
import { dcos, dsin } from './dmath.ts';
import { INPUT_DOWN, INPUT_LEFT, INPUT_RIGHT, INPUT_UP, MAX_TICKS, initialState, step, type CarState } from './sim.ts';
import type { Track } from './track.ts';

/** One tick of autopilot: look ahead, aim a little inside the bend, pick a safe speed. */
export function pacerInput(track: Track, s: CarState, skill = 1): number {
  const n = track.n;
  const look = 5 + Math.floor((Math.max(s.speed, 0) * 0.45) / 2);
  const ti = (s.idx + look) % n;
  const inside = -track.k[ti] * 120;
  const off = inside > 5 ? 5 : inside < -5 ? -5 : inside;
  const tx = track.x[ti] - track.nx[ti] * off - s.x;
  const tz = track.z[ti] - track.nz[ti] * off - s.z;
  const hx = dsin(s.heading);
  const hz = dcos(s.heading);
  const len = Math.sqrt(tx * tx + tz * tz) || 1;
  // cross > 0 means the target is to the left (heading increases to the left).
  const cross = (hz * tx - hx * tz) / len;
  const dot = (hx * tx + hz * tz) / len;

  // Look further ahead for the sharpest bend to pick a safe speed.
  let maxK = 0;
  const far = 10 + Math.floor(s.speed * 0.7);
  for (let j = 0; j < far; j += 2) {
    const kk = Math.abs(track.k[(s.idx + j) % n]);
    if (kk > maxK) maxK = kk;
  }
  const safe = (Math.sqrt(36 / (maxK + 0.0006)) + 4) * skill;

  let input = 0;
  if (cross > 0.04) input |= INPUT_LEFT;
  else if (cross < -0.04) input |= INPUT_RIGHT;
  if (dot < 0.2) input |= INPUT_DOWN;
  else if (s.speed > safe + 6) input |= INPUT_DOWN;
  else if (s.speed < safe) input |= INPUT_UP;
  return input;
}

export function pacerInputs(track: Track, skill = 1): Uint8Array {
  const s = initialState(track);
  const out: number[] = [];
  while (!s.finished && out.length < MAX_TICKS) {
    const input = pacerInput(track, s, skill);
    out.push(input);
    step(track, s, input);
  }
  return Uint8Array.from(out);
}
