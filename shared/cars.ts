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
