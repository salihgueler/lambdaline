/**
 * The deterministic race simulation.
 *
 * One tick is 1/60 s. A run is nothing more than the input byte for every
 * tick, so a ghost is a few hundred bytes and the server can replay any
 * submitted run tick by tick to get the official time. The client never
 * reports a time; the server measures it.
 */
import { clamp, dcos, dsin, wrapAngle } from './dmath.ts';
import { LAPS, TRACK_HALF_WIDTH, type Track } from './track.ts';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** Hard cap on a run: 6 minutes. */
export const MAX_TICKS = TICK_RATE * 60 * 6;

export const INPUT_UP = 1;
export const INPUT_DOWN = 2;
export const INPUT_LEFT = 4;
export const INPUT_RIGHT = 8;
export const INPUT_DRIFT = 16;
export const INPUT_MASK = 31;

/**
 * Physics version. Runs only replay correctly against the physics they were
 * driven with, so every change to step() bumps this and starts fresh boards.
 * v1: digital steering, the car always moved where its nose pointed.
 * v2: steering ramps like a wheel, and grip pulls the direction of travel
 *     toward the nose, so the car carries momentum and slides in a drift.
 */
export const SIM_VERSION = 2;

const CAR_RADIUS = 1.3;
const MAX_SPEED = 66; // m/s, about 238 km/h
const BOOST_SPEED = 92;
const ACCEL = 34;
const BRAKE = 70;
const REVERSE_SPEED = -12;
const COAST_DRAG = 0.55;
const TURN_RATE = 2.15; // rad/s at low speed
const DRIFT_TURN = 1.55; // multiplier while drifting
const DRIFT_MIN_SPEED = 24;
const PAD_BOOST_TICKS = 72;
/** Drift boost tiers in ticks of drifting: 0.6 s, 1.3 s, 2.1 s. */
const DRIFT_TIERS = [36, 78, 126];
const DRIFT_TIER_BOOST = [30, 54, 84];
const START_OFFSET = 8; // meters behind the line
/** Steering wheel speed, in full-lock per second: turning in, and letting go. */
const STEER_IN = 5.2;
const STEER_OUT = 8.5;
/** How fast the direction of travel catches up with the nose (1/s). */
const GRIP_LOW_SPEED = 11;
const GRIP_HIGH_SPEED = 6.5;
const GRIP_DRIFT = 3.4;
/** Largest angle between nose and travel before the car stops rotating further. */
const MAX_SLIP = 0.42;
const MAX_SLIP_DRIFT = 0.72;
/** Speed lost to sideways tire scrub, per second, per unit of sin(slip). */
const SCRUB = 0.35;

export interface CarState {
  x: number;
  z: number;
  /** Direction of travel. */
  heading: number;
  /** Where the nose points. heading chases it at the rate grip allows. */
  yaw: number;
  /** Steering position, -1 (full right) to 1 (full left). Ramps toward the input. */
  steerPos: number;
  speed: number;
  /** Angle from the direction of travel to the nose (yaw - heading). */
  slip: number;
  /** Nearest centerline segment. */
  idx: number;
  lateral: number;
  /** Arc length along the lap (0..length). */
  along: number;
  /** Total progress in meters since the start line, can be negative before it. */
  progress: number;
  lap: number;
  boostTicks: number;
  driftTicks: number;
  driftDir: number;
  drifting: boolean;
  /** Ticks since the last wall contact (0 = touching now). */
  wallTicks: number;
  padTicks: number;
  finished: boolean;
  finishTick: number;
  /** Tick at which each lap was completed. */
  lapTicks: number[];
  tick: number;
}

