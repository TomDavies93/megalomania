// intelligence.ts
// Implements the Intelligence/Spying section: gated behind researching
// 'spying' (checked at the API layer against country_research), reveals a
// target's Military/Resources/Power/WMD snapshot, and unlocks Missions
// (sabotage/steal) only against countries you've already spied on.

import { db } from "./db.js";

const SPY_SUCCESS_BASE = 0.75; // tuning constant — flat success rate for this slice

export function hasSpyingResearch(countryId: number): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM country_research cr
       JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ? AND ri.key = 'spying' AND cr.status = 'completed'`
    )
    .get(countryId);
  return !!row;
}

export function spyOnCountry(
  spyingCountryId: number,
  targetCountryId: number
): { ok: boolean; error?: string; report?: unknown } {
  if (spyingCountryId === targetCountryId) return { ok: false, error: "cannot spy on yourself" };
  if (!hasSpyingResearch(spyingCountryId)) {
    return { ok: false, error: "spying research not yet completed" };
  }

  const success = Math.random() < SPY_SUCCESS_BASE;
  if (!success) {
    return { ok: false, error: "your spy was caught and the mission failed" };
  }

  const target = db
    .prepare(
      `SELECT money, land, metal_reserve, gold_reserve, oil_reserve, uranium_reserve, power_score
       FROM countries WHERE id = ?`
    )
    .get(targetCountryId) as
    | {
        money: number;
        land: number;
        metal_reserve: number;
        gold_reserve: number;
        oil_reserve: number;
        uranium_reserve: number;
        power_score: number;
      }
    | undefined;
  if (!target) return { ok: false, error: "target not found" };

  const wmdCount = db
    .prepare(
      `SELECT COALESCE(SUM(cu.count), 0) as total FROM country_units cu
       JOIN unit_types ut ON ut.id = cu.unit_type_id
       WHERE cu.country_id = ? AND ut.role = 'special_weapon'`
    )
    .get(targetCountryId) as { total: number };

  const report = {
    resources: {
      money: target.money,
      metal: target.metal_reserve,
      gold: target.gold_reserve,
      oil: target.oil_reserve,
      uranium: target.uranium_reserve,
    },
    military_power_score: target.power_score,
    land: target.land,
    wmd_count: wmdCount.total,
  };

  db.prepare(
    "INSERT INTO spy_reports (spying_country_id, target_country_id, revealed_data_json) VALUES (?, ?, ?)"
  ).run(spyingCountryId, targetCountryId, JSON.stringify(report));

  return { ok: true, report };
}

export function getSpyReports(spyingCountryId: number) {
  return db
    .prepare(
      `SELECT sr.id, sr.target_country_id, c.country_name as target_name, sr.revealed_data_json, sr.created_at
       FROM spy_reports sr JOIN countries c ON c.id = sr.target_country_id
       WHERE sr.spying_country_id = ?
       ORDER BY sr.created_at DESC LIMIT 20`
    )
    .all(spyingCountryId);
}

const MISSION_TYPES = [
  "sabotage_power",
  "sabotage_mine",
  "sabotage_wmd_launcher",
  "steal_wmd",
  "steal_resource",
  "steal_tech",
] as const;
export type MissionType = (typeof MISSION_TYPES)[number];

/** Missions require a prior successful spy report against the same target (GDD: "must first spy on the country"). */
export function launchMission(
  spyingCountryId: number,
  targetCountryId: number,
  missionType: MissionType
): { ok: boolean; error?: string } {
  if (!MISSION_TYPES.includes(missionType)) return { ok: false, error: "unknown mission type" };

  const priorReport = db
    .prepare(
      "SELECT 1 FROM spy_reports WHERE spying_country_id = ? AND target_country_id = ?"
    )
    .get(spyingCountryId, targetCountryId);
  if (!priorReport) {
    return { ok: false, error: "you must successfully spy on this target before running missions against it" };
  }

  const success = Math.random() < SPY_SUCCESS_BASE * 0.6; // missions are riskier than plain spying
  const status = success ? "success" : "failed";

  db.prepare(
    `INSERT INTO intelligence_missions (spying_country_id, target_country_id, mission_type, status, executed_at)
     VALUES (?, ?, ?, ?, datetime('now'))`
  ).run(spyingCountryId, targetCountryId, missionType, status);

  if (success) {
    applyMissionEffect(spyingCountryId, targetCountryId, missionType);
  }

  return { ok: success, error: success ? undefined : "mission failed" };
}

function applyMissionEffect(spyingCountryId: number, targetCountryId: number, missionType: MissionType) {
  const STEAL_AMOUNT = 20;
  switch (missionType) {
    case "steal_resource": {
      const target = db.prepare("SELECT metal_reserve FROM countries WHERE id = ?").get(targetCountryId) as {
        metal_reserve: number;
      };
      const amount = Math.min(STEAL_AMOUNT, target.metal_reserve);
      db.prepare("UPDATE countries SET metal_reserve = metal_reserve - ? WHERE id = ?").run(amount, targetCountryId);
      db.prepare("UPDATE countries SET metal_reserve = metal_reserve + ? WHERE id = ?").run(amount, spyingCountryId);
      break;
    }
    case "sabotage_mine": {
      db.prepare(
        "UPDATE mines SET capacity_per_tick = MAX(0, capacity_per_tick - 3) WHERE country_id = ?"
      ).run(targetCountryId);
      break;
    }
    case "sabotage_power": {
      // No dedicated Power-plant entity exists yet in this build; the
      // mechanically meaningful stand-in is a direct hit to business_tech,
      // since that's what drives income/industry in the current model —
      // representing disrupted industrial output from a power outage.
      db.prepare(
        "UPDATE countries SET business_tech = MAX(0.5, business_tech - 0.1) WHERE id = ?"
      ).run(targetCountryId);
      break;
    }
    case "sabotage_wmd_launcher": {
      // Destroys a portion of the target's special_weapon stockpile —
      // the closest real equivalent to disabling a launcher without a
      // dedicated launcher-entity in this build.
      const rows = db
        .prepare(
          `SELECT cu.id, cu.count FROM country_units cu
           JOIN unit_types ut ON ut.id = cu.unit_type_id
           WHERE cu.country_id = ? AND ut.role = 'special_weapon'`
        )
        .all(targetCountryId) as unknown as { id: number; count: number }[];
      for (const r of rows) {
        const destroyed = Math.ceil(r.count * 0.5);
        db.prepare("UPDATE country_units SET count = count - ? WHERE id = ?").run(destroyed, r.id);
      }
      break;
    }
    case "steal_wmd": {
      const targetWmd = db
        .prepare(
          `SELECT cu.id, cu.count, cu.unit_type_id FROM country_units cu
           JOIN unit_types ut ON ut.id = cu.unit_type_id
           WHERE cu.country_id = ? AND ut.role = 'special_weapon' AND cu.count > 0
           LIMIT 1`
        )
        .get(targetCountryId) as { id: number; count: number; unit_type_id: number } | undefined;
      if (targetWmd) {
        db.prepare("UPDATE country_units SET count = count - 1 WHERE id = ?").run(targetWmd.id);
        db.prepare(
          `INSERT INTO country_units (country_id, unit_type_id, count) VALUES (?, ?, 1)
           ON CONFLICT(country_id, unit_type_id) DO UPDATE SET count = count + 1`
        ).run(spyingCountryId, targetWmd.unit_type_id);
      }
      break;
    }
    case "steal_tech": {
      // Per formulas §4's restart rule (also honored for trade): stolen
      // research is marked 'acquired_inactive', not silently completed —
      // the spying country must still spend its own research output to
      // actually finish it, matching how traded tech already behaves.
      const candidate = db
        .prepare(
          `SELECT ri.id, ri.key FROM country_research cr
           JOIN research_items ri ON ri.id = cr.research_item_id
           WHERE cr.country_id = ? AND cr.status = 'completed'
           AND ri.id NOT IN (
             SELECT research_item_id FROM country_research WHERE country_id = ? AND status = 'completed'
           )
           ORDER BY RANDOM() LIMIT 1`
        )
        .get(targetCountryId, spyingCountryId) as { id: number; key: string } | undefined;

      if (candidate) {
        db.prepare(
          `INSERT INTO country_research (country_id, research_item_id, status)
           VALUES (?, ?, 'acquired_inactive')
           ON CONFLICT(country_id, research_item_id) DO UPDATE SET status = 'acquired_inactive'`
        ).run(spyingCountryId, candidate.id);
      }
      break;
    }
    default:
      break;
  }
}

export function getMissions(countryId: number) {
  return db
    .prepare(
      `SELECT im.id, im.target_country_id, c.country_name as target_name, im.mission_type, im.status, im.created_at
       FROM intelligence_missions im JOIN countries c ON c.id = im.target_country_id
       WHERE im.spying_country_id = ?
       ORDER BY im.created_at DESC LIMIT 20`
    )
    .all(countryId);
}
