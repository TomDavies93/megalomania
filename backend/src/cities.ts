// cities.ts
// Implements GDD §3.3. Monuments cost scales with height_tier; tourism
// income is small and mostly a status symbol, per the FAQ. Every country
// gets an automatic capital city row on creation (see server.ts).

import { db } from "./db.js";
import { ageMultiplier } from "./formulas.js";

const MONUMENT_BASE_COST = 100;
const TOURISM_PER_TIER = 0.5; // income per tick per size level

// Each additional monument in the same city costs exponentially more. This
// existed in the original design and was dropped during the size rework — with
// a flat cost, a rich player could spam +1-approval monuments every tick and
// hold approval at 100 under any policy, which defeats the whole tax/approval
// tension. Restored, and now stacks with the size multiplier.
const MONUMENT_CROWDING_MULTIPLIER = 1.6;

// Item 12: the player chooses a monument SIZE. Bigger = much higher cost, but a
// proportionally bigger tourism income and a one-off approval boost.
export const MONUMENT_SIZES: Record<
  string,
  { label: string; sizeLevel: number; costFactor: number; approvalBoost: number }
> = {
  small: { label: "Small Monument", sizeLevel: 1, costFactor: 1, approvalBoost: 1 },
  grand: { label: "Grand Monument", sizeLevel: 3, costFactor: 4, approvalBoost: 3 },
  wonder: { label: "Great Wonder", sizeLevel: 6, costFactor: 12, approvalBoost: 6 },
};

function monumentCost(sizeKey: string, age: string, existingInCity: number): number {
  const size = MONUMENT_SIZES[sizeKey];
  if (!size) return NaN;
  return Math.round(
    MONUMENT_BASE_COST *
      size.costFactor *
      ageMultiplier(age) *
      Math.pow(MONUMENT_CROWDING_MULTIPLIER, existingInCity)
  );
}

/** Size options priced for a specific city (cost rises with how many monuments
 *  that city already has). cityId omitted -> price as if the city were empty. */
export function getMonumentSizeOptions(countryAge: string, cityId?: number) {
  const existing = cityId
    ? ((db.prepare("SELECT COUNT(*) as count FROM monuments WHERE city_id = ?").get(cityId) as
        | { count: number }
        | undefined)?.count ?? 0)
    : 0;
  const mult = ageMultiplier(countryAge);
  return Object.entries(MONUMENT_SIZES).map(([key, s]) => ({
    key,
    label: s.label,
    size_level: s.sizeLevel,
    cost: monumentCost(key, countryAge, existing),
    tourism_per_tick: Math.round(s.sizeLevel * TOURISM_PER_TIER * mult * 100) / 100,
    approval_boost: s.approvalBoost,
    existing_in_city: existing,
  }));
}

export function createCapitalCity(countryId: number, cityName: string) {
  db.prepare(
    "INSERT INTO cities (country_id, name, is_capital, has_harbour_port) VALUES (?, ?, 1, 1)"
  ).run(countryId, cityName);
}

export function getCities(countryId: number) {
  return db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM monuments m WHERE m.city_id = c.id) as monument_count
       FROM cities c WHERE c.country_id = ?`
    )
    .all(countryId);
}

export function buildCity(countryId: number, name: string, hasHarbourPort: boolean): { ok: boolean; error?: string } {
  db.prepare("INSERT INTO cities (country_id, name, has_harbour_port) VALUES (?, ?, ?)").run(
    countryId,
    name,
    hasHarbourPort ? 1 : 0
  );
  return { ok: true };
}

export function repairCity(cityId: number, countryId: number, amount: number): { ok: boolean; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "repair amount must be positive" };
  const cost = amount * 2; // simple repair cost, tuning constant
  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(cost, countryId);
  db.prepare(
    "UPDATE cities SET condition_pct = MIN(100, condition_pct + ?) WHERE id = ? AND country_id = ?"
  ).run(amount, cityId, countryId);
  return { ok: true };
}

export function getMonuments(countryId: number) {
  return db
    .prepare(
      `SELECT mo.*, c.name as city_name FROM monuments mo
       JOIN cities c ON c.id = mo.city_id
       WHERE c.country_id = ?`
    )
    .all(countryId);
}

export function buildMonument(
  cityId: number,
  countryId: number,
  name: string,
  size: string = "small"
): { ok: boolean; error?: string } {
  const city = db.prepare("SELECT id FROM cities WHERE id = ? AND country_id = ?").get(cityId, countryId);
  if (!city) return { ok: false, error: "city not found" };

  const sizeDef = MONUMENT_SIZES[size];
  if (!sizeDef) return { ok: false, error: "invalid monument size" };

  const country = db
    .prepare("SELECT money, current_age, approval_rating FROM countries WHERE id = ?")
    .get(countryId) as { money: number; current_age: string; approval_rating: number } | undefined;
  if (!country) return { ok: false, error: "country not found" };

  const mult = ageMultiplier(country.current_age);
  const existing = (db
    .prepare("SELECT COUNT(*) as count FROM monuments WHERE city_id = ?")
    .get(cityId) as { count: number }).count;
  const cost = monumentCost(size, country.current_age, existing);
  if (!Number.isFinite(cost)) return { ok: false, error: "invalid monument size" };
  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  const tourism = Math.round(sizeDef.sizeLevel * TOURISM_PER_TIER * mult * 100) / 100;
  const newApproval = Math.min(100, country.approval_rating + sizeDef.approvalBoost);

  db.prepare("UPDATE countries SET money = money - ?, approval_rating = ? WHERE id = ?").run(
    cost,
    newApproval,
    countryId
  );
  db.prepare(
    "INSERT INTO monuments (city_id, name, height_tier, tourism_income_per_tick) VALUES (?, ?, ?, ?)"
  ).run(cityId, name, sizeDef.sizeLevel, tourism);

  return { ok: true };
}

/** Called once per tick — applies total tourism income across all of a country's monuments. */
export function applyTourismIncome(countryId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(mo.tourism_income_per_tick), 0) as total
       FROM monuments mo JOIN cities c ON c.id = mo.city_id
       WHERE c.country_id = ?`
    )
    .get(countryId) as { total: number };

  if (row.total > 0) {
    db.prepare("UPDATE countries SET money = money + ? WHERE id = ?").run(row.total, countryId);
  }
  return row.total;
}

/** Records for the "biggest/best monuments" world leaderboard, GDD §4. */
export function getTopMonuments(worldId?: number | null, limit = 5) {
  // Item 1: monument records are per-world like the rest of the leaderboards.
  const where = worldId !== undefined ? "WHERE c.world_id IS ?" : "";
  const params: any[] = worldId !== undefined ? [worldId, limit] : [limit];
  return db
    .prepare(
      `SELECT mo.name, mo.height_tier, c.country_name, ci.name as city_name
       FROM monuments mo
       JOIN cities ci ON ci.id = mo.city_id
       JOIN countries c ON c.id = ci.country_id
       ${where}
       ORDER BY mo.height_tier DESC
       LIMIT ?`
    )
    .all(...params);
}
