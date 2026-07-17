// jobs.ts
// Auto-allocating workforce (item 9). Players no longer assign workers by hand:
// each tick the population is distributed across unlocked job categories,
// weighted by policy sliders (farmland -> farmers, education -> skilled jobs,
// health -> medical work) and shifting toward higher-paying jobs as ages
// unlock them. Wages scale with education and age (item 10).

import { db } from "./db.js";
import { ageIndex, ageMultiplier } from "./formulas.js";

export interface JobCategoryRow {
  id: number;
  key: string;
  display_name: string;
  base_income: number;
  min_age: string;
}

export interface JobBreakdown {
  key: string;
  display_name: string;
  base_income: number;
  unlocked: boolean;
  workers: number;
  share_pct: number;
  wage: number; // effective per-worker wage after age + education scaling
}

// Policy-driven weighting: how strongly each slider pulls workers toward a job.
// Returns a base weight for a job given the country's policies.
function jobWeight(
  key: string,
  farmlandPct: number,
  educationPct: number,
  healthPct: number,
  ageIdx: number,
  jobAgeIdx: number
): number {
  // Newer (higher-age) jobs get an increasing pull as the country advances,
  // so the workforce naturally migrates to higher-paying work over time.
  const recency = 1 + (jobAgeIdx / 7) * (ageIdx / 7) * 4;
  switch (key) {
    case "farmers":
      // Farmland allocation directly drives how many farmers you need.
      return (0.4 + (farmlandPct / 100) * 2.0) * 1;
    case "laborers":
      return 1.0 * recency;
    case "artisans":
      return 1.1 * recency;
    case "merchants":
      return 1.2 * recency * (1 + (educationPct / 100) * 0.5);
    case "clerks":
      // Education produces clerks/skilled admin.
      return 1.2 * recency * (1 + (educationPct / 100) * 1.2);
    case "industrialists":
      return 1.4 * recency * (1 + (educationPct / 100) * 0.8);
    case "technicians":
      // Highest-skill: strongly boosted by education.
      return 1.5 * recency * (1 + (educationPct / 100) * 1.5);
    default:
      return 1.0 * recency;
  }
}

/** Effective per-worker wage: base income x age scaling x education boost. */
function effectiveWage(baseIncome: number, age: string, educationPct: number): number {
  const ageScale = 0.5 * ageMultiplier(age);
  const educationBoost = 1 + (educationPct / 100) * 0.8; // item 10
  return baseIncome * ageScale * educationBoost;
}

/** Compute the current auto-allocated job breakdown for a country (read-only). */
export function getJobs(countryId: number): JobBreakdown[] {
  const country = db
    .prepare(
      "SELECT current_age, population, farmland_ratio_pct, education_spend_pct, health_spend_pct FROM countries WHERE id = ?"
    )
    .get(countryId) as
    | {
        current_age: string;
        population: number;
        farmland_ratio_pct: number;
        education_spend_pct: number;
        health_spend_pct: number;
      }
    | undefined;
  if (!country) return [];

  const categories = db
    .prepare("SELECT * FROM job_categories ORDER BY id")
    .all() as unknown as JobCategoryRow[];

  const ageIdx = ageIndex(country.current_age);
  const unlocked = categories.filter((c) => ageIndex(c.min_age) <= ageIdx);

  // Compute weights and normalise into worker counts.
  const weights = unlocked.map((c) => ({
    cat: c,
    weight: jobWeight(
      c.key,
      country.farmland_ratio_pct,
      country.education_spend_pct,
      country.health_spend_pct,
      ageIdx,
      ageIndex(c.min_age)
    ),
  }));
  const totalWeight = weights.reduce((s, w) => s + w.weight, 0) || 1;

  // ~90% of population is working-age/employed; keep it simple and readable.
  const workforce = Math.round(country.population * 0.9);

  return categories.map((c) => {
    const w = weights.find((x) => x.cat.id === c.id);
    const isUnlocked = ageIndex(c.min_age) <= ageIdx;
    const share = w ? w.weight / totalWeight : 0;
    const workers = isUnlocked ? Math.round(workforce * share) : 0;
    return {
      key: c.key,
      display_name: c.display_name,
      base_income: c.base_income,
      unlocked: isUnlocked,
      workers,
      share_pct: Math.round(share * 1000) / 10,
      wage: Math.round(effectiveWage(c.base_income, country.current_age, country.education_spend_pct) * 100) / 100,
    };
  });
}

/**
 * Average wage across the auto-allocated workforce. This is what tax is levied
 * on. Because allocation shifts toward higher-paying jobs as ages advance and
 * education rises, this figure climbs over the course of a game (items 10, 11).
 */
export function computeAverageIncome(countryId: number, _businessTech: number): number {
  const jobs = getJobs(countryId);
  const totalWorkers = jobs.reduce((s, j) => s + j.workers, 0);
  if (totalWorkers === 0) return 0;
  const weighted = jobs.reduce((s, j) => s + j.wage * j.workers, 0);
  return weighted / totalWorkers;
}
