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
  const at = screenFrame(points, scale);
  return points.map(([x, y]) => at(x, y));
}

/** The same mapping for any point of the drawing, so scenery can be placed by it. */
function screenFrame(points: Array<[number, number]>, scale: number): (x: number, y: number) => Pt {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return (x, y) => ({ x: -(x - cx) * scale, z: -(y - cy) * scale });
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

// A Viking longship from the side, stern on the left and prow on the right:
// the long keel along the bottom, the stern post curling in at the top, the
// square sail standing on the deck and the dragon's head with its snout
// pointing forward. The tip of the stern curl and the snout are hairpins.
const LONGSHIP_DRAWING: Array<[number, number]> = [
  [150, 380], // keel, stern end
  [30, 190], // stern post, outside
  [70, 100], // top of the stern curl
  [160, 125], // tip of the curl, turning back in
  [130, 200], // stern post, inside
  [230, 280], // deck, aft
  [300, 270], // foot of the sail, aft
  [290, 140], // yard, aft end
  [530, 140], // yard, fore end
  [520, 270], // foot of the sail, fore
  [590, 280], // deck, fore
  [640, 250], // back of the neck
  [625, 130], // back of the head
  [700, 70], // crest
  [830, 125], // snout
  [720, 180], // under the jaw
  [735, 260], // front of the neck
  [720, 380], // keel, prow end
];
const LONGSHIP_SCALE = 0.7;
const LONGSHIP = fromScreen(LONGSHIP_DRAWING, LONGSHIP_SCALE);
const LONGSHIP_RADII = [45, 30, 26, 22, 30, 40, 22, 24, 24, 22, 40, 30, 30, 30, 22, 26, 30, 45];
/** Points of the longship drawing in world space, for the scenery that stands on it. */
export const longshipPoint = screenFrame(LONGSHIP_DRAWING, LONGSHIP_SCALE);
/** The sail's opening inside the road, in drawing coordinates: aft, fore, yard and foot. */
export const LONGSHIP_SAIL = { aft: 300, fore: 520, yard: 140, foot: 270 } as const;

// Lake Zurich from above, north up: the city end at the top left, where the
// Limmat leaves the lake under the Quaibrücke, the west shore down past
// Thalwil, Horgen and the Au peninsula, the narrows at Rapperswil, the
// Obersee, and back up the east shore (the Gold Coast). Squashed along its
// length, the real lake is about ten times longer than it is wide.
const LAKE_DRAWING: Array<[number, number]> = [
  [40, 0], // Bellevue, the city end
  [0, 40], // Bürkliplatz, turning down the west shore
  [70, 170], // Thalwil
  [190, 290], // Horgen
  [300, 340], // Wädenswil
  [350, 300], // tip of the Au peninsula
  [410, 360], // Richterswil
  [520, 390], // Pfäffikon
  [570, 368], // Hurden, the narrows
  [680, 385], // Obersee, south shore
  [720, 345], // Schmerikon, the far end
  [670, 320], // Obersee, north shore
  [580, 332], // Rapperswil, the narrows
  [470, 290], // Stäfa
  [320, 200], // Meilen
  [180, 90], // Küsnacht
  [100, 20], // Zollikon
];
const LAKE_SCALE = 0.97;
const LAKE_ZURICH = fromScreen(LAKE_DRAWING, LAKE_SCALE);
/** Points of the lake drawing in world space, for the scenery placed by it. */
export const lakePoint = screenFrame(LAKE_DRAWING, LAKE_SCALE);
/** The Quaibrücke spans the outflow from Bellevue to Bürkliplatz, the first two points of the drawing. */
export const LAKE_OUTFLOW = { bellevue: LAKE_DRAWING[0], buerkliplatz: LAKE_DRAWING[1] } as const;
const LAKE_ZURICH_RADII = [22, 24, 120, 100, 40, 26, 40, 80, 50, 40, 20, 40, 50, 100, 120, 100, 40];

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
  {
    id: 'malmo',
    number: 5,
    name: 'Vikingaringen',
    short: 'Malmö',
    blurb: 'A Viking longship, under the Øresund Bridge and past the Turning Torso.',
    // The grid sits at the stern end of the keel, so the lap ends on the bridge.
    build: () => shapedTrack(0x3a1f0, LONGSHIP, LONGSHIP_RADII, LONGSHIP_DRAWING.length - 1, 0.93),
  },
  {
    id: 'zurich',
    number: 6,
    name: 'Zurich',
    short: 'Zurich',
    blurb: 'Around Lake Zurich: down the west shore to the Obersee, back along the Gold Coast.',
    // The grid sits just past the city end, so the lap finishes coming round Bellevue.
    build: () => shapedTrack(0x2e81c, LAKE_ZURICH, LAKE_ZURICH_RADII, 1, 0.25),
  },
];

export const DEFAULT_CIRCUIT = CIRCUITS[0].id;

/**
 * At an event the game can be held on one circuit: the title screen opens on
 * it and its other tabs are disabled. Null lets players switch freely.
 * Set it to a circuit id (e.g. 'malmo' for Øredev 2026) only for an event build.
 */
export const LOCKED_CIRCUIT: string | null = null;

export function circuitById(id: string): CircuitDef | undefined {
  return CIRCUITS.find((c) => c.id === id);
}
