// military.ts
// Implements GDD §6 (Military) and formulas doc §5 (Combat), scoped to LAND
// domain only for this slice (see unitData.ts). Four things live here:
// unit roster/purchasing, power score, attack matchmaking (with your
// widening-band timer addition), and battle resolution.

import { db } from "./db.js";
import { getGroupBenefits } from "./diplomacy.js";
import { ageMultiplier } from "./formulas.js";

interface UnitTypeRow {
  id: number;
  key: string;
  display_name: string;
  domain: string;
  role: "attack" | "defence" | "special_weapon";
  attack_stat: number;
  defence_stat: number;
  health_stat: number;
  speed_stat: number;
  cost_money: number;
  required_research_key: string | null;
}

export interface RosterEntry {
  key: string;
  display_name: string;
  role: string;
  attack_stat: number;
  defence_stat: number;
  health_stat: number;
  speed_stat: number;
  cost_money: number;
  unlocked: boolean;
  owned_count: number;
}

export function getUnitRoster(countryId: number): RosterEntry[] {
  const units = db.prepare("SELECT * FROM unit_types").all() as unknown as UnitTypeRow[];
  const completedKeys = new Set(
    (
      db
        .prepare(
          `SELECT ri.key FROM country_research cr
           JOIN research_items ri ON ri.id = cr.research_item_id
           WHERE cr.country_id = ? AND cr.status = 'completed'`
        )
        .all(countryId) as unknown as { key: string }[]
    ).map((r) => r.key)
  );
  const owned = new Map(
    (
      db
        .prepare(
          `SELECT unit_type_id, count FROM country_units WHERE country_id = ?`
        )
        .all(countryId) as unknown as { unit_type_id: number; count: number }[]
    ).map((r) => [r.unit_type_id, r.count])
  );

  return units.map((u) => ({
    key: u.key,
    display_name: u.display_name,
    role: u.role,
    attack_stat: u.attack_stat,
    defence_stat: u.defence_stat,
    health_stat: u.health_stat,
    speed_stat: u.speed_stat,
    cost_money: u.cost_money,
    unlocked: u.required_research_key === null || completedKeys.has(u.required_research_key),
    owned_count: owned.get(u.id) ?? 0,
  }));
}

export function buyUnits(
  countryId: number,
  unitKey: string,
  quantity: number
): { ok: boolean; error?: string } {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, error: "quantity must be a positive whole number" };
  }

  const unit = db.prepare("SELECT * FROM unit_types WHERE key = ?").get(unitKey) as
    | UnitTypeRow
    | undefined;
  if (!unit) return { ok: false, error: "unknown unit" };

  if (unit.required_research_key) {
    const completed = db
      .prepare(
        `SELECT 1 FROM country_research cr
         JOIN research_items ri ON ri.id = cr.research_item_id
         WHERE cr.country_id = ? AND ri.key = ? AND cr.status = 'completed'`
      )
      .get(countryId, unit.required_research_key);
    if (!completed) return { ok: false, error: "required research not completed" };
  }

  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };

  // Unit prices are stored as flat stone-age values. Mines and monuments scale
  // their costs by age; units did not — so as the economy grew exponentially,
  // armies became effectively free (at the space age you could afford ~8.9
  // BILLION of the priciest unit). Scale them the same way everything else
  // scales, so military spending stays a real decision at every age.
  const buyerAge = (db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
    | { current_age: string }
    | undefined)?.current_age ?? "stone";
  const totalCost = unit.cost_money * quantity * ageMultiplier(buyerAge);
  if (country.money < totalCost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(totalCost, countryId);
  db.prepare(
    `INSERT INTO country_units (country_id, unit_type_id, count) VALUES (?, ?, ?)
     ON CONFLICT(country_id, unit_type_id) DO UPDATE SET count = count + excluded.count`
  ).run(countryId, unit.id, quantity);

  recomputePowerScore(countryId);
  return { ok: true };
}

