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

// The front of the Duomo di Milano: the outer spires, the gable shoulders and
// the tall middle spire for the Madonnina. Each spire tip is a hairpin.
const DUOMO = fromScreen(
  [
    [0, 300], // base, left
    [0, 130], // left wall top
    [65, -70], // left spire tip
    [130, 130], // left spire foot
    [200, 165], // left roof, low point
    [255, 60], // left gable shoulder
    [310, -90], // middle spire tip, the Madonnina
    [365, 60], // right gable shoulder
    [420, 165], // right roof, low point
    [490, 130], // right spire foot
    [555, -70], // right spire tip
    [620, 130], // right wall top
    [620, 300], // base, right
  ],
  0.66,
);
const DUOMO_RADII = [40, 22, 20, 22, 24, 26, 20, 26, 24, 22, 20, 22, 40];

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
  {
    id: 'duomo',
    number: 4,
    name: 'Gran Premio del Duomo',
    short: 'Duomo',
    blurb: 'The front of the Duomo di Milano, with a hairpin at the top of every spire.',
    // The grid sits in the middle of the long straight along the base.
    build: () => shapedTrack(0xd0040, DUOMO, DUOMO_RADII, 12, 0.5),
  },
];

export const DEFAULT_CIRCUIT = CIRCUITS[0].id;

export function circuitById(id: string): CircuitDef | undefined {
  return CIRCUITS.find((c) => c.id === id);
}
