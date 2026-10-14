/**
 * The circuits. Fixed layouts, so every leaderboard is permanent. Pure and
 * deterministic: the browser and the Lambda Web Function build the identical
 * track from the same entry.
 */
import { generateTrack, shapedTrack, type Pt, type Track } from './track.ts';

export interface CircuitDef {
  id: string;
  number: number;
  name: string;
  /** Tab label on the title screen. */
  short: string;
  /** One line for the title screen. */
  blurb: string;
  build(): Track;
}

/**
 * Turns an outline drawn on screen (x right, y down, meters) into world
 * coordinates. The minimap is north-up and mirrors x to match the chase
 * camera, so world x = -screen x and world z = -screen y keeps the drawing
 * the right way round on the map.
 */
function fromScreen(points: Array<[number, number]>, scale: number): Pt[] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return points.map(([x, y]) => ({ x: -(x - cx) * scale, z: -(y - cy) * scale }));
}

// The AWS Lambda λ: a hooked top-left serif, the long stroke down to the
// right foot, the short leg down to the left. The road runs around its outline.
const LAMBDA = fromScreen(
  [
    [0, 0], // hook, top left
    [120, 0], // hook, top right: the long stroke starts here
    [360, 440], // right foot, outside
    [250, 440], // right foot, inside
    [175, 260], // the crotch between the legs
    [110, 440], // left foot, inside
    [0, 440], // left foot, outside
    [130, 175], // where the short leg leaves the long stroke
    [85, 80], // under the hook
    [0, 80], // hook, bottom left
  ],
  0.85,
);
const LAMBDA_RADII = [26, 70, 30, 26, 30, 26, 30, 60, 40, 26];

// The Amazon S3 bucket: wide curved rim, tapered sides, rounded base.
const BUCKET = fromScreen(
  [
    [0, 0], // rim, left
    [250, -46], // rim, middle
    [500, 0], // rim, right
    [420, 380], // base, right
    [250, 414], // base, middle
    [80, 380], // base, left
  ],
  0.85,
);
const BUCKET_RADII = [48, 400, 48, 64, 400, 64];

export const CIRCUITS: readonly CircuitDef[] = [
  {
    id: 'pankow',
    number: 1,
    name: 'Großer Preis von Pankow',
    short: 'Pankow',
    blurb: 'Flowing sweepers over rolling hills.',
    // The procedural layout first raced on 2026-10-14, kept by its seed.
    build: () => generateTrack(3615379958),
  },
  {
    id: 'lambda',
    number: 2,
    name: 'Lambda-Ring',
    short: 'Lambda-Ring',
    blurb: 'The AWS Lambda λ, with a long diagonal and a hairpin at every tip.',
    build: () => shapedTrack(0x1a3bda, LAMBDA, LAMBDA_RADII, 1, 0.3),
  },
  {
    id: 'bucket',
    number: 3,
    name: 'S3 Bucket Speedway',
    short: 'S3 Bucket',
    blurb: 'The Amazon S3 bucket. Long straights, flat out.',
    build: () => shapedTrack(0x53b0c4e7, BUCKET, BUCKET_RADII, 5, 0.4),
  },
];

export const DEFAULT_CIRCUIT = CIRCUITS[0].id;

export function circuitById(id: string): CircuitDef | undefined {
  return CIRCUITS.find((c) => c.id === id);
}