/** formulas.md §5.1 — PowerScore = (Land * 0.4) + (MilitaryStrength * 0.6) */
export function recomputePowerScore(countryId: number) {
  const country = db.prepare("SELECT land FROM countries WHERE id = ?").get(countryId) as
    | { land: number }
    | undefined;
  if (!country) return;

  const strengthRow = db
    .prepare(
      `SELECT COALESCE(SUM((ut.attack_stat + ut.defence_stat) * cu.count), 0) as strength,
              COALESCE(SUM(CASE WHEN ut.role = 'attack' THEN cu.count ELSE 0 END), 0) as attack_units,
              COALESCE(SUM(CASE WHEN ut.role = 'defence' THEN cu.count ELSE 0 END), 0) as defence_units
       FROM country_units cu JOIN unit_types ut ON ut.id = cu.unit_type_id
       WHERE cu.country_id = ?`
    )
    .get(countryId) as { strength: number; attack_units: number; defence_units: number };

  const powerScore = country.land * 0.4 + strengthRow.strength * 0.6;
  const hasMilitary = strengthRow.attack_units + strengthRow.defence_units > 0;

  // A collapsed AI-neutral country is leaderless and defenceless — it must
  // stay attackable regardless of military so it can actually be conquered
  // (GDD §3: "open to conquest"). Without this it would have no units,
  // hence is_attackable=0, hence be permanently un-raidable dead land.
  const originRow = db.prepare("SELECT origin FROM countries WHERE id = ?").get(countryId) as
    | { origin: string }
    | undefined;
  const isCollapsedAi = originRow?.origin === "ai_neutral_pool";

  db.prepare("UPDATE countries SET power_score = ?, is_attackable = ? WHERE id = ?").run(
    powerScore,
    hasMilitary || isCollapsedAi ? 1 : 0,
    countryId
  );
}

interface TargetCandidate {
  id: number;
  country_name: string;
  power_score: number;
  origin: string;
}

/** formulas.md §5.1 — matchmaking band, widened by the no-target streak timer. */
export function getAttackTargets(countryId: number): TargetCandidate[] {
  const self = db
    .prepare("SELECT power_score, no_target_streak_ticks, world_id FROM countries WHERE id = ?")
    .get(countryId) as
    | { power_score: number; no_target_streak_ticks: number; world_id: number | null }
    | undefined;
  if (!self) return [];

  const windows = Math.floor(self.no_target_streak_ticks / 24);
  const lowerMultiplier = Math.max(0.05, 0.5 - 0.1 * windows);
  const upperMultiplier = 2.0 + 0.5 * windows;

  const lowerBound = self.power_score * lowerMultiplier;
  const upperBound = self.power_score * upperMultiplier;

  // Item 1: you can only ever attack countries on YOUR world.
  return db
    .prepare(
      `SELECT id, country_name, power_score, origin FROM countries
       WHERE id != ? AND is_attackable = 1 AND power_score BETWEEN ? AND ?
         AND world_id IS ?
       ORDER BY power_score ASC`
    )
    .all(countryId, lowerBound, upperBound, self.world_id) as unknown as TargetCandidate[];
}

/** Called once per tick for every country — tracks the widening-band timer. */
export function updateTargetStreak(countryId: number) {
  const targets = getAttackTargets(countryId);
  if (targets.length === 0) {
    db.prepare(
      "UPDATE countries SET no_target_streak_ticks = no_target_streak_ticks + 1 WHERE id = ?"
    ).run(countryId);
  } else {
    db.prepare("UPDATE countries SET no_target_streak_ticks = 0 WHERE id = ?").run(countryId);
  }
}

const BASE_CASUALTY = 0.15; // formulas §5.2 tuning constant
const BASE_LAND_CAPTURE = 4; // formulas §5.2 tuning constant, small relative to typical land ~100

function normalizeHealth(avgHealth: number): number {
  return Math.min(1, Math.max(0, avgHealth / 50));
}

interface CombatUnitsSummary {
  effectivePower: number; // sum(stat * count) for the relevant stat
  avgHealthNormalized: number;
  avgSpeed: number;
  totalCount: number;
}

function summarizeUnits(
  countryId: number,
  role: "attack" | "defence",
  domain: "land" | "sea" | "air"
): CombatUnitsSummary {
  const statCol = role === "attack" ? "attack_stat" : "defence_stat";
  const row = db
    .prepare(
      `SELECT
        COALESCE(SUM(ut.${statCol} * cu.count), 0) as effective_power,
        COALESCE(SUM(ut.health_stat * cu.count), 0) as health_weighted,
        COALESCE(SUM(ut.speed_stat * cu.count), 0) as speed_weighted,
        COALESCE(SUM(cu.count), 0) as total_count
       FROM country_units cu JOIN unit_types ut ON ut.id = cu.unit_type_id
       WHERE cu.country_id = ? AND ut.role = ? AND ut.domain = ?`
    )
    .get(countryId, role, domain) as {
    effective_power: number;
    health_weighted: number;
    speed_weighted: number;
    total_count: number;
  };

  const avgHealth = row.total_count > 0 ? row.health_weighted / row.total_count : 0;
  const avgSpeed = row.total_count > 0 ? row.speed_weighted / row.total_count : 0;

  return {
    effectivePower: row.effective_power,
    avgHealthNormalized: normalizeHealth(avgHealth),
    avgSpeed,
    totalCount: row.total_count,
  };
}

