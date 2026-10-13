/**
 * Deterministic math.
 *
 * The simulation runs in two places: the player's browser and the Lambda Web
 * Function that verifies the run. Both are V8, but the ECMAScript spec lets
 * engines implement Math.sin/cos/atan2/exp with different precision, so a run
 * recorded in Firefox or Safari could drift by a few ULPs and finish a tick
 * later on the server. Everything the simulation touches goes through these
 * functions, which only use +, -, *, / and Math.sqrt/floor/abs/min/max. Those
 * are exactly specified by IEEE 754, so every engine gets the same bits.
 */

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** Wrap an angle to [-PI, PI). */
export function wrapAngle(a: number): number {
  return a - TAU * Math.floor((a + PI) / TAU);
}

/** sin(x) for |x| <= PI/2, Taylor series to x^15 (error < 1e-12). */
function sinCore(x: number): number {
  const x2 = x * x;
  return (
    x *
    (1 +
      x2 *
        (-1 / 6 +
          x2 *
            (1 / 120 +
              x2 *
                (-1 / 5040 +
                  x2 *
                    (1 / 362880 +
                      x2 * (-1 / 39916800 + x2 * (1 / 6227020800 + x2 * (-1 / 1307674368000))))))))
  );
}

export function dsin(a: number): number {
  let x = wrapAngle(a);
  // Fold into [-PI/2, PI/2] using sin(PI - x) = sin(x).
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  return sinCore(x);
}

export function dcos(a: number): number {
  return dsin(a + HALF_PI);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic atan2 used by track generation only (not per tick). */
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  // atan on [0, 1] via range reduction and a series on the reduced argument.
  const swap = ay > ax;
  const t = swap ? ax / ay : ay / ax;
  // atan(t) = 2 * atan(t / (1 + sqrt(1 + t^2))) shrinks the argument below 0.42.
  const u = t / (1 + Math.sqrt(1 + t * t));
  const u2 = u * u;
  let s = 0;
  let term = u;
  for (let k = 0; k < 18; k++) {
    s += term / (2 * k + 1);
    term *= -u2;
  }
  let r = 2 * s;
  if (swap) r = HALF_PI - r;
  if (x < 0) r = PI - r;
  return y < 0 ? -r : r;
}
