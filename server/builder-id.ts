/**
 * Builder ID checks. A driver tag must be an alias on builder.aws.com, the same
 * check the Kiro Coding Quest sign-up uses: the public profile lookup answers
 * 200 for an alias that exists and 404 for one that does not.
 */

import { normalizeBuilderId } from '../shared/entry.ts';

const PROFILE_API = 'https://api.builder.aws.com/ums/getProfileByAlias';

export { normalizeBuilderId };

/** "unknown" means builder.aws.com could not be asked, not that the alias is wrong. */
export type BuilderIdStatus = 'valid' | 'invalid' | 'unknown';

export interface BuilderIdChecker {
  check(alias: string): Promise<BuilderIdStatus>;
}

type Lookup = (alias: string) => Promise<number>;

async function lookupProfile(alias: string): Promise<number> {
  const res = await fetch(PROFILE_API, {
    method: 'POST',
    // The profile lookup needs the header to be present, not a real session.
    headers: { 'content-type': 'application/json', 'builder-session-token': 'dummy' },
    body: JSON.stringify({ alias }),
    signal: AbortSignal.timeout(4000),
  });
  // Only the status matters. Drop the body, which holds the public profile.
  await res.body?.cancel();
  return res.status;
}

const VALID_TTL_MS = 60 * 60 * 1000;
const INVALID_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED = 5000;

/**
 * Checks aliases against builder.aws.com and caches the answers for the life of
 * the environment, so a crowd typing the same names costs one lookup each.
 */
export function builderIdChecker(lookup: Lookup = lookupProfile, now: () => number = Date.now): BuilderIdChecker {
  const cache = new Map<string, { status: 'valid' | 'invalid'; until: number }>();
  const inFlight = new Map<string, Promise<BuilderIdStatus>>();

  async function ask(alias: string): Promise<BuilderIdStatus> {
    try {
      const code = await lookup(alias);
      if (code === 200 || code === 404 || code === 400) {
        const status = code === 200 ? 'valid' : 'invalid';
        if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value ?? '');
        cache.set(alias, { status, until: now() + (status === 'valid' ? VALID_TTL_MS : INVALID_TTL_MS) });
        return status;
      }
      console.warn(JSON.stringify({ msg: 'builder id lookup answered unexpectedly', status: code }));
      return 'unknown';
    } catch (e) {
      console.warn(JSON.stringify({ msg: 'builder id lookup failed', error: e instanceof Error ? e.name : 'error' }));
      return 'unknown';
    }
  }

  return {
    async check(raw) {
      const alias = normalizeBuilderId(raw);
      if (!alias) return 'invalid';
      const hit = cache.get(alias);
      if (hit && hit.until > now()) return hit.status;
      let p = inFlight.get(alias);
      if (!p) {
        p = ask(alias).finally(() => inFlight.delete(alias));
        inFlight.set(alias, p);
      }
      return p;
    },
  };
}