function applyCasualties(
  countryId: number,
  role: "attack" | "defence",
  domain: "land" | "sea" | "air",
  casualtyRate: number
) {
  const rows = db
    .prepare(
      `SELECT cu.id, cu.count FROM country_units cu
       JOIN unit_types ut ON ut.id = cu.unit_type_id
       WHERE cu.country_id = ? AND ut.role = ? AND ut.domain = ?`
    )
    .all(countryId, role, domain) as unknown as { id: number; count: number }[];

  const update = db.prepare("UPDATE country_units SET count = ? WHERE id = ?");
  for (const r of rows) {
    const survivors = Math.max(0, Math.floor(r.count * (1 - casualtyRate)));
    update.run(survivors, r.id);
  }
}

export interface BattleResult {
  ok: boolean;
  error?: string;
  combatRatio?: number;
  landCaptured?: number;
  reportText?: string;
}

const DOMAINS: ("land" | "sea" | "air")[] = ["land", "sea", "air"];

/**
 * formulas.md §5.2 — battle resolution, resolves instantly on attack.
 * Resolved independently PER DOMAIN: if the attacker has zero units in a
 * given domain, that domain's defenders are untouched entirely — this is
 * the hard-counter rule from the recovered guide ("if your enemy has air
 * units and you have nothing that can attack them your attack will grind
 * to a halt"), not just a stat penalty.
 */
