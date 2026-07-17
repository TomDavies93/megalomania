// research.ts
// Implements GDD §7 (Research) and balance doc §4 (Research formulas +
// age-advancement). One active ("in_progress") research slot per country
// in this slice — see researchData.ts header comment for why.

import { db } from "./db.js";
import { AGE_ORDER, AGE_RESEARCH_REQUIRED, nextAge, type AgeTier } from "./researchData.js";

interface ResearchItemRow {
  id: number;
  key: string;
  display_name: string;
  category: string;
  age_tier: string;
  cost_research_points: number;
  prerequisite_keys: string;
  effect_json: string;
}

interface CountryResearchRow {
  id: number;
  country_id: number;
  research_item_id: number;
  status: "locked" | "available" | "in_progress" | "completed" | "acquired_inactive";
  progress_points: number;
  completed_at: string | null;
}

/** Ensures a country_research row exists for every research_item; call before reading state. */
function ensureRowsExist(countryId: number) {
  const items = db.prepare("SELECT * FROM research_items").all() as unknown as ResearchItemRow[];
  const existing = db
    .prepare("SELECT research_item_id FROM country_research WHERE country_id = ?")
    .all(countryId) as { research_item_id: number }[];
  const existingIds = new Set(existing.map((r) => r.research_item_id));

  const insert = db.prepare(
    `INSERT INTO country_research (country_id, research_item_id, status) VALUES (?, ?, 'locked')`
  );
  for (const item of items) {
    if (!existingIds.has(item.id)) insert.run(countryId, item.id);
  }
}

/** Recomputes locked/available status for every item based on completed prerequisites AND age reached. */
function refreshAvailability(countryId: number) {
  const country = db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
    | { current_age: AgeTier }
    | undefined;
  if (!country) return;
  const currentAgeIndex = AGE_ORDER.indexOf(country.current_age);

  const items = db.prepare("SELECT * FROM research_items").all() as unknown as ResearchItemRow[];
  const rows = db
    .prepare("SELECT * FROM country_research WHERE country_id = ?")
    .all(countryId) as unknown as CountryResearchRow[];

  const rowByItemId = new Map(rows.map((r) => [r.research_item_id, r]));
  const completedKeys = new Set(
    items.filter((i) => rowByItemId.get(i.id)?.status === "completed").map((i) => i.key)
  );

  const update = db.prepare("UPDATE country_research SET status = ? WHERE id = ?");
  for (const item of items) {
    const row = rowByItemId.get(item.id)!;
    if (row.status === "completed" || row.status === "in_progress" || row.status === "acquired_inactive") continue;

    const itemAgeIndex = AGE_ORDER.indexOf(item.age_tier as AgeTier);
    const ageReached = itemAgeIndex <= currentAgeIndex;

    const prereqs: string[] = JSON.parse(item.prerequisite_keys);
    const prereqsMet = prereqs.every((p) => completedKeys.has(p));

    const desired = ageReached && prereqsMet ? "available" : "locked";
    if (row.status !== desired) update.run(desired, row.id);
  }
}

export interface ResearchListEntry {
  key: string;
  display_name: string;
  category: string;
  age_tier: string;
  cost_research_points: number;
  status: string;
  progress_points: number;
  prerequisite_keys: string[];
  effect_json: Record<string, number>;
}

