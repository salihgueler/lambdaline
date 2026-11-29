/**
 * Body shapes for your car, picked apart from the paint. Looks only: every
 * body drives the same physics, so a run replays the same way in any of them.
 */
import { BODY_IDS, DEFAULT_BODY, isBodyId, type BodyId } from '../../../shared/cars.ts';

export interface Body {
  id: BodyId;
  name: string;
}

export const BODIES: readonly Body[] = [
  { id: 'arrow', name: 'Arrow' },
  { id: 'manta', name: 'Manta' },
  { id: 'halo', name: 'Halo' },
];

// Every body id the server accepts has a name here, in the same order.
if (BODIES.map((b) => b.id).join() !== BODY_IDS.join()) throw new Error('BODIES and BODY_IDS are out of sync');

export function bodyById(id: string | null | undefined): Body {
  return BODIES.find((b) => b.id === (isBodyId(id) ? id : DEFAULT_BODY)) ?? BODIES[0];
}

/** The next or previous body, wrapping around. */
export function cycleBody(id: string, by: 1 | -1): Body {
  const i = BODIES.findIndex((b) => b.id === id);
  return BODIES[(i + by + BODIES.length) % BODIES.length];
}
