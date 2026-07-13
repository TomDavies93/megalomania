// world.ts
// Implements GDD §4 (World tab): Countries/Groups leaderboards, Records
// (top monuments plus biggest/richest/most-populated/strongest countries),
// and the World History time-series.

import { db } from "./db.js";
import { getTopMonuments } from "./cities.js";

export type CountrySort = "land" | "money" | "population" | "country_name";

export function listCountriesSorted(sort: CountrySort = "land", limit = 20) {
  const column = ["land", "money", "population", "country_name"].includes(sort) ? sort : "land";
  return db
    .prepare(
      `SELECT id, country_name, capital_city_name, current_age, land, money, population, power_score, origin
       FROM countries ORDER BY ${column} DESC LIMIT ?`
    )
    .all(limit);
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

export function getRecords() {
  const biggest = db
    .prepare("SELECT country_name, land FROM countries ORDER BY land DESC LIMIT 5")
    .all();
  const richest = db
    .prepare("SELECT country_name, money FROM countries ORDER BY money DESC LIMIT 5")
    .all();
  const mostPopulated = db
    .prepare("SELECT country_name, population FROM countries ORDER BY population DESC LIMIT 5")
    .all();
  const strongest = db
    .prepare("SELECT country_name, power_score FROM countries ORDER BY power_score DESC LIMIT 5")
    .all();
  const topMonuments = getTopMonuments(5);

  return { biggest, richest, mostPopulated, strongest, topMonuments };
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
