/**
 * Car ids, shared by the client (which paints them) and the server (which
 * stores the one a run was driven in, so its ghost can show it). Paint only:
 * every car drives the same physics.
 */
export const CAR_IDS = ['lambdaline', 'kiro', 'aws', 'italia', 'codemotion', 'sverige', 'schweiz', 'vegas', 'nippon', 'brum'] as const;

export type CarId = (typeof CAR_IDS)[number];

export function isCarId(v: unknown): v is CarId {
  return typeof v === 'string' && (CAR_IDS as readonly string[]).includes(v);
}

/**
 * Body shapes, picked apart from the paint. Looks only, like the paint: every
 * body drives the same physics. Runs stored before bodies existed are arrows.
 */
export const BODY_IDS = ['arrow', 'manta', 'halo'] as const;

export type BodyId = (typeof BODY_IDS)[number];

export const DEFAULT_BODY: BodyId = 'arrow';

export function isBodyId(v: unknown): v is BodyId {
  return typeof v === 'string' && (BODY_IDS as readonly string[]).includes(v);
}