export function resolveAttack(attackerId: number, defenderId: number): BattleResult {
  const validTargets = getAttackTargets(attackerId);
  if (!validTargets.some((t) => t.id === defenderId)) {
    return { ok: false, error: "target is not within your current attack range" };
  }

  let anyEngagement = false;
  let totalLandCaptured = 0;
  const domainReports: string[] = [];
  const combatRatios: number[] = [];

  for (const domain of DOMAINS) {
    const attackerUnits = summarizeUnits(attackerId, "attack", domain);
    if (attackerUnits.totalCount === 0) continue; // hard counter: cannot engage this domain at all

    anyEngagement = true;
    const defenderUnits = summarizeUnits(defenderId, "defence", domain);
    const attackerMilTech = (db.prepare("SELECT military_tech FROM countries WHERE id = ?").get(attackerId) as { military_tech: number } | undefined)?.military_tech ?? 1;
    const defenderMilTech = (db.prepare("SELECT military_tech FROM countries WHERE id = ?").get(defenderId) as { military_tech: number } | undefined)?.military_tech ?? 1;
    const defenderGroupBonus = 1 + getGroupBenefits(defenderId).military_defence_bonus_pct / 100;
    const effectiveAttack = attackerUnits.effectivePower * attackerMilTech;
    const effectiveDefence = Math.max(1, defenderUnits.effectivePower * defenderMilTech * defenderGroupBonus);
    const combatRatio = effectiveAttack / effectiveDefence;
    combatRatios.push(combatRatio);

    const attackerCasualtyRate = clamp01(
      BASE_CASUALTY * (1 / combatRatio) * (1 - attackerUnits.avgHealthNormalized)
    );
    const defenderCasualtyRate = clamp01(
      BASE_CASUALTY * combatRatio * (1 - defenderUnits.avgHealthNormalized)
    );

    const speedSum = attackerUnits.avgSpeed + defenderUnits.avgSpeed || 1;
    const landCaptured =
      BASE_LAND_CAPTURE *
      (attackerUnits.avgSpeed / speedSum) *
      Math.min(2, Math.max(0, combatRatio));

    applyCasualties(attackerId, "attack", domain, attackerCasualtyRate);
    applyCasualties(defenderId, "defence", domain, defenderCasualtyRate);
    totalLandCaptured += landCaptured;

    domainReports.push(
      `${domain}: ratio ${combatRatio.toFixed(2)}, attacker lost ${(attackerCasualtyRate * 100).toFixed(
        1
      )}%, defender lost ${(defenderCasualtyRate * 100).toFixed(1)}%`
    );
  }

  if (!anyEngagement) {
    return { ok: false, error: "you have no attack units capable of engaging any of the defender's domains" };
  }

  const defenderLand = db.prepare("SELECT land FROM countries WHERE id = ?").get(defenderId) as
    | { land: number }
    | undefined;
  const actualLandCaptured = Math.min(totalLandCaptured, defenderLand?.land ?? 0);

  db.prepare("UPDATE countries SET land = land - ? WHERE id = ?").run(actualLandCaptured, defenderId);
  db.prepare("UPDATE countries SET land = land + ? WHERE id = ?").run(actualLandCaptured, attackerId);
  db.prepare("UPDATE countries SET no_target_streak_ticks = 0 WHERE id = ?").run(attackerId);

  recomputePowerScore(attackerId);
  recomputePowerScore(defenderId);

  const avgCombatRatio = combatRatios.reduce((a, b) => a + b, 0) / combatRatios.length;
  const reportText = `${domainReports.join(". ")}. Total land captured: ${actualLandCaptured.toFixed(2)}.`;

  db.prepare(
    `INSERT INTO battles
      (attacker_country_id, defender_country_id, combat_ratio, land_captured,
       attacker_casualties_json, defender_casualties_json, report_text)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    attackerId,
    defenderId,
    avgCombatRatio,
    actualLandCaptured,
    JSON.stringify({ domains_engaged: domainReports.length }),
    JSON.stringify({ domains_engaged: domainReports.length }),
    reportText
  );

  return { ok: true, combatRatio: avgCombatRatio, landCaptured: actualLandCaptured, reportText };
}

// --- WMDs / Special Weapons, GDD §6 ---
// Previously purchasable but completely non-functional — combat resolution
// only ever processed 'attack'/'defence' role units. Fixed here: a
// dedicated launch path that consumes one special_weapon unit, deals
// direct population/military damage, degrades the target's Soil (nuclear
// winter, formulas §2.1), and raises Contamination (decays each tick in
// tickEngine.ts, faster with the Decontamination research per the FAQ).

export interface WmdResult {
  ok: boolean;
  error?: string;
  reportText?: string;
}

export function launchWmd(attackerId: number, defenderId: number, unitKey: string): WmdResult {
  const validTargets = getAttackTargets(attackerId);
  if (!validTargets.some((t) => t.id === defenderId)) {
    return { ok: false, error: "target is not within your current attack range" };
  }

  const unit = db
    .prepare("SELECT id, attack_stat FROM unit_types WHERE key = ? AND role = 'special_weapon'")
    .get(unitKey) as { id: number; attack_stat: number } | undefined;
  if (!unit) return { ok: false, error: "unknown special weapon" };

  const owned = db
    .prepare("SELECT count FROM country_units WHERE country_id = ? AND unit_type_id = ?")
    .get(attackerId, unit.id) as { count: number } | undefined;
  if (!owned || owned.count < 1) return { ok: false, error: "you have none of this weapon in stock" };

  db.prepare(
    "UPDATE country_units SET count = count - 1 WHERE country_id = ? AND unit_type_id = ?"
  ).run(attackerId, unit.id);

  // Damage scales off the weapon's attack_stat (Fire Bomb = 500), applied
  // as direct population loss, a Soil hit (nuclear winter), and a
  // Contamination spike — not run through the normal combat-ratio formula,
  // since a WMD is meant to bypass conventional defence entirely.
  // Population loss must be PROPORTIONAL. It used to be `attack_stat * 2`, an
  // absolute head count balanced for the old 1,000-person countries — after the
  // population rescale a Fire Bomb killed 0.1% of a starting country and
  // 0.0003% of a space-age one, i.e. nothing. A strike is now devastating
  // (~20% of the population for a Fire Bomb) but never an instant win.
  const defender = db
    .prepare("SELECT population FROM countries WHERE id = ?")
    .get(defenderId) as { population: number } | undefined;
  const targetPop = defender?.population ?? 0;
  const lossFraction = Math.min(0.35, unit.attack_stat / 2500);
  const populationLoss = Math.round(targetPop * lossFraction);
  const soilDamage = Math.min(0.3, unit.attack_stat / 2000);
  const contaminationSpike = Math.min(100, unit.attack_stat / 5);

  db.prepare(
    `UPDATE countries SET
      population = MAX(0, population - ?),
      soil = MAX(0.1, soil - ?),
      contamination_level = MIN(100, contamination_level + ?)
     WHERE id = ?`
  ).run(populationLoss, soilDamage, contaminationSpike, defenderId);

  recomputePowerScore(defenderId);

  const reportText = `WMD strike: ${populationLoss.toLocaleString()} population lost, soil degraded, contamination level raised.`;

  db.prepare(
    `INSERT INTO battles
      (attacker_country_id, defender_country_id, combat_ratio, land_captured, report_text)
     VALUES (?, ?, NULL, 0, ?)`
  ).run(attackerId, defenderId, reportText);

  return { ok: true, reportText };
}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}
