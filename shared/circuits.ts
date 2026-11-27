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

// The Strip from above, north up, squashed along its length and stretched
// across it so the two legs stay clear of each other. The road goes north up
// Las Vegas Boulevard (the east leg) and comes back down the I-15 side (the
// west leg). The grid is just past the Welcome to Fabulous Las Vegas sign at
// the south end, so every lap starts and ends under it. Vertices:
// 0 Welcome sign and Mandalay Bay, 1 Luxor, 2 Excalibur, New York-New York and
// MGM Grand, 3 the Bellagio bend, 4 Caesars Palace and Paris, 5 the Venetian
// and the Sphere, 6 the Stratosphere hairpin, 7 the north end of the I-15 leg,
// then down the west leg past the Spaghetti Bowl bends to 12, the airport end.
const VEGAS_DRAWING: Array<[number, number]> = [
  [4, 10],
  [-3, -12],
  [-1, -28],
  [-12, -38],
  [-2, -52],
  [8, -62],
  [26, -80],
  [-2, -86],
  [-30, -66],
  [-24, -48],
  [-36, -34],
  [-30, -14],
  [-34, 6],
];
const VEGAS_SCALE = 6.6;
const VEGAS = fromScreen(VEGAS_DRAWING, VEGAS_SCALE);
const VEGAS_RADII = [30, 40, 40, 30, 30, 30, 22, 22, 36, 30, 30, 40, 30];
/** Points of the Strip drawing in world space, for the scenery placed by it. */
export const vegasPoint = screenFrame(VEGAS_DRAWING, VEGAS_SCALE);

// The Yamanote line from above, north up, drawn from the real station
// positions: one drawing unit is 100 m of the real map (x = (longitude - 139.70)
// * 903, y = -(latitude - 35.62) * 1110), shrunk to 1:20. The road runs the
// Outer Loop, clockwise, and the grid sits just south of Tokyo Station.
// Vertices: 0 Tokyo, 1 Shimbashi, 2 Hamamatsucho, 3 Shinagawa, 4 Osaki,
// 5 Meguro, 6 Ebisu, 7 Shibuya, 8 Harajuku, 9 Shinjuku, 10 Takadanobaba,
// 11 Ikebukuro, 12 Sugamo, 13 Tabata, 14 Nippori, 15 Ueno, 16 Akihabara.
const TOKYO_DRAWING: Array<[number, number]> = [
  [60.5, -67.7],
  [52.4, -51.1],
  [51.5, -38.9],
  [35.2, -8.9],
  [25.3, 0],
  [14.4, -15.5],
  [9, -30],
  [1.8, -42.2],
  [2.7, -55.5],
  [-4, -77.7],
  [3.6, -103.2],
  [2, -122],
  [35.2, -126.5],
  [55, -137],
  [64, -120],
  [69.5, -104.3],
  [65.9, -86.6],
];
const TOKYO_SCALE = 5.2;
const TOKYO = fromScreen(TOKYO_DRAWING, TOKYO_SCALE);
const TOKYO_RADII = [30, 30, 26, 22, 20, 24, 26, 30, 30, 18, 30, 18, 40, 18, 26, 30, 30];
/** Points of the Yamanote drawing in world space, in the same 100 m units, for the scenery placed by it. */
export const tokyoPoint = screenFrame(TOKYO_DRAWING, TOKYO_SCALE);

// The Birmingham Superprix street circuit (Formula 3000, 1986 to 1990) from
// above, north up, run anticlockwise like the real one. The route follows the
// description on Wikipedia: south down Bristol Street (the A38, start and
// finish), across the ring road at the Bristol Street Motors bend, east
// through the Belgrave Interchange chicane, along the south carriageway of
// Belgrave Middleway to the Haden Circus hairpin (Halfords Corner), back on
// the north carriageway, up the slip road and round the double-apex right on
// to Sherlock Street, north to the fast left on to Pershore Street, the tight
// left on to Bromsgrove Street, and over the underpass bridge back on to
// Bristol Street. One drawing unit is about a meter of the street plan, with
// the turn positions our own reading of it. The two carriageways of the
// Middleway are pulled apart so the road never meets itself.
const BIRMINGHAM_DRAWING: Array<[number, number]> = [
  [0, 20], // the tight left off the underpass bridge on to Bristol Street
  [60, 560], // the Bristol Street Motors bend, over the ring road
  [190, 660], // left on to the collector road
  [330, 700], // the Belgrave Interchange chicane, down the slip road
  [960, 760], // Belgrave Middleway, south carriageway, braking for Halfords Corner
  [1010, 705], // Haden Circus, the hairpin
  [950, 650], // out of the hairpin on the north carriageway
  [470, 620], // the left-right kink up the slip road
  [420, 560], // the double-apex right on to Sherlock Street
  [470, 60], // the fast left on to Pershore Street
  [330, -60], // the tight left on to Bromsgrove Street
  [40, -20], // the kink on to the bridge over the underpass
];
const BIRMINGHAM_SCALE = 0.55;
const BIRMINGHAM = fromScreen(BIRMINGHAM_DRAWING, BIRMINGHAM_SCALE);
const BIRMINGHAM_RADII = [20, 40, 26, 22, 26, 24, 26, 22, 28, 45, 20, 22];
/** Points of the Superprix drawing in world space, for the scenery placed by it. */
export const birminghamPoint = screenFrame(BIRMINGHAM_DRAWING, BIRMINGHAM_SCALE);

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
  {
    id: 'vegas',
    number: 7,
    name: 'Las Vegas',
    short: 'Las Vegas',
    blurb: 'Up the Strip under the neon, round the Stratosphere, back down the I-15.',
    // The grid sits just past the Welcome sign, so the lap finishes under it.
    build: () => shapedTrack(0x4e8a5, VEGAS, VEGAS_RADII, 0, 0.2),
  },
  {
    id: 'tokyo',
    number: 8,
    name: 'Tokyo',
    short: 'Tokyo',
    blurb: 'The Yamanote loop, past Shibuya and Shinjuku, with Tokyo Tower inside the ring.',
    // The grid sits on the straight just south of Tokyo Station.
    build: () => shapedTrack(0x70c10, TOKYO, TOKYO_RADII, 0, 0.4),
  },
  {
    id: 'birmingham',
    number: 9,
    name: 'Birmingham',
    short: 'Birmingham',
    blurb: 'The Superprix streets: down Bristol Street, round Haden Circus, back up Sherlock Street.',
    // The grid sits on Bristol Street, where the real start and finish was.
    build: () => shapedTrack(0xb1a6, BIRMINGHAM, BIRMINGHAM_RADII, 0, 0.3),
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
