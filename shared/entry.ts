/**
 * Board entries. A browser keeps one player id, and every driver tag it races
 * under gets its own entry: racing as "King" never touches the "Salih" entry.
 * A run updates an entry only when the tag matches (ignoring case) and the
 * run is faster.
 */
export const NAME_RE = /^[A-Za-z0-9 ._-]{2,}$/;

/** Entry ids: `<playerId>~<tag in lower case>`, or a bare player id for entries
 *  stored before tags got their own entries, or "pacer". */
export const ENTRY_RE = /^(pacer|[a-f0-9-]{16,40}(~[a-z0-9 ._-]{2,})?)$/;

export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** builder.aws.com aliases are lower-case letters and digits. There is no length
 *  cap: builder.aws.com decides which aliases exist, and the request size limits
 *  on the API bound how much text can arrive. */
export const BUILDER_ID_RE = /^[a-z0-9]{2,}$/;

/** "@SalihGueler " becomes "salihgueler". Returns null when it cannot be an alias. */
export function normalizeBuilderId(raw: string): string | null {
  const alias = raw.trim().replace(/^@/, '').toLowerCase();
  return BUILDER_ID_RE.test(alias) ? alias : null;
}

export function entryId(playerId: string, name: string): string {
  return `${playerId}~${nameKey(name)}`;
}
