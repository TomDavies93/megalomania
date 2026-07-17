// formulas.ts
// Economy core. Reworked for the "grand & exponential" feel: population grows
// toward a food-supported capacity, resources and wages scale exponentially by
// age, food only runs short when the RESERVE is empty (not when a single tick
// dips negative), and tax income is a real function of population x wage x rate.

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

  current_age: string;

  // Item 1: modifiers from the world this country lives on. Defaulted to 1 so
  // any caller that doesn't supply them behaves exactly as before.
  world_food_mult?: number;
  world_wood_mult?: number;
  world_research_mult?: number;
}

export interface TickResult {
  next: CountryState;
  events: string[];
  deltas: Partial<Record<keyof CountryState, number>>;
}

export const AGE_ORDER = [
  "stone", "bronze", "iron", "medieval",
  "renaissance", "industrial", "modern", "space",
] as const;

const AGE_ECONOMY_MULTIPLIER: Record<string, number> = {
  stone: 1, bronze: 3, iron: 9, medieval: 27,
  renaissance: 80, industrial: 240, modern: 720, space: 2160,
};

export function ageMultiplier(age: string): number {
  return AGE_ECONOMY_MULTIPLIER[age] ?? 1;
}

export function ageIndex(age: string): number {
  const i = (AGE_ORDER as readonly string[]).indexOf(age);
  return i < 0 ? 0 : i;
}

export const STARTING_POPULATION = 1000000;

// Sized so that the WORST viable start still feeds the 1,000,000 starting
// population with headroom. Worst case is the low end of the soil roll (0.7) on
// an ice world (food x0.75): 0.7 * 0.8 * 31000 * 0.75 = 13,020/tick, i.e. a
// capacity of ~1.30M against a 1.00M start.
//
// This was 18750, which was correct until world modifiers landed — at 18750 an
// ice world with soil below ~0.889 had a food capacity UNDER the starting
// population, so roughly a third of ice-world players would have spawned into
// the exact doom loop item 5 fixed. Raising the constant keeps every
// world/soil combination survivable while preserving the spread between them
// (worst ~1.3M capacity, best ~4.2M on a good ocean roll).
const FOOD_PER_FARMLAND_UNIT = 31000;

function computeFoodProduced(c: CountryState): number {
  const farmlandRatio = c.farmland_ratio_pct / 100;
  const base = c.soil * c.farming_tech * farmlandRatio;
  return (
    base * FOOD_PER_FARMLAND_UNIT * ageMultiplier(c.current_age) * (c.world_food_mult ?? 1)
  );
}

function computeFoodNeeded(c: CountryState): number {
  return c.population * 0.01;
}

function computeFoodCapacity(c: CountryState): number {
  return computeFoodProduced(c) / 0.01;
}

export function computeAverageWage(c: CountryState): number {
  const ageWage = 0.5 * ageMultiplier(c.current_age);
  const educationBoost = 1 + (c.education_spend_pct / 100) * 0.8;
  const businessBoost = c.business_tech;
  return ageWage * educationBoost * businessBoost;
}

function computeTaxRevenue(c: CountryState): number {
  const wage = computeAverageWage(c);
  return c.population * wage * (c.tax_rate_pct / 100);
}

// Item 4: research output used to be FLAT at ~2.2/tick while the points needed
// per age climbed 100 -> 700. So stone took ~45 ticks but industrial took ~192
// and modern ~245 — the late-game drag you hit. Output now starts far higher and
// also grows with the age, so early ages take a few hours and later ages stay
// meaningful without becoming a slog.
//
// Rough pacing at default education (see AGE_RESEARCH_REQUIRED):
//   stone ~8 ticks, bronze ~11, iron ~12, medieval ~17, renaissance ~20,
//   industrial ~25, modern ~30  => a full run in ~2400 pts / ~5 days.
const BASE_RESEARCH = 12;
const RESEARCH_AGE_STEP = 0.15; // +15% output per age advanced

export function computeResearchOutput(c: CountryState): number {
  const ageBoost = 1 + ageIndex(c.current_age) * RESEARCH_AGE_STEP;
  return (
    BASE_RESEARCH *
    (1 + (c.education_spend_pct / 100) * 0.3) *
    c.research_output_bonus *
    ageBoost *
    (c.world_research_mult ?? 1)
  );
}

function computeApprovalDelta(c: CountryState, starving: boolean): number {
  let delta = 0;
  delta -= (c.tax_rate_pct - 20) * 0.1;
  if (starving) delta -= 3;
  delta += diminishingReturns(c.health_spend_pct) * 0.09;
  delta += diminishingReturns(c.education_spend_pct) * 0.07;
  return delta;
}

