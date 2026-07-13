// mining.ts
// Implements GDD §3.4 and formulas doc §2.5. A mine's capacity_per_tick
// scales with tier; actual extraction each tick is capped by both capacity
// and remaining deposit (deposits are finite per formulas §2.5 and only
// replenish via acquiring new land, which isn't modeled as a distinct
// mechanic yet — conquest already grants land directly via Military).

import { db } from "./db.js";

export type MinableResource = "metal" | "gold" | "oil" | "uranium";

const MINE_BASE_COST: Record<MinableResource, number> = {
  metal: 150,
  oil: 180,
  gold: 220,
  uranium: 350,
};

const TIER_UPGRADE_MULTIPLIER = 1.8; // each tier costs progressively more

export interface MineSummary {
  resource: MinableResource;
  tier: number;
  capacity_per_tick: number;
  deposit_remaining: number;
  upgrade_cost: number;
}

export function getMines(countryId: number): MineSummary[] {
  const country = db
    .prepare(
      "SELECT metal_deposit, gold_deposit, oil_deposit, uranium_deposit FROM countries WHERE id = ?"
    )
    .get(countryId) as
    | { metal_deposit: number; gold_deposit: number; oil_deposit: number; uranium_deposit: number }
    | undefined;
  if (!country) return [];

  const existing = new Map(
    (
      db
        .prepare("SELECT resource, tier, capacity_per_tick FROM mines WHERE country_id = ?")
        .all(countryId) as unknown as { resource: MinableResource; tier: number; capacity_per_tick: number }[]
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
    return {
      resource,
      tier,
      capacity_per_tick: m?.capacity_per_tick ?? 0,
      deposit_remaining: depositCol[resource],
      upgrade_cost: MINE_BASE_COST[resource] * Math.pow(TIER_UPGRADE_MULTIPLIER, tier),
    };
  });
}

export function buildOrUpgradeMine(
  countryId: number,
  resource: MinableResource
): { ok: boolean; error?: string } {
  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };

  const existing = db
    .prepare("SELECT tier, capacity_per_tick FROM mines WHERE country_id = ? AND resource = ?")
    .get(countryId, resource) as { tier: number; capacity_per_tick: number } | undefined;

  const currentTier = existing?.tier ?? 0;
  const cost = MINE_BASE_COST[resource] * Math.pow(TIER_UPGRADE_MULTIPLIER, currentTier);

  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(cost, countryId);

  if (existing) {
    db.prepare(
      "UPDATE mines SET tier = tier + 1, capacity_per_tick = capacity_per_tick + 5 WHERE country_id = ? AND resource = ?"
    ).run(countryId, resource);
  } else {
    db.prepare(
      "INSERT INTO mines (country_id, resource, tier, capacity_per_tick) VALUES (?, ?, 1, 5)"
    ).run(countryId, resource);
  }

  return { ok: true };
}

/** Called once per tick per country — extracts min(capacity, deposit) into reserves. */
export function runMiningTick(countryId: number): Record<MinableResource, number> {
  const mines = db
    .prepare("SELECT resource, capacity_per_tick FROM mines WHERE country_id = ?")
    .all(countryId) as unknown as { resource: MinableResource; capacity_per_tick: number }[];

  const extracted: Record<MinableResource, number> = { metal: 0, gold: 0, oil: 0, uranium: 0 };

  for (const mine of mines) {
    const depositCol = `${mine.resource}_deposit`;
    const reserveCol = `${mine.resource}_reserve`;

    const country = db
      .prepare(`SELECT ${depositCol} as deposit FROM countries WHERE id = ?`)
      .get(countryId) as { deposit: number };

    const amount = Math.min(mine.capacity_per_tick, country.deposit);
    if (amount <= 0) continue;

    db.prepare(
      `UPDATE countries SET ${depositCol} = ${depositCol} - ?, ${reserveCol} = ${reserveCol} + ? WHERE id = ?`
    ).run(amount, amount, countryId);

    extracted[mine.resource] = amount;
  }

  return extracted;
}
