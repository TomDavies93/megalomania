// world.ts
// Implements GDD §4 (World tab): Countries/Groups leaderboards, Records
// (top monuments plus biggest/richest/most-populated/strongest countries),
// and the World History time-series.

import { db } from "./db.js";
import { getTopMonuments } from "./cities.js";

export type CountrySort = "land" | "money" | "population" | "country_name";

// Whitelist: this value is interpolated into the SQL, so it must never come
// straight from user input.
const SORT_COLUMNS: Record<CountrySort, string> = {
  land: "land",
  money: "money",
  population: "population",
  country_name: "country_name",
};

export function listCountriesSorted(sort: CountrySort = "land", worldId?: number | null) {
  const column = SORT_COLUMNS[sort] ?? "land";
  // Item 1: leaderboards are per-world.
  const where = worldId !== undefined ? "WHERE world_id IS ?" : "";
  const params: any[] = worldId !== undefined ? [worldId, 20] : [20];
  return db
    .prepare(
      // power_score deliberately NOT selected: item 19 wants military secret,
      // and shipping it to every client made the UI-level hiding meaningless.
      `SELECT id, country_name, current_age, land, money, population, origin, world_id
       FROM countries ${where} ORDER BY ${column} DESC LIMIT ?`
    )
    .all(...params);
}

export function listGroupsSorted(limit = 20) {
  return db
    .prepare(
      `SELECT g.id, g.group_type, g.name, c.country_name as leader_name,
              (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) as member_count
       FROM groups g JOIN countries c ON c.id = g.leader_country_id
       ORDER BY member_count DESC LIMIT ?`
    )
    .all(limit);
}

export function getRecords(worldId?: number | null) {
  const where = worldId !== undefined ? "WHERE world_id IS ?" : "";
  const p: any[] = worldId !== undefined ? [worldId, 5] : [5];
  // Column names here are literals from this function only — never user input.
  const q = (col: string) =>
    db
      .prepare(`SELECT country_name, ${col} FROM countries ${where} ORDER BY ${col} DESC LIMIT ?`)
      .all(...p);
  return {
    biggest: q("land"),
    richest: q("money"),
    mostPopulated: q("population"),
    // No "strongest" list — that's military strength, which item 19 wants kept
    // secret and discoverable only by spying.
    topMonuments: getTopMonuments(worldId),
  };
}

export function getActiveWars(limit = 20) {
  return db
    .prepare(
      `SELECT b.id, b.occurred_at, ac.country_name as attacker_name, dc.country_name as defender_name,
              b.combat_ratio, b.land_captured
       FROM battles b
       JOIN countries ac ON ac.id = b.attacker_country_id
       JOIN countries dc ON dc.id = b.defender_country_id
       ORDER BY b.occurred_at DESC LIMIT ?`
    )
    .all(limit);
}

/** Called once per global tick — appends a row to the World History time series (GDD §4). */
export function recordHistorySnapshot() {
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(population),0) as pop, COALESCE(SUM(land),0) as land,
              COUNT(*) as count, COALESCE(SUM(power_score),0) as power
       FROM countries`
    )
    .get() as { pop: number; land: number; count: number; power: number };

  db.prepare(
    `INSERT INTO planet_history_snapshots
      (total_population, total_land, total_countries, total_military_power)
     VALUES (?, ?, ?, ?)`
  ).run(totals.pop, totals.land, totals.count, totals.power);
}

export function getHistory(limit = 100) {
  return db
    .prepare("SELECT * FROM planet_history_snapshots ORDER BY snapshot_at ASC LIMIT ?")
    .all(limit);
}

/**
 * Live world totals computed directly from the countries table (item 19 fix).
 * The World panel previously showed a stale value from the last history
 * snapshot, which could badly lag reality (e.g. showing 2,152 when a single
 * country already had ~20k). This always reflects the current state.
 */
export function getWorldTotals(worldId?: number | null) {
  const where = worldId !== undefined ? "WHERE world_id IS ?" : "";
  const params: any[] = worldId !== undefined ? [worldId] : [];
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(population),0) as total_population,
              COALESCE(SUM(land),0) as total_land,
              COUNT(*) as total_countries,
              COALESCE(SUM(power_score),0) as total_military_power
       FROM countries ${where}`
    )
    .get(...params) as {
    total_population: number;
    total_land: number;
    total_countries: number;
    total_military_power: number;
  };
  return totals;
}
