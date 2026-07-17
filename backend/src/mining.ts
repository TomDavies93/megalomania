// mining.ts
// Reworked for items 4 & 8: much larger deposits, extraction that scales with
// age, deposits that slowly REPLENISH over time (representing better prospecting
// tech), stepped capacity jumps as ages advance, and age-gating so oil unlocks
// in the industrial age and uranium in the modern age.

import { db } from "./db.js";
import { AGE_ORDER, ageIndex, ageMultiplier } from "./formulas.js";
import { effectsForCountry } from "./worlds.js";

export type MinableResource = "metal" | "gold" | "oil" | "uranium";

const MINE_BASE_COST: Record<MinableResource, number> = {
  metal: 1500,
  oil: 3000,
  gold: 2200,
  uranium: 6000,
};

// Age at which each resource becomes minable (item 4 & 8).
const RESOURCE_MIN_AGE: Record<MinableResource, string> = {
  metal: "stone",
  gold: "stone",
  oil: "industrial", // oil unlocks in the industrial age
  uranium: "modern", // uranium unlocks in the modern age
};

const TIER_UPGRADE_MULTIPLIER = 1.8;

// Deposits regenerate toward their ceiling, and — crucially — regenerate FASTER
// the more depleted they are, rather than at a flat rate.
//
// A flat rate is the wrong shape here: any flat value either sits above tier-1
// extraction (deposit pins to full and the on-screen number is dead) or below it
// (deposit only ever falls). Both earlier attempts landed on exactly 2x and then
// exactly 1x tier-1 extraction by coincidence, freezing the number solid.
//
// Regenerating proportionally to the shortfall gives each mine a natural
// equilibrium: mine harder and the deposit visibly falls and settles lower;
// ease off and it recovers. The number responds to the player's choices.
const REGEN_RATE = 0.004; // 0.4% of the SHORTFALL (max - current) per tick

const BASE_DEPOSIT: Record<MinableResource, number> = {
  metal: 500000,
  gold: 300000,
  oil: 400000,
  uranium: 150000,
};

/** The ceiling a deposit refills toward, which STEPS UP each age (item 8:
 *  "as technologies unlock these should jump as stepped amounts"). */
export function maxDeposit(resource: MinableResource, age: string): number {
  return BASE_DEPOSIT[resource] * ageMultiplier(age);
}

export interface MineSummary {
  resource: MinableResource;
  tier: number;
  capacity_per_tick: number;
  deposit_remaining: number;
  deposit_max: number;
  upgrade_cost: number;
  unlocked: boolean;
  min_age: string;
}

/** Runtime type guard — the HTTP layer hands us unvalidated path params. */
export function isMinableResource(v: unknown): v is MinableResource {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(RESOURCE_MIN_AGE, v);
}

export function resourceUnlocked(resource: MinableResource, age: string): boolean {
  const minAge = RESOURCE_MIN_AGE[resource];
  // An unknown resource has no min age; ageIndex(undefined) used to fall back to
  // 0, which made this return TRUE and let junk through to the SQL layer.
  if (minAge === undefined) return false;
  return ageIndex(age) >= ageIndex(minAge);
}

export function getMines(countryId: number): MineSummary[] {
  const country = db
    .prepare(
      "SELECT current_age, metal_deposit, gold_deposit, oil_deposit, uranium_deposit FROM countries WHERE id = ?"
    )
    .get(countryId) as
    | {
        current_age: string;
        metal_deposit: number;
        gold_deposit: number;
        oil_deposit: number;
        uranium_deposit: number;
      }
    | undefined;
  if (!country) return [];

  const existing = new Map(
    (
      db
        .prepare("SELECT resource, tier, capacity_per_tick FROM mines WHERE country_id = ?")
        .all(countryId) as unknown as {
        resource: MinableResource;
        tier: number;
        capacity_per_tick: number;
      }[]
    ).map((m) => [m.resource, m])
  );

  const depositCol: Record<MinableResource, number> = {
    metal: country.metal_deposit,
    gold: country.gold_deposit,
    oil: country.oil_deposit,
    uranium: country.uranium_deposit,
  };

  return (["metal", "gold", "oil", "uranium"] as MinableResource[]).map((resource) => {
    const m = existing.get(resource);
    const tier = m?.tier ?? 0;
    // Displayed capacity scales with age so higher ages mine much faster.
    const displayCapacity = (m?.capacity_per_tick ?? 0) * ageMultiplier(country.current_age);
    return {
      resource,
      tier,
      capacity_per_tick: displayCapacity,
      deposit_remaining: depositCol[resource],
      deposit_max: maxDeposit(resource, country.current_age),
      upgrade_cost:
        MINE_BASE_COST[resource] * Math.pow(TIER_UPGRADE_MULTIPLIER, tier) * ageMultiplier(country.current_age),
      unlocked: resourceUnlocked(resource, country.current_age),
      min_age: RESOURCE_MIN_AGE[resource],
    };
  });
}

