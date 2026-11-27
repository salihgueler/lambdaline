/**
 * Paint jobs for your own car. Paint only: every livery drives the same
 * physics, so a run replays the same way whatever car it was driven in.
 * The chase camera mostly sees the rear wing, the nozzles and the pods, so
 * that is where each livery puts its colors and its mark.
 */
import { CAR_IDS, type CarId } from '../../../shared/cars.ts';

/** A mark painted on top of the rear wing. */
export type Decal = 'lambda' | 'kiro' | 'smile' | 'none' | 'milano';

export interface Livery {
  id: CarId;
  name: string;
  /** Hull. */
  hull: number;
  /** Light hulls look better with less metal. */
  metalness: number;
  /** Thruster pods and fins, left side then right side (left is +x on the car). */
  pods: [number, number];
  /** Light strips, flames and thruster trails, left then right. */
  lights: [number, number];
  /** Underglow. */
  glow: number;
  /** Rear wing top, as equal bands from the car's left to its right. */
  wing: number[];
  /** Wing struts and nozzle rims. */
  trim: number;
  decal: Decal;
  /** Decal color. */
  mark: number;
}

export const LIVERIES: readonly Livery[] = [
  {
    id: 'lambdaline',
    name: 'LambdaLine',
    hull: 0x1b1f2a,
    metalness: 0.85,
    pods: [0xff6a2b, 0xff6a2b],
    lights: [0xff6a2b, 0xff6a2b],
    glow: 0xff6a2b,
    wing: [0x1b1f2a],
    trim: 0xff6a2b,
    decal: 'lambda',
    mark: 0xff6a2b,
  },
  {
    // The Kiro ghost: a white body with purple accents (Kiro purple #9046ff from kiro.dev).
    id: 'kiro',
    name: 'Kiro',
    hull: 0xf2f0f7,
    metalness: 0.3,
    pods: [0x9046ff, 0x9046ff],
    lights: [0xb88cff, 0xb88cff],
    glow: 0x9046ff,
    wing: [0xf2f0f7],
    trim: 0x9046ff,
    decal: 'kiro',
    mark: 0x9046ff,
  },
  {
    // Squid ink with the smile in orange, and white lights so it is not the LambdaLine car.
    id: 'aws',
    name: 'AWS',
    hull: 0x232f3e,
    metalness: 0.75,
    pods: [0x232f3e, 0x232f3e],
    lights: [0xffffff, 0xffffff],
    glow: 0xff9900,
    wing: [0x232f3e],
    trim: 0xff9900,
    decal: 'smile',
    mark: 0xff9900,
  },
  {
    // Il Tricolore: green on the left, white in the middle, red on the right,
    // so it reads as the flag from the chase camera.
    id: 'italia',
    name: 'Italia',
    hull: 0xf1f2f1,
    metalness: 0.3,
    pods: [0x009246, 0xce2b37],
    lights: [0x00c45e, 0xff3b47],
    glow: 0xf1f2f1,
    wing: [0x009246, 0xf1f2f1, 0xce2b37],
    trim: 0xf1f2f1,
    decal: 'none',
    mark: 0xf1f2f1,
  },
  {
    // Codemotion's navy, orange and blue, taken from the Codemotion Milan site.
    // Blue on the left and orange on the right, so it is not another orange car.
    id: 'codemotion',
    name: 'Codemotion Milan',
    hull: 0x0e1e30,
    metalness: 0.8,
    pods: [0x0555fa, 0xff5c00],
    lights: [0x3d7dff, 0xff5c00],
    glow: 0x0555fa,
    wing: [0x0555fa, 0x0e1e30, 0xff5c00],
    trim: 0x0555fa,
    decal: 'milano',
    mark: 0xffffff,
  },
  {
    // The Swedish flag: blue with the yellow cross, which from behind reads
    // as the cross's upright down the middle of the wing. Flag colors are the
    // ones Wikipedia gives for the Swedish flag (#005583 and #FFC200, from the NCS values).
    id: 'sverige',
    name: 'Sverige',
    hull: 0x005583,
    metalness: 0.55,
    pods: [0xffc200, 0xffc200],
    lights: [0xffe066, 0xffe066],
    glow: 0x005583,
    wing: [0x005583, 0xffc200, 0x005583],
    trim: 0xffc200,
    decal: 'none',
    mark: 0xffc200,
  },
  {
    // The Swiss flag: red with the white cross, which from behind reads as
    // the cross's upright down the middle of the wing. The red is Pantone 485
    // as the Federal Department of Foreign Affairs gives it (#DA291C on screen).
    id: 'schweiz',
    name: 'Schweiz',
    hull: 0xda291c,
    metalness: 0.5,
    pods: [0xffffff, 0xffffff],
    lights: [0xffffff, 0xffffff],
    glow: 0xda291c,
    wing: [0xda291c, 0xffffff, 0xda291c],
    trim: 0xffffff,
    decal: 'none',
    mark: 0xffffff,
  },
  {
    // Neon Vegas: a dark purple-black body with hot pink on the left and
    // electric cyan on the right, and gold trim. The colors are ours.
    id: 'vegas',
    name: 'Vegas',
    hull: 0x15101f,
    metalness: 0.85,
    pods: [0xff2d95, 0x19e3ff],
    lights: [0xff5fb0, 0x6af0ff],
    glow: 0xff2d95,
    wing: [0xff2d95, 0x15101f, 0x19e3ff],
    trim: 0xffc94a,
    decal: 'none',
    mark: 0xffc94a,
  },
  {
    // The Japanese flag, the Nisshōki: a white field with the red disc, which
    // from behind reads as the disc in the middle of the wing. The red is
    // Japan's official crimson, #BC002D.
    id: 'nippon',
    name: 'Nippon',
    hull: 0xf4f4f2,
    metalness: 0.3,
    pods: [0xbc002d, 0xbc002d],
    lights: [0xff3b5f, 0xff3b5f],
    glow: 0xbc002d,
    wing: [0xf4f4f2, 0xbc002d, 0xf4f4f2],
    trim: 0xbc002d,
    decal: 'none',
    mark: 0xbc002d,
  },
  {
    // Brum: claret with sky blue, the colors of Aston Villa, Birmingham's
    // oldest top-flight club. The exact shades are ours.
    id: 'brum',
    name: 'Brum',
    hull: 0x670e36,
    metalness: 0.5,
    pods: [0x95bfe5, 0x95bfe5],
    lights: [0xb8d8f5, 0xb8d8f5],
    glow: 0x95bfe5,
    wing: [0x95bfe5, 0x670e36, 0x95bfe5],
    trim: 0xffd27a,
    decal: 'none',
    mark: 0x95bfe5,
  },
];

export const DEFAULT_LIVERY: CarId = 'lambdaline';

// Every car id the server accepts has a paint job, in the same order.
if (LIVERIES.map((l) => l.id).join() !== CAR_IDS.join()) throw new Error('LIVERIES and CAR_IDS are out of sync');

export function liveryById(id: string | null | undefined): Livery {
  return LIVERIES.find((l) => l.id === id) ?? LIVERIES[0];
}

/** The next or previous livery, wrapping around. */
export function cycleLivery(id: string, by: 1 | -1): Livery {
  const i = LIVERIES.findIndex((l) => l.id === id);
  return LIVERIES[(i + by + LIVERIES.length) % LIVERIES.length];
}
