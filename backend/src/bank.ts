// bank.ts
// Implements the Bank Group lending mechanic from GDD §6 / the Country tax
// page description ("take loans out from bank groups"). Any member of a
// Bank Group can request a loan against that group's pool; interest accrues
// on remaining_balance each tick. No fixed term — repay any time.

import { db } from "./db.js";

export function issueLoan(
  lenderGroupId: number,
  borrowerCountryId: number,
  principal: number,
  interestRatePct: number
): { ok: boolean; error?: string } {
  if (!Number.isFinite(principal) || principal <= 0) return { ok: false, error: "principal must be positive" };
  if (!Number.isFinite(interestRatePct) || interestRatePct < 0) return { ok: false, error: "interest rate must be non-negative" };

  const group = db.prepare("SELECT group_type FROM groups WHERE id = ?").get(lenderGroupId) as
    | { group_type: string }
    | undefined;
  if (!group) return { ok: false, error: "group not found" };
  if (group.group_type !== "bank") return { ok: false, error: "only bank groups can issue loans" };

  const isMember = db
    .prepare("SELECT 1 FROM group_members WHERE group_id = ? AND country_id = ?")
    .get(lenderGroupId, borrowerCountryId);
  if (!isMember) return { ok: false, error: "borrower must be a member of the lending bank group" };

  db.prepare(
    `INSERT INTO bank_loans (lender_group_id, borrower_country_id, principal, interest_rate_pct, remaining_balance)
     VALUES (?, ?, ?, ?, ?)`
  ).run(lenderGroupId, borrowerCountryId, principal, interestRatePct, principal);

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
