// tickEngine.ts
// Orchestrates one hourly tick across all countries. In production this is
// what a scheduled job (e.g. a Railway cron / BullMQ repeatable job) calls
// once an hour, per the decision log ("real server-side hourly cron
// regardless of login" — GDD §2.3 amendment). Exposed here also as a
// manually-triggered API endpoint purely so this vertical slice is testable
// without waiting an hour between demos.

import { db, nextTickNumber, advancePlanetTick } from "./db.js";
import { runTick, computeResearchOutput, type CountryState } from "./formulas.js";
import { getGroupBenefits } from "./diplomacy.js";
import { applyResearchProgress } from "./research.js";
import { recomputePowerScore, updateTargetStreak } from "./military.js";
import { runMiningTick, applyAgeDepositJump } from "./mining.js";
import { effectsForCountry } from "./worlds.js";
import { accrueLoanInterest } from "./bank.js";
import { applyTourismIncome } from "./cities.js";
import { recordHistorySnapshot } from "./world.js";
import { postSystemNews } from "./news.js";

/** FAQ: contamination decays naturally, faster with Decontamination research. */
function decayContamination(countryId: number) {
  const hasDecon = db
    .prepare(
      `SELECT 1 FROM country_research cr JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ? AND ri.key = 'decontamination' AND cr.status = 'completed'`
    )
    .get(countryId);
  const decayRate = hasDecon ? 0.15 : 0.05;
  db.prepare(
    "UPDATE countries SET contamination_level = MAX(0, contamination_level - contamination_level * ?) WHERE id = ?"
  ).run(decayRate, countryId);
}

const REGIME_COLLAPSE_APPROVAL_THRESHOLD = 10;
const REGIME_COLLAPSE_TICKS_REQUIRED = 48; // balance doc §3

function rowToState(row: any): CountryState {
  return {
    money: row.money,
    land: row.land,
    metal_reserve: row.metal_reserve,
    gold_reserve: row.gold_reserve,
    oil_reserve: row.oil_reserve,
    wood_reserve: row.wood_reserve,
    uranium_reserve: row.uranium_reserve,
    food_reserve: row.food_reserve,
    soil: row.soil,
    farming_tech: row.farming_tech,
    farmland_ratio_pct: row.farmland_ratio_pct,
    population: row.population,
    approval_rating: row.approval_rating,
    tax_rate_pct: row.tax_rate_pct,
    health_spend_pct: row.health_spend_pct,
    education_spend_pct: row.education_spend_pct,
    business_tech: row.business_tech,
    research_output_bonus: row.research_output_bonus,
    current_age: row.current_age,
    // Item 1: the world's terrain modifiers ride along with the state so the
    // pure tick formulas stay pure.
    world_food_mult: row.__fx?.food_mult ?? 1,
    world_wood_mult: row.__fx?.wood_mult ?? 1,
    world_research_mult: row.__fx?.research_mult ?? 1,
  };
}