export function initialState(track: Track): CarState {
  // Start START_OFFSET meters behind sample 0, facing along the road.
  const i = 0;
  const x = track.x[i] - track.tx[i] * START_OFFSET;
  const z = track.z[i] - track.tz[i] * START_OFFSET;
  // heading: direction (sin h, cos h) == tangent
  const heading = headingOf(track.tx[i], track.tz[i]);
  const s: CarState = {
    x,
    z,
    heading,
    yaw: heading,
    steerPos: 0,
    speed: 0,
    slip: 0,
    idx: track.n - 1,
    lateral: 0,
    along: 0,
    progress: -START_OFFSET,
    lap: 0,
    boostTicks: 0,
    driftTicks: 0,
    driftDir: 0,
    drifting: false,
    wallTicks: 999,
    padTicks: 0,
    finished: false,
    finishTick: -1,
    lapTicks: [],
    tick: 0,
  };
  locate(track, s, 40);
  s.progress = -START_OFFSET;
  return s;
}

/** Heading angle from a unit direction, using a deterministic search-free formula. */
function headingOf(dx: number, dz: number): number {
  // Only used once per run, so a short Newton refinement on dsin/dcos is fine.
  let h = dx >= 0 ? (dz >= 0 ? 0.5 : 2.5) : dz >= 0 ? -0.5 : -2.5;
  for (let it = 0; it < 40; it++) {
    // Minimize angle error: e = cross(dir(h), target)
    const sx = dsin(h);
    const cz = dcos(h);
    const err = sx * dz - cz * dx; // sin(h - target)
    h = wrapAngle(h - err);
  }
  return h;
}

/** Find the nearest segment around the last known index and update lateral/along. */
function locate(track: Track, s: CarState, window: number): void {
  const n = track.n;
  let best = s.idx;
  let bestD = Infinity;
  let bestT = 0;
  for (let o = -window; o <= window; o++) {
    const i = (((s.idx + o) % n) + n) % n;
    const j = (i + 1) % n;
    const ax = track.x[i];
    const az = track.z[i];
    const ex = track.x[j] - ax;
    const ez = track.z[j] - az;
    const len2 = ex * ex + ez * ez;
    let t = ((s.x - ax) * ex + (s.z - az) * ez) / len2;
    t = clamp(t, 0, 1);
    const px = ax + ex * t - s.x;
    const pz = az + ez * t - s.z;
    const d = px * px + pz * pz;
    if (d < bestD) {
      bestD = d;
      best = i;
      bestT = t;
    }
  }
  const i = best;
  const j = (i + 1) % n;
  const ex = track.x[j] - track.x[i];
  const ez = track.z[j] - track.z[i];
  const segLen = Math.sqrt(ex * ex + ez * ez);
  const ux = ex / segLen;
  const uz = ez / segLen;
  const rx = s.x - track.x[i];
  const rz = s.z - track.z[i];
  s.idx = i;
  // Left normal of the segment is (uz, -ux).
  s.lateral = rx * uz - rz * ux;
  const segStart = track.s[i];
  s.along = segStart + bestT * segLen;
}

