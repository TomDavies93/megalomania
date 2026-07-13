// jobs.ts
// Implements GDD §3.5, replacing the AVG_INCOME_PER_CAPITA flat stand-in in
// formulas.ts with a real per-category employment model. Average Income is
// the workers-weighted mean of each assigned category's base_income
// (scaled by business_tech), which is what tax revenue is computed from.

import { db } from "./db.js";

const AGE_ORDER = ["stone", "bronze", "iron", "medieval", "renaissance", "industrial", "modern", "space"];
function ageIndex(age: string) {
  return AGE_ORDER.indexOf(age);
}

export interface JobCategoryRow {
  id: number;
  key: string;
  display_name: string;
  base_income: number;
  min_age: string;
}

export interface JobAssignment {
  key: string;
  display_name: string;
  base_income: number;
  unlocked: boolean;
  workers_assigned: number;
}

export function getJobs(countryId: number): JobAssignment[] {
  const country = db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
    | { current_age: string }
    | undefined;
  if (!country) return [];

  const categories = db.prepare("SELECT * FROM job_categories").all() as unknown as JobCategoryRow[];
  const assignments = new Map(
    (
      db
        .prepare("SELECT job_category_id, workers_assigned FROM country_jobs WHERE country_id = ?")
        .all(countryId) as unknown as { job_category_id: number; workers_assigned: number }[]
    ).map((a) => [a.job_category_id, a.workers_assigned])
  );

  return categories.map((c) => ({
    key: c.key,
    display_name: c.display_name,
    base_income: c.base_income,
    unlocked: ageIndex(c.min_age) <= ageIndex(country.current_age),
    workers_assigned: assignments.get(c.id) ?? 0,
  }));
}

/** Assigns workers to a category, capped by total population minus other assignments. */
export function assignWorkers(
  countryId: number,
  categoryKey: string,
  workers: number
): { ok: boolean; error?: string } {
  if (!Number.isInteger(workers) || workers < 0) return { ok: false, error: "workers must be a non-negative whole number" };

  const category = db.prepare("SELECT * FROM job_categories WHERE key = ?").get(categoryKey) as
    | JobCategoryRow
    | undefined;
  if (!category) return { ok: false, error: "unknown job category" };

  const country = db.prepare("SELECT population, current_age FROM countries WHERE id = ?").get(
    countryId
  ) as { population: number; current_age: string } | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (ageIndex(category.min_age) > ageIndex(country.current_age)) {
    return { ok: false, error: `${category.display_name} unlocks in the ${category.min_age} age` };
  }

  const otherAssigned = db
    .prepare(
      `SELECT COALESCE(SUM(workers_assigned), 0) as total FROM country_jobs
       WHERE country_id = ? AND job_category_id != ?`
    )
    .get(countryId, category.id) as { total: number };

  if (otherAssigned.total + workers > country.population) {
    return { ok: false, error: "not enough population for this assignment" };
  }

  db.prepare(
    `INSERT INTO country_jobs (country_id, job_category_id, workers_assigned) VALUES (?, ?, ?)
     ON CONFLICT(country_id, job_category_id) DO UPDATE SET workers_assigned = excluded.workers_assigned`
  ).run(countryId, category.id, workers);

  return { ok: true };
}

/** formulas.md §2.6 replacement for AVG_INCOME_PER_CAPITA — real jobs-weighted average. */
export function computeAverageIncome(countryId: number, businessTech: number): number {
  const rows = db
    .prepare(
      `SELECT jc.base_income, cj.workers_assigned
       FROM country_jobs cj JOIN job_categories jc ON jc.id = cj.job_category_id
       WHERE cj.country_id = ? AND cj.workers_assigned > 0`
    )
    .all(countryId) as unknown as { base_income: number; workers_assigned: number }[];

  const totalWorkers = rows.reduce((sum, r) => sum + r.workers_assigned, 0);
  if (totalWorkers === 0) return 0.01 * businessTech; // small idle-population baseline

  const weightedIncome = rows.reduce((sum, r) => sum + r.base_income * r.workers_assigned, 0);
  return (weightedIncome / totalWorkers) * 0.02 * businessTech; // scaled to match prior AVG_INCOME_PER_CAPITA magnitude
}
