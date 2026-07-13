// cities.ts
// Implements GDD §3.3. Monuments cost scales with height_tier; tourism
// income is small and mostly a status symbol, per the FAQ. Every country
// gets an automatic capital city row on creation (see server.ts).

import { db } from "./db.js";

const MONUMENT_BASE_COST = 100;
const MONUMENT_COST_MULTIPLIER = 1.6; // each additional height tier costs more
const TOURISM_PER_TIER = 0.5; // income per tick per height tier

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
  name: string
): { ok: boolean; error?: string } {
  const city = db.prepare("SELECT id FROM cities WHERE id = ? AND country_id = ?").get(cityId, countryId);
  if (!city) return { ok: false, error: "city not found" };

  const existingTiers = db
    .prepare("SELECT COUNT(*) as count FROM monuments WHERE city_id = ?")
    .get(cityId) as { count: number };
  const nextTier = existingTiers.count + 1;
  const cost = MONUMENT_BASE_COST * Math.pow(MONUMENT_COST_MULTIPLIER, nextTier - 1);

  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(cost, countryId);
  db.prepare(
    "INSERT INTO monuments (city_id, name, height_tier, tourism_income_per_tick) VALUES (?, ?, ?, ?)"
  ).run(cityId, name, nextTier, nextTier * TOURISM_PER_TIER);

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
export function getTopMonuments(limit = 5) {
  return db
    .prepare(
      `SELECT mo.name, mo.height_tier, c.country_name, ci.name as city_name
       FROM monuments mo
       JOIN cities ci ON ci.id = mo.city_id
       JOIN countries c ON c.id = ci.country_id
       ORDER BY mo.height_tier DESC
       LIMIT ?`
    )
    .all(limit);
}
