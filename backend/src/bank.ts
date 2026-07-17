// bank.ts
// Implements the Bank Group lending mechanic from GDD §6 / the Country tax
// page description ("take loans out from bank groups"). Any member of a
// Bank Group can request a loan against that group's pool; interest accrues
// on remaining_balance each tick. No fixed term — repay any time.

import { db } from "./db.js";
import { ageMultiplier } from "./formulas.js";

// The interest rate is set by the HOUSE, never by the caller. It used to come
// straight from the request body, so a borrower could pass 0 — which meant the
// balance never grew, the 3x-principal default never triggered, and the whole
// enforcement mechanism below was dead code.
export const LOAN_INTEREST_RATE_PCT = 8;

// A bank group of one is just you lending to yourself. Require a real
// counterparty.
const MIN_BANK_GROUP_MEMBERS = 2;

/**
 * How much a country can borrow: roughly 10 ticks of its own tax revenue, with
 * an age-scaled floor so a low-tax country can still borrow something. Loans
 * used to be UNCAPPED — a player could mint a trillion in one call.
 */
export function maxLoanFor(countryId: number): number {
  const c = db
    .prepare(
      "SELECT population, current_age, tax_rate_pct, education_spend_pct, business_tech FROM countries WHERE id = ?"
    )
    .get(countryId) as
    | {
        population: number;
        current_age: string;
        tax_rate_pct: number;
        education_spend_pct: number;
        business_tech: number;
      }
    | undefined;
  if (!c) return 0;
  const mult = ageMultiplier(c.current_age);
  const avgWage = 0.5 * mult * (1 + (c.education_spend_pct / 100) * 0.8) * c.business_tech;
  const taxPerTick = c.population * avgWage * (c.tax_rate_pct / 100);
  const floor = 10000 * mult;
  const cap = Math.max(floor, taxPerTick * 10);
  return Math.round(cap);
}

export function issueLoan(
  lenderGroupId: number,
  borrowerCountryId: number,
  principal: number,
  _ignoredInterestRatePct?: number
): { ok: boolean; error?: string } {
  if (!Number.isFinite(principal) || principal <= 0) return { ok: false, error: "principal must be positive" };

  const group = db.prepare("SELECT group_type FROM groups WHERE id = ?").get(lenderGroupId) as
    | { group_type: string }
    | undefined;
  if (!group) return { ok: false, error: "group not found" };
  if (group.group_type !== "bank") return { ok: false, error: "only bank groups can issue loans" };

  const isMember = db
    .prepare("SELECT 1 FROM group_members WHERE group_id = ? AND country_id = ?")
    .get(lenderGroupId, borrowerCountryId);
  if (!isMember) return { ok: false, error: "borrower must be a member of the lending bank group" };

  // Distinct OWNERS, not member rows — otherwise a player spins up an alt
  // country, joins their own bank group, and self-lends anyway.
  const owners = (db
    .prepare(
      `SELECT COUNT(DISTINCT c.owner_user_id) as count
         FROM group_members gm JOIN countries c ON c.id = gm.country_id
        WHERE gm.group_id = ?`
    )
    .get(lenderGroupId) as { count: number }).count;
  if (owners < MIN_BANK_GROUP_MEMBERS) {
    return {
      ok: false,
      error: `a bank group needs at least ${MIN_BANK_GROUP_MEMBERS} different players before it can lend`,
    };
  }

  const existing = db
    .prepare("SELECT id FROM bank_loans WHERE borrower_country_id = ? AND status = 'active'")
    .get(borrowerCountryId);
  if (existing) return { ok: false, error: "you already have an active loan — repay it first" };

  const defaulted = db
    .prepare("SELECT id FROM bank_loans WHERE borrower_country_id = ? AND status = 'defaulted'")
    .get(borrowerCountryId);
  if (defaulted) return { ok: false, error: "you have defaulted on a previous loan and cannot borrow again" };

  const cap = maxLoanFor(borrowerCountryId);
  if (principal > cap) {
    return { ok: false, error: `loan too large — your credit limit is ${Math.round(cap).toLocaleString()}` };
  }

  db.prepare(
    `INSERT INTO bank_loans (lender_group_id, borrower_country_id, principal, interest_rate_pct, remaining_balance)
     VALUES (?, ?, ?, ?, ?)`
  ).run(lenderGroupId, borrowerCountryId, principal, LOAN_INTEREST_RATE_PCT, principal);

  db.prepare("UPDATE countries SET money = money + ? WHERE id = ?").run(principal, borrowerCountryId);

  return { ok: true };
}

