// validation.ts
// Player-supplied display names are rendered on public surfaces (the
// leaderboard, the header, M.I.N. posts, the country switcher). News posts were
// length-limited from the start, but names never were — so a 100,000-character
// display name or capital was accepted, bloating the database and shipping a
// wall of junk to every other player's leaderboard. Whitespace-only names were
// accepted too, rendering as blank entries.
//
// (There's no XSS risk here — React escapes all interpolated text and nothing
// uses dangerouslySetInnerHTML — this is about griefing, payload size and the
// UI staying legible.)

export const NAME_MAX = 40;

/** Trim and validate a public-facing name. Returns the cleaned value or an error. */
export function cleanName(
  raw: unknown,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: `${label} is required` };
  const value = raw.trim();
  if (value.length === 0) return { ok: false, error: `${label} is required` };
  if (value.length > NAME_MAX) {
    return { ok: false, error: `${label} must be ${NAME_MAX} characters or fewer` };
  }
  return { ok: true, value };
}