export function step(track: Track, s: CarState, input: number): void {
  if (s.finished) {
    // Coast after the line so the ghost rolls to a stop instead of freezing.
    s.speed *= 0.985;
    s.x += dsin(s.heading) * s.speed * DT;
    s.z += dcos(s.heading) * s.speed * DT;
    s.tick++;
    return;
  }
  const up = (input & INPUT_UP) !== 0;
  const down = (input & INPUT_DOWN) !== 0;
  const steer = ((input & INPUT_LEFT) !== 0 ? 1 : 0) - ((input & INPUT_RIGHT) !== 0 ? 1 : 0);
  const driftHeld = (input & INPUT_DRIFT) !== 0;

  // Drift start/stop and the boost reward on release.
  if (!s.drifting && driftHeld && steer !== 0 && s.speed > DRIFT_MIN_SPEED) {
    s.drifting = true;
    s.driftDir = steer;
    s.driftTicks = 0;
  }
  if (s.drifting && (!driftHeld || s.speed < DRIFT_MIN_SPEED * 0.7)) {
    let reward = 0;
    for (let t = 0; t < DRIFT_TIERS.length; t++) if (s.driftTicks >= DRIFT_TIERS[t]) reward = DRIFT_TIER_BOOST[t];
    if (reward > s.boostTicks) s.boostTicks = reward;
    s.drifting = false;
    s.driftTicks = 0;
    s.driftDir = 0;
  }
  if (s.drifting) s.driftTicks++;

  const boosting = s.boostTicks > 0;
  const top = boosting ? BOOST_SPEED : MAX_SPEED;

  // Longitudinal
  if (up) {
    const room = 1 - s.speed / top;
    s.speed += (boosting ? ACCEL * 1.8 : ACCEL) * (room > 0 ? room : 0) * DT;
    if (s.speed > top) s.speed -= (s.speed - top) * 0.05;
  } else if (down) {
    if (s.speed > 0) s.speed -= BRAKE * DT;
    else s.speed -= ACCEL * 0.5 * DT;
    if (s.speed < REVERSE_SPEED) s.speed = REVERSE_SPEED;
  } else {
    s.speed -= s.speed * COAST_DRAG * DT;
  }
  if (boosting) {
    if (s.speed < top * 0.75) s.speed += ACCEL * DT;
    s.boostTicks--;
  } else if (s.speed > MAX_SPEED) {
    s.speed -= (s.speed - MAX_SPEED) * 0.03;
  }
  // Steering wheel: ramps toward the input instead of snapping to full lock,
  // a little slower at speed, and springs back faster than it turns in.
  const sp = Math.abs(s.speed);
  const turningIn = steer !== 0 && steer * s.steerPos >= 0;
  const wheelRate = (turningIn ? STEER_IN * (1 - 0.35 * clamp(sp / MAX_SPEED, 0, 1)) : STEER_OUT) * DT;
  s.steerPos += clamp(steer - s.steerPos, -wheelRate, wheelRate);

  // The nose turns: needs speed to turn, gets heavier near top speed.
  const grip = clamp(sp / 14, 0, 1) * (1 - 0.32 * clamp(sp / BOOST_SPEED, 0, 1));
  let turn = s.steerPos * TURN_RATE * grip;
  if (s.drifting) {
    // Locked into the drift direction; steering only tightens or widens it.
    turn = s.driftDir * TURN_RATE * grip * (DRIFT_TURN + 0.45 * s.steerPos * s.driftDir);
  }
  if (s.speed < 0) turn = -turn;
  s.yaw = wrapAngle(s.yaw + turn * DT);

  // Grip pulls the direction of travel toward the nose. Less grip at speed,
  // much less in a drift, so the car carries momentum and slides.
  const hold = s.drifting ? GRIP_DRIFT : GRIP_LOW_SPEED + (GRIP_HIGH_SPEED - GRIP_LOW_SPEED) * clamp(sp / BOOST_SPEED, 0, 1);
  let slip = wrapAngle(s.yaw - s.heading);
  s.heading = wrapAngle(s.heading + slip * clamp(hold * DT, 0, 1));
  slip = wrapAngle(s.yaw - s.heading);
  const maxSlip = s.drifting ? MAX_SLIP_DRIFT : MAX_SLIP;
  if (slip > maxSlip) s.yaw = wrapAngle(s.heading + maxSlip);
  else if (slip < -maxSlip) s.yaw = wrapAngle(s.heading - maxSlip);
  s.slip = wrapAngle(s.yaw - s.heading);
  // Sideways tires scrub speed.
  const side = dsin(s.slip);
  s.speed -= s.speed * (side < 0 ? -side : side) * SCRUB * DT;

  // Integrate
  s.x += dsin(s.heading) * s.speed * DT;
  s.z += dcos(s.heading) * s.speed * DT;

  const prevAlong = s.along;
  locate(track, s, 6);

  // Walls: push back inside and scrub speed.
  const limit = TRACK_HALF_WIDTH - CAR_RADIUS;
  if (s.lateral > limit || s.lateral < -limit) {
    const over = s.lateral > 0 ? s.lateral - limit : s.lateral + limit;
    const i = s.idx;
    const j = (i + 1) % track.n;
    const ex = track.x[j] - track.x[i];
    const ez = track.z[j] - track.z[i];
    const segLen = Math.sqrt(ex * ex + ez * ez);
    const lx = ez / segLen;
    const lz = -ex / segLen;
    s.x -= lx * over;
    s.z -= lz * over;
    s.lateral -= over;
    // Steer the nose back along the wall.
    const tangentHeading = s.speed >= 0 ? 1 : -1;
    const hx = dsin(s.heading);
    const hz = dcos(s.heading);
    const into = (hx * lx + hz * lz) * (s.lateral > 0 ? 1 : -1);
    if (into > 0) {
      s.heading = wrapAngle(s.heading - (s.lateral > 0 ? 1 : -1) * into * 0.25 * tangentHeading);
      s.speed *= 1 - 0.2 * into;
    }
    // A wall kills most of the slide: the nose swings back toward the travel line.
    s.yaw = wrapAngle(s.heading + wrapAngle(s.yaw - s.heading) * 0.5);
    s.slip = wrapAngle(s.yaw - s.heading);
    s.speed *= 0.992;
    s.wallTicks = 0;
    if (s.drifting) {
      s.drifting = false;
      s.driftTicks = 0;
      s.driftDir = 0;
    }
  } else if (s.wallTicks < 999) {
    s.wallTicks++;
  }

  // Boost pads
  for (const pad of track.pads) {
    if (s.along >= pad.s0 && s.along <= pad.s1 && Math.abs(s.lateral - pad.lateral) <= pad.halfWidth) {
      if (s.boostTicks < PAD_BOOST_TICKS) s.boostTicks = PAD_BOOST_TICKS;
      s.padTicks = 0;
    }
  }
  if (s.padTicks < 999) s.padTicks++;

  // Progress with wrap-around at the line.
  let d = s.along - prevAlong;
  if (d < -track.length / 2) d += track.length;
  else if (d > track.length / 2) d -= track.length;
  s.progress += d;
  const lap = Math.floor(s.progress / track.length);
  if (lap > s.lap) {
    s.lap = lap;
    if (s.lapTicks.length < lap) s.lapTicks.push(s.tick + 1);
  } else if (lap < s.lap) {
    s.lap = lap;
  }
  s.tick++;
  if (s.progress >= LAPS * track.length) {
    s.finished = true;
    s.finishTick = s.tick;
    while (s.lapTicks.length < LAPS) s.lapTicks.push(s.tick);
    s.lapTicks.length = LAPS;
  }
}

export function cloneState(s: CarState): CarState {
  return { ...s, lapTicks: s.lapTicks.slice() };
}

export interface RunResult {
  finished: boolean;
  ticks: number;
  lapTicks: number[];
  wallHits: number;
  topSpeed: number;
}

/** Replay a full input log. This is what the Web Function runs for every submission. */
export function replay(track: Track, inputs: Uint8Array): RunResult {
  const s = initialState(track);
  let wallHits = 0;
  let topSpeed = 0;
  const limit = Math.min(inputs.length, MAX_TICKS);
  for (let t = 0; t < limit && !s.finished; t++) {
    const before = s.wallTicks;
    step(track, s, inputs[t] & INPUT_MASK);
    if (s.wallTicks === 0 && before > 0) wallHits++;
    if (s.speed > topSpeed) topSpeed = s.speed;
  }
  return {
    finished: s.finished,
    ticks: s.finished ? s.finishTick : limit,
    lapTicks: s.lapTicks.slice(),
    wallHits,
    topSpeed,
  };
}

export function formatTicks(ticks: number): string {
  const ms = Math.round((ticks * 1000) / TICK_RATE);
  const m = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  return `${m}:${String(sec).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
}