export function repayLoan(loanId: number, amount: number): { ok: boolean; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "repayment amount must be a positive number" };
  }
  const loan = db.prepare("SELECT * FROM bank_loans WHERE id = ?").get(loanId) as
    | { id: number; borrower_country_id: number; remaining_balance: number; status: string }
    | undefined;
  if (!loan) return { ok: false, error: "loan not found" };
  if (loan.status !== "active") return { ok: false, error: "loan is not active" };

  const country = db
    .prepare("SELECT money FROM countries WHERE id = ?")
    .get(loan.borrower_country_id) as { money: number };
  if (country.money < amount) return { ok: false, error: "insufficient funds" };

  const newBalance = Math.max(0, loan.remaining_balance - amount);
  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(amount, loan.borrower_country_id);
  db.prepare(
    `UPDATE bank_loans SET remaining_balance = ?, status = CASE WHEN ? <= 0 THEN 'repaid' ELSE 'active' END WHERE id = ?`
  ).run(newBalance, newBalance, loanId);

  return { ok: true };
}

export function getLoansForCountry(countryId: number) {
  return db
    .prepare(
      `SELECT bl.id, bl.principal, bl.interest_rate_pct, bl.remaining_balance, bl.status, bl.issued_at,
              g.name as group_name
       FROM bank_loans bl JOIN groups g ON g.id = bl.lender_group_id
       WHERE bl.borrower_country_id = ?
       ORDER BY bl.issued_at DESC`
    )
    .all(countryId);
}

/** Called once per tick — accrues interest on all active loans. */
export function accrueLoanInterest() {
  const loans = db
    .prepare("SELECT id, remaining_balance, interest_rate_pct, principal, borrower_country_id FROM bank_loans WHERE status = 'active'")
    .all() as unknown as {
    id: number;
    remaining_balance: number;
    interest_rate_pct: number;
    principal: number;
    borrower_country_id: number;
  }[];

  const update = db.prepare("UPDATE bank_loans SET remaining_balance = ? WHERE id = ?");
  const markDefaulted = db.prepare("UPDATE bank_loans SET status = 'defaulted' WHERE id = ?");
  const applyApprovalPenalty = db.prepare(
    "UPDATE countries SET approval_rating = MAX(0, approval_rating - ?) WHERE id = ?"
  );

  const DEFAULT_THRESHOLD_MULTIPLIER = 3; // balance ballooning past 3x principal = default
  const DEFAULT_APPROVAL_PENALTY = 15; // one-time hit, per the "loans should have teeth" gap closed here

  for (const loan of loans) {
    const interest = loan.remaining_balance * (loan.interest_rate_pct / 100) * (1 / 720); // spread across ~30 days of hourly ticks
    const newBalance = loan.remaining_balance + interest;

    if (newBalance >= loan.principal * DEFAULT_THRESHOLD_MULTIPLIER) {
      update.run(newBalance, loan.id);
      markDefaulted.run(loan.id);
      applyApprovalPenalty.run(DEFAULT_APPROVAL_PENALTY, loan.borrower_country_id);
      // The lending group simply eats the loss in this slice — no
      // collections/collateral mechanic yet. Documented as a known
      // simplification rather than a bug.
    } else {
      update.run(newBalance, loan.id);
    }
  }
}
