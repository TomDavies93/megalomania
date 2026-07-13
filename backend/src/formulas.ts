// formulas.ts
// Direct implementation of megalomania-balance-formulas.md §2 (Resources) and
// §3 (Population, Approval, Migration). Kept as pure functions so they're
// easy to unit test and easy to diff against the doc when we tune numbers.
// Comments reference the doc section each block implements.

export interface CountryState {
  money: number;
  land: number;
  metal_reserve: number;
  gold_reserve: number;
  oil_reserve: number;
  wood_reserve: number;
  uranium_reserve: number;
  food_reserve: number;

  soil: number;
  farming_tech: number;
  farmland_ratio_pct: number;

  population: number;
  approval_rating: number;

  tax_rate_pct: number;
  health_spend_pct: number;
  education_spend_pct: number;
  business_tech: number;
  research_output_bonus: number;
}

export interface TickResult {
  next: CountryState;
  events: string[];
  deltas: Partial<Record<keyof CountryState, number>>; // for the count-up UI
}

const BASE_YIELD = 1.0; // formulas §2.1 tuning constant, adjust after playtest to hit the ~30-day-to-Space pacing target
const AVG_INCOME_PER_CAPITA = 0.02; // fallback used only if a country has no jobs assigned yet

/** formulas.md §2.1 — Food production */
function computeFoodProduced(c: CountryState): number {
  const farmlandRatio = c.farmland_ratio_pct / 100;
  return c.soil * c.farming_tech * farmlandRatio * BASE_YIELD * 50; // scaled for readable numbers
}

/** formulas.md §2.1 — Food needed (1 food unit feeds 100 people/tick) */
function computeFoodNeeded(c: CountryState): number {
  return c.population * 0.01;
}

/** formulas.md §2.4 — farmland-below-80% trade-off */
function computeMigrationBonusFromFarmland(c: CountryState): number {
  const shortfall = Math.max(0, 80 - c.farmland_ratio_pct);
  return shortfall * 0.5; // extra migration pressure, applied in computeMigration
}

/**
 * formulas.md §2.6 — Tax revenue. `averageIncome` now comes from the real
 * Jobs system (jobs.ts computeAverageIncome) rather than a flat constant;
 * this function stays pure/testable by taking it as a parameter.
 */
function computeTaxRevenue(c: CountryState, averageIncome: number): number {
  const adjustedIncome = averageIncome * (1 + c.education_spend_pct / 100);
  return c.population * adjustedIncome * (c.tax_rate_pct / 100);
}

const BASE_RESEARCH = 2.2; // tuning constant, adjust after playtest to hit the ~30-day-to-Space pacing target

/** formulas.md §4 — Research output */
export function computeResearchOutput(c: CountryState): number {
  return BASE_RESEARCH * (1 + (c.education_spend_pct / 100) * 0.3) * c.research_output_bonus;
}

/** formulas.md §3 — Approval delta.
 *
 * Tuned for a Laffer-curve feel: tax above the ~20% baseline still hurts
 * approval (and, via migration, bleeds population over the following turns —
 * so over-taxing has real, compounding consequences), but the penalty is
 * gradual rather than a cliff, and heavy investment in Health/Education
 * meaningfully raises the tax level a country can sustain. The result is a
 * real trade-off: a well-funded "big government" can run 30–35% tax, while a
 * neglectful one is punished for the same rate — and pushing tax too high
 * still tips you past the peak into decline.
 */
function computeApprovalDelta(c: CountryState, foodDeficit: boolean): number {
  let delta = 0;
  delta -= (c.tax_rate_pct - 20) * 0.10; // tax above ~20% baseline hurts (gradual downslope)
  if (foodDeficit) delta -= 3; // large penalty while in food deficit
  delta += diminishingReturns(c.health_spend_pct) * 0.09; // services now meaningfully offset tax
  delta += diminishingReturns(c.education_spend_pct) * 0.07;
  return delta;
}

function diminishingReturns(spendPct: number): number {
  // simple sqrt curve for diminishing returns, per formulas doc's intent (not a fixed formula there yet)
  return Math.sqrt(Math.max(0, spendPct));
}

/** formulas.md §3 — Migration (asymmetric: emigration accelerates faster than immigration rewards) */
function computeMigration(c: CountryState, migrationBonus: number): number {
  const base =
    c.approval_rating >= 50
      ? (c.approval_rating - 50) * 0.0002
      : -(50 - c.approval_rating) * 0.0003;
  return c.population * base + migrationBonus;
}

/**
 * Runs a single hourly tick for one country, per the balance doc.
 * Deliberately does NOT touch mining, research, or military — this vertical
 * slice covers Agriculture / Jobs+Tax / People+Approval only, per the agreed
 * build order (GDD §13, step 1).
 */
export function runTick(c: CountryState, averageIncome: number): TickResult {
  const events: string[] = [];
  const next: CountryState = { ...c };

  // --- Agriculture, §2.1 ---
  const foodProduced = computeFoodProduced(c);
  const foodNeeded = computeFoodNeeded(c);
  const foodDeficit = foodProduced < foodNeeded;
  next.food_reserve = Math.max(0, c.food_reserve + foodProduced - foodNeeded);

  if (foodDeficit) {
    events.push("Food shortage: population is going hungry.");
    next.population = Math.round(c.population * 0.995); // 0.5%/tick loss, §2.1
  }

  // --- Tax / Money, §2.6 ---
  const taxRevenue = computeTaxRevenue(c, averageIncome);
  next.money = c.money + taxRevenue;

  // --- Approval, §3 ---
  const approvalDelta = computeApprovalDelta(c, foodDeficit);
  next.approval_rating = clamp(c.approval_rating + approvalDelta, 0, 100);
  if (next.approval_rating < 25 && c.approval_rating >= 25) {
    events.push("Unrest is spreading — approval has dropped below 25%.");
  }

  // --- Migration, §3 + §2.4 farmland trade-off ---
  const migrationBonus = computeMigrationBonusFromFarmland(c);
  const migrationDelta = computeMigration(next, migrationBonus);
  next.population = Math.max(0, Math.round(next.population + migrationDelta));

  // --- Wood regrowth (simplified for this slice), §2.3 ---
  const regrowth = (100 - c.farmland_ratio_pct) * 0.3;
  next.wood_reserve = c.wood_reserve + regrowth;

  const deltas: TickResult["deltas"] = {
    food_reserve: next.food_reserve - c.food_reserve,
    money: next.money - c.money,
    approval_rating: next.approval_rating - c.approval_rating,
    population: next.population - c.population,
    wood_reserve: next.wood_reserve - c.wood_reserve,
  };

  return { next, events, deltas };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