export function getResearchList(countryId: number): ResearchListEntry[] {
  ensureRowsExist(countryId);
  refreshAvailability(countryId);

  const rows = db
    .prepare(
      `SELECT ri.key, ri.display_name, ri.category, ri.age_tier, ri.cost_research_points,
              ri.prerequisite_keys, ri.effect_json,
              cr.status, cr.progress_points
       FROM country_research cr
       JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ?
       ORDER BY ri.age_tier, ri.cost_research_points`
    )
    .all(countryId) as unknown as (Omit<ResearchListEntry, "prerequisite_keys" | "effect_json"> & {
    prerequisite_keys: string;
    effect_json: string;
  })[];

  // Parse the JSON-encoded columns so the UI can show prerequisites and what
  // each research actually does.
  return rows.map((r) => ({
    ...r,
    prerequisite_keys: safeParse<string[]>(r.prerequisite_keys, []),
    effect_json: safeParse<Record<string, number>>(r.effect_json, {}),
  }));
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function startResearch(countryId: number, key: string): { ok: boolean; error?: string } {
  ensureRowsExist(countryId);
  refreshAvailability(countryId);

  const item = db.prepare("SELECT * FROM research_items WHERE key = ?").get(key) as
    | ResearchItemRow
    | undefined;
  if (!item) return { ok: false, error: "unknown research item" };

  const row = db
    .prepare("SELECT * FROM country_research WHERE country_id = ? AND research_item_id = ?")
    .get(countryId, item.id) as CountryResearchRow | undefined;
  if (!row) return { ok: false, error: "research row missing" };
  if (row.status === "completed") return { ok: false, error: "already completed" };
  if (row.status === "locked") return { ok: false, error: "prerequisites not met" };

  // Only one active slot: demote any other in_progress item back to available.
  db.prepare(
    `UPDATE country_research SET status = 'available'
     WHERE country_id = ? AND status = 'in_progress'`
  ).run(countryId);

  db.prepare(`UPDATE country_research SET status = 'in_progress' WHERE id = ?`).run(row.id);
  return { ok: true };
}

export interface ResearchTickResult {
  completedKey: string | null;
  ageAdvancedTo: AgeTier | null;
}

/**
 * Applies `researchOutput` points to the country's active research this tick,
 * applies effects on completion, and advances the country's age if the
 * current age's full research budget has been completed (balance doc §1).
 */
export function applyResearchProgress(countryId: number, researchOutput: number): ResearchTickResult {
  ensureRowsExist(countryId);

  const active = db
    .prepare(
      `SELECT cr.id, cr.progress_points, ri.id as item_id, ri.key, ri.cost_research_points, ri.effect_json, ri.age_tier
       FROM country_research cr JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ? AND cr.status = 'in_progress'`
    )
    .get(countryId) as
    | {
        id: number;
        progress_points: number;
        item_id: number;
        key: string;
        cost_research_points: number;
        effect_json: string;
        age_tier: string;
      }
    | undefined;

  if (!active) return { completedKey: null, ageAdvancedTo: null };

  const newProgress = active.progress_points + researchOutput;
  let completedKey: string | null = null;

  if (newProgress >= active.cost_research_points) {
    db.prepare(
      `UPDATE country_research SET status = 'completed', progress_points = ?, completed_at = datetime('now') WHERE id = ?`
    ).run(active.cost_research_points, active.id);

    applyEffects(countryId, JSON.parse(active.effect_json));
    completedKey = active.key;
  } else {
    db.prepare(`UPDATE country_research SET progress_points = ? WHERE id = ?`).run(
      newProgress,
      active.id
    );
  }

  const ageAdvancedTo = completedKey ? maybeAdvanceAge(countryId) : null;
  return { completedKey, ageAdvancedTo };
}

function applyEffects(countryId: number, effects: Record<string, number>) {
  if (effects.farming_tech_bonus) {
    db.prepare("UPDATE countries SET farming_tech = farming_tech + ? WHERE id = ?").run(
      effects.farming_tech_bonus,
      countryId
    );
  }
  if (effects.business_tech_bonus) {
    db.prepare("UPDATE countries SET business_tech = business_tech + ? WHERE id = ?").run(
      effects.business_tech_bonus,
      countryId
    );
  }
  if (effects.research_output_bonus) {
    db.prepare(
      "UPDATE countries SET research_output_bonus = research_output_bonus + ? WHERE id = ?"
    ).run(effects.research_output_bonus, countryId);
  }
  if (effects.military_tech_bonus) {
    db.prepare("UPDATE countries SET military_tech = military_tech + ? WHERE id = ?").run(
      effects.military_tech_bonus,
      countryId
    );
  }
}

/** balance doc §1: age advances once the current age's full research budget is completed. */
function maybeAdvanceAge(countryId: number): AgeTier | null {
  const country = db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
    | { current_age: AgeTier }
    | undefined;
  if (!country) return null;
  const current = country.current_age;
  if (current === "space") return null; // no next age

  const required = AGE_RESEARCH_REQUIRED[current];

  const completedInAge = db
    .prepare(
      `SELECT COALESCE(SUM(ri.cost_research_points), 0) as total
       FROM country_research cr JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ? AND ri.age_tier = ? AND cr.status = 'completed'`
    )
    .get(countryId, current) as { total: number };

  if (completedInAge.total >= required) {
    const next = nextAge(current);
    if (next) {
      db.prepare("UPDATE countries SET current_age = ? WHERE id = ?").run(next, countryId);
      return next;
    }
  }
  return null;
}