export function runGlobalTick() {
  const tickNumber = nextTickNumber();
  const countries = db.prepare("SELECT * FROM countries").all() as any[];

  const results: { countryId: number; events: string[] }[] = [];

  for (const row of countries) {
    // Attach this country's world effects before mapping to state.
    (row as any).__fx = effectsForCountry(row.id);
    const before = rowToState(row);
    const { next, events, deltas } = runTick(before);
    // NOTE: runMiningTick / applyTourismIncome / decayContamination write to
    // the DB directly, so they MUST run *after* the next-state UPDATE below —
    // running them before it meant the money write (computed from the stale
    // pre-tick snapshot) silently erased tourism income every tick. Audit fix.

    // --- Regime Collapse check, balance doc §3 + your neutral-AI-pool decision ---
    // Counts CONSECUTIVE ticks below the approval threshold. In production
    // one tick = one hour, so 48 ticks = the intended 48 hours; in the
    // manual-tick demo it also works (48 ticks triggers it) rather than
    // depending on wall-clock time, which never elapses between demo ticks.
    let belowTicks: number = row.approval_below_threshold_ticks ?? 0;
    let collapsed = false;

    if (next.approval_rating < REGIME_COLLAPSE_APPROVAL_THRESHOLD) {
      belowTicks += 1;
      if (belowTicks >= REGIME_COLLAPSE_TICKS_REQUIRED) {
        collapsed = true;
      }
    } else {
      belowTicks = 0;
    }

    if (collapsed) {
      events.push(
        "REGIME COLLAPSE: approval stayed critically low for 48+ ticks. Country reset to an AI-controlled neutral country, per balance doc §3."
      );
      postSystemNews(
        `${row.country_name} collapses`,
        `${row.country_name}'s government has collapsed after sustained unrest. The country is now unclaimed and AI-controlled, open to conquest.`
      );
      // Clean up organisations the country can no longer run: disband any
      // groups it led (removing their memberships too) and drop its
      // diplomatic relations. Otherwise players would be stuck in groups
      // with a defunct AI "leader" that can never act. Loans it borrowed
      // stay on record (its debt doesn't vanish); market orders it posted
      // stay live so buyers can still claim escrowed goods.
      const ledGroups = db
        .prepare("SELECT id FROM groups WHERE leader_country_id = ?")
        .all(row.id) as { id: number }[];
      for (const g of ledGroups) {
        db.prepare("DELETE FROM group_members WHERE group_id = ?").run(g.id);
        db.prepare("DELETE FROM groups WHERE id = ?").run(g.id);
      }
      db.prepare("DELETE FROM group_members WHERE country_id = ?").run(row.id);
      db.prepare("DELETE FROM country_relations WHERE country_id = ? OR related_country_id = ?").run(
        row.id,
        row.id
      );
      db.prepare(
        `UPDATE countries SET
          origin = 'ai_neutral_pool',
          land = land * 0.6,
          money = money * 0.5,
          metal_reserve = metal_reserve * 0.5,
          gold_reserve = gold_reserve * 0.5,
          oil_reserve = oil_reserve * 0.5,
          uranium_reserve = uranium_reserve * 0.5,
          approval_rating = 50,
          approval_below_threshold_ticks = 0,
          last_tick_processed_at = datetime('now')
        WHERE id = ?`
      ).run(row.id);
    } else {
      db.prepare(
        `UPDATE countries SET
          money = ?, food_reserve = ?, wood_reserve = ?,
          population = ?, approval_rating = ?,
          approval_below_threshold_ticks = ?,
          last_tick_processed_at = datetime('now')
        WHERE id = ?`
      ).run(
        next.money,
        next.food_reserve,
        next.wood_reserve,
        next.population,
        next.approval_rating,
        belowTicks,
        row.id
      );
    }

    // Direct-DB per-country mutations — safe to run now that the snapshot
    // -derived state has been written (see NOTE above).
    runMiningTick(row.id);
    applyTourismIncome(row.id);
    decayContamination(row.id);

    db.prepare(
      `INSERT INTO tick_log (country_id, tick_number, snapshot_json, events_json)
       VALUES (?, ?, ?, ?)`
    ).run(row.id, tickNumber, JSON.stringify(deltas), JSON.stringify(events));

    // --- Research progress, balance doc §4 (skipped for collapsed/AI countries this slice) ---
    if (!collapsed) {
      const groupBenefits = getGroupBenefits(row.id);
      const researchOutput =
        computeResearchOutput(next) * (1 + groupBenefits.research_bonus_pct / 100);
      const { completedKey, ageAdvancedTo } = applyResearchProgress(row.id, researchOutput);
      const researchEvents: string[] = [];
      if (completedKey) researchEvents.push(`Research completed: ${completedKey.replace(/_/g, " ")}.`);
      if (ageAdvancedTo) {
        const ageName = ageAdvancedTo.charAt(0).toUpperCase() + ageAdvancedTo.slice(1);
        // Item 8: new prospecting tech steps every deposit up to the new age's
        // ceiling (and opens oil/uranium when their age arrives).
        const jumped = applyAgeDepositJump(row.id, ageAdvancedTo);
        researchEvents.push(
          `A NEW AGE DAWNS! Your civilisation has advanced into the ${ageName} Age. New technologies, professions and greater prosperity await!`
        );
        if (jumped.length > 0) {
          researchEvents.push(
            `Prospectors report vastly larger ${jumped.join(", ")} reserves now within reach.`
          );
        }
        postSystemNews(
          `${row.country_name} enters the ${ageName} age`,
          `${row.country_name} has advanced into the ${ageName} age after completing sufficient research.`
        );
      }
      if (researchEvents.length > 0) {
        db.prepare(
          `INSERT INTO tick_log (country_id, tick_number, snapshot_json, events_json) VALUES (?, ?, '{}', ?)`
        ).run(row.id, tickNumber, JSON.stringify(researchEvents));
      }
    }

    results.push({ countryId: row.id, events });
  }

  // --- Military: power score + matchmaking streak, formulas §5.1 ---
  // Done as a second pass since power scores must all be current before
  // computing anyone's valid target band.
  for (const row of countries) {
    recomputePowerScore(row.id);
  }
  for (const row of countries) {
    updateTargetStreak(row.id);
  }

  accrueLoanInterest();
  recordHistorySnapshot();
  advancePlanetTick(tickNumber);
  pruneOldTickLogs(tickNumber);
  return { tickNumber, results };
}

/**
 * tick_log gains a row per country per tick and nothing ever removed them, so a
 * long season grew it without bound (60 countries over 3 months = ~130k rows,
 * ~25MB) and every dashboard load scanned more of it. The UI only ever reads the
 * last 20 ticks, so keeping a few hundred is generous. Runs cheaply: it's a
 * single indexed delete, and only every 50th tick.
 */
const TICK_LOG_RETENTION = 300;

function pruneOldTickLogs(currentTick: number) {
  if (currentTick % 50 !== 0) return;
  const cutoff = currentTick - TICK_LOG_RETENTION;
  if (cutoff <= 0) return;
  try {
    db.prepare("DELETE FROM tick_log WHERE tick_number < ?").run(cutoff);
    // planet_history_snapshots is one row per tick globally and getHistory()
    // already caps at 100, so trim it on the same schedule.
    db.prepare(
      `DELETE FROM planet_history_snapshots
       WHERE id NOT IN (SELECT id FROM planet_history_snapshots ORDER BY snapshot_at DESC LIMIT 500)`
    ).run();
  } catch (err) {
    console.warn("[tick] prune failed:", err);
  }
}