export function buildOrUpgradeMine(
  countryId: number,
  resource: MinableResource
): { ok: boolean; error?: string } {
  // Guard first: an unrecognised resource previously slipped past the unlock
  // check, produced a NaN cost (so the funds check was skipped, since every
  // comparison with NaN is false) and only stopped at a NOT NULL constraint —
  // surfacing as a 500 rather than a clean validation error.
  if (!isMinableResource(resource)) {
    return { ok: false, error: `unknown resource: ${String(resource)}` };
  }

  const country = db
    .prepare("SELECT money, current_age FROM countries WHERE id = ?")
    .get(countryId) as { money: number; current_age: string } | undefined;
  if (!country) return { ok: false, error: "country not found" };

  if (!resourceUnlocked(resource, country.current_age)) {
    return {
      ok: false,
      error: `${resource} mining unlocks in the ${RESOURCE_MIN_AGE[resource]} age`,
    };
  }

  const existing = db
    .prepare("SELECT tier, capacity_per_tick FROM mines WHERE country_id = ? AND resource = ?")
    .get(countryId, resource) as { tier: number; capacity_per_tick: number } | undefined;

  const currentTier = existing?.tier ?? 0;
  const cost =
    MINE_BASE_COST[resource] * Math.pow(TIER_UPGRADE_MULTIPLIER, currentTier) * ageMultiplier(country.current_age);

  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(cost, countryId);

  // Base capacity per tier is larger now (item 8), and extraction is further
  // multiplied by age at mining time.
  if (existing) {
    db.prepare(
      "UPDATE mines SET tier = tier + 1, capacity_per_tick = capacity_per_tick + 200 WHERE country_id = ? AND resource = ?"
    ).run(countryId, resource);
  } else {
    db.prepare(
      "INSERT INTO mines (country_id, resource, tier, capacity_per_tick) VALUES (?, ?, 1, 200)"
    ).run(countryId, resource);
  }

  return { ok: true };
}

/** Once per tick per country: extract (scaled by age) and replenish deposits. */
export function runMiningTick(countryId: number): Record<MinableResource, number> {
  const country = db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
    | { current_age: string }
    | undefined;
  if (!country) return { metal: 0, gold: 0, oil: 0, uranium: 0 };

  const ageMult = ageMultiplier(country.current_age);

  const mines = db
    .prepare("SELECT resource, capacity_per_tick FROM mines WHERE country_id = ?")
    .all(countryId) as unknown as { resource: MinableResource; capacity_per_tick: number }[];

  const extracted: Record<MinableResource, number> = { metal: 0, gold: 0, oil: 0, uranium: 0 };

  for (const mine of mines) {
    if (!resourceUnlocked(mine.resource, country.current_age)) continue;
    const depositCol = `${mine.resource}_deposit`;
    const reserveCol = `${mine.resource}_reserve`;

    const row = db
      .prepare(`SELECT ${depositCol} as deposit FROM countries WHERE id = ?`)
      .get(countryId) as { deposit: number };

    // Item 1: ore richness varies by world — ice worlds are metal/uranium rich,
    // ocean worlds gold/oil rich, green worlds poorer in ore.
    const fx = effectsForCountry(countryId);
    const worldMult =
      mine.resource === "metal"
        ? fx.metal_mult
        : mine.resource === "gold"
        ? fx.gold_mult
        : mine.resource === "oil"
        ? fx.oil_mult
        : fx.uranium_mult;
    const capacity = mine.capacity_per_tick * ageMult * worldMult;
    const amount = Math.min(capacity, row.deposit);
    if (amount <= 0) continue;

    db.prepare(
      `UPDATE countries SET ${depositCol} = ${depositCol} - ?, ${reserveCol} = ${reserveCol} + ? WHERE id = ?`
    ).run(amount, amount, countryId);

    extracted[mine.resource] = amount;
  }

  // Replenishment: every unlocked deposit slowly refills toward its starting
  // maximum (better prospecting tech finds new veins), so mines aren't a
  // one-shot resource. Higher ages replenish faster.
  for (const resource of ["metal", "gold", "oil", "uranium"] as MinableResource[]) {
    if (!resourceUnlocked(resource, country.current_age)) continue;
    const depositCol = `${resource}_deposit`;
    const max = maxDeposit(resource, country.current_age);
    const row = db
      .prepare(`SELECT ${depositCol} as deposit FROM countries WHERE id = ?`)
      .get(countryId) as { deposit: number };
    if (row.deposit < max) {
      const shortfall = max - row.deposit;
      const refill = Math.min(shortfall, shortfall * REGEN_RATE);
      db.prepare(`UPDATE countries SET ${depositCol} = ${depositCol} + ? WHERE id = ?`).run(
        refill,
        countryId
      );
    }
  }

  return extracted;
}

/**
 * Item 8: when a country advances an age, its deposits JUMP by the step between
 * the old and new ceilings — new prospecting technology opening up reserves that
 * weren't reachable before. A resource that unlocks at this age (oil at
 * industrial, uranium at modern) starts full.
 * Returns the resources that visibly jumped, for the tick-event message.
 */
export function applyAgeDepositJump(countryId: number, newAge: string): MinableResource[] {
  const idx = ageIndex(newAge);
  const previousAge = idx > 0 ? AGE_ORDER[idx - 1] : newAge;
  const jumped: MinableResource[] = [];

  for (const resource of ["metal", "gold", "oil", "uranium"] as MinableResource[]) {
    if (!resourceUnlocked(resource, newAge)) continue;

    const depositCol = `${resource}_deposit`;
    const newMax = maxDeposit(resource, newAge);
    const row = db
      .prepare(`SELECT ${depositCol} as deposit FROM countries WHERE id = ?`)
      .get(countryId) as { deposit: number } | undefined;
    if (!row) continue;

    let next: number;
    if (!resourceUnlocked(resource, previousAge)) {
      // Just became minable this age — start it full.
      next = newMax;
    } else {
      const step = newMax - maxDeposit(resource, previousAge);
      next = Math.min(newMax, row.deposit + step);
    }

    if (next > row.deposit) {
      db.prepare(`UPDATE countries SET ${depositCol} = ? WHERE id = ?`).run(next, countryId);
      jumped.push(resource);
    }
  }
  return jumped;
}