function diminishingReturns(spendPct: number): number {
  return Math.sqrt(Math.max(0, spendPct));
}

/**
 * Name the dominant reason approval is falling, in the player's terms, with the
 * lever to pull. Mirrors the terms in computeApprovalDelta.
 */
function approvalCause(c: CountryState, starving: boolean): string {
  if (starving) return "Your people are starving - raise farmland allocation urgently.";

  const taxPain = (c.tax_rate_pct - 20) * 0.1; // >0 means tax is hurting
  const healthGain = diminishingReturns(c.health_spend_pct) * 0.09;
  const eduGain = diminishingReturns(c.education_spend_pct) * 0.07;
  const services = healthGain + eduGain;

  if (taxPain > 0 && taxPain > services) {
    return `Your ${c.tax_rate_pct}% tax rate is unpopular and services aren't offsetting it - fund health and education, or lower taxes.`;
  }
  if (taxPain > 0) {
    return `Your ${c.tax_rate_pct}% tax rate is weighing on morale.`;
  }
  return "Underfunded health and education are costing you goodwill.";
}

export function runTick(c: CountryState): TickResult {
  const events: string[] = [];
  const next: CountryState = { ...c };

  // Food: only starve when the RESERVE is empty (item 6)
  const foodProduced = computeFoodProduced(c);
  const foodNeeded = computeFoodNeeded(c);
  const netFood = foodProduced - foodNeeded;
  const newReserve = c.food_reserve + netFood;
  const starving = newReserve <= 0;
  next.food_reserve = Math.max(0, newReserve);

  if (starving) {
    events.push("Food shortage: the reserves are empty and people are going hungry.");
    next.population = Math.round(c.population * 0.99);
  } else if (netFood < 0 && c.food_reserve > 0) {
    const ticksLeft = c.food_reserve / -netFood;
    if (ticksLeft < 12) {
      events.push("Food reserves are running low - consider raising farmland allocation.");
    }
  }

  // Tax
  const taxRevenue = computeTaxRevenue(c);
  next.money = c.money + taxRevenue;

  // Approval
  const approvalDelta = computeApprovalDelta(c, starving);
  next.approval_rating = clamp(c.approval_rating + approvalDelta, 0, 100);

  // Warn EARLY and say WHY. A tick is an hour, so a player who sets a bad
  // policy and checks back tomorrow has burned 24 ticks. Previously the only
  // notice fired at 25% — by which point the country is already spiralling and
  // it reads as an obituary rather than a warning. These fire once, on the way
  // down through each threshold, and name the actual cause so they're
  // actionable.
  if (approvalDelta < 0) {
    const crossed = (level: number) => next.approval_rating < level && c.approval_rating >= level;
    const cause = approvalCause(c, starving);
    if (crossed(50)) {
      events.push(`Approval is slipping below 50%. ${cause}`);
    } else if (crossed(35)) {
      events.push(`Approval has fallen below 35% and is still dropping. ${cause}`);
    }
  }
  if (next.approval_rating < 25 && c.approval_rating >= 25) {
    events.push(
      `Unrest is spreading - approval has dropped below 25%. ${approvalCause(c, starving)} If this continues your regime will collapse.`
    );
  }

  // Population grows toward food-supported capacity (item 5 fix)
  if (!starving) {
    const capacity = computeFoodCapacity(c);
    const approvalFactor = (next.approval_rating - 50) / 50;
    const headroom = (capacity - c.population) / Math.max(capacity, 1);
    const growthRate = 0.02 * approvalFactor + 0.03 * Math.max(0, headroom) * (approvalFactor > -0.5 ? 1 : 0);
    next.population = Math.max(0, Math.round(c.population * (1 + growthRate)));
    // Population may never sit far above what the land can feed — but it must
    // EASE down to that ceiling, never snap to it. Snapping deleted a whole
    // country in one tick when farmland hit 0% (capacity 0 -> hardCap 0).
    // Capped at 3%/tick, so a bad setting is survivable and recoverable.
    const hardCap = Math.round(capacity * 1.05);
    if (next.population > hardCap) {
      next.population = Math.max(hardCap, Math.round(next.population * 0.97));
    }
  }

  // Wood regrowth
  const regrowth =
    (100 - c.farmland_ratio_pct) * 0.3 * ageMultiplier(c.current_age) * (c.world_wood_mult ?? 1);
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
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}
