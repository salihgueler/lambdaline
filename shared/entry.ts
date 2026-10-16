/**
 * Board entries. A browser keeps one player id, and every driver tag it races
 * under gets its own entry: racing as "King" never touches the "Salih" entry.
 * A run updates an entry only when the tag matches (ignoring case) and the
 * run is faster.
 */
export const NAME_RE = /^[A-Za-z0-9 ._-]{2,16}$/;

/** Entry ids: `<playerId>~<tag in lower case>`, or a bare player id for entries
 *  stored before tags got their own entries, or "pacer". */
export const ENTRY_RE = /^(pacer|[a-f0-9-]{16,40}(~[a-z0-9 ._-]{2,16})?)$/;

export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function entryId(playerId: string, name: string): string {
  return `${playerId}~${nameKey(name)}`;
}
