// BankPanel.tsx
// GDD §6 (Bank Groups lending). Kept minimal: view your loans, repay any
// amount toward the balance, and request a new one from any bank group
// you're a member of. Interest accrues automatically each tick (bank.ts
// accrueLoanInterest, called from the tick engine).

import { useEffect, useState } from "react";
import type { Country, LoanEntry, GroupSummary } from "./api";
import { getLoans, requestLoan, repayLoan, getCountryGroups, getCreditLimit } from "./api";

export function BankPanel({ country, refreshKey }: { country: Country; refreshKey: number }) {
  const [loans, setLoans] = useState<LoanEntry[]>([]);
  const [bankGroups, setBankGroups] = useState<GroupSummary[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<number | null>(null);
  const [principal, setPrincipal] = useState(100);
  const [credit, setCredit] = useState<{ max_loan: number; interest_rate_pct: number } | null>(null);
  const [repayAmounts, setRepayAmounts] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [l, g] = await Promise.all([getLoans(country.id), getCountryGroups(country.id)]);
    setLoans(l);
    setBankGroups(g.filter((gr) => gr.group_type === "bank"));
    getCreditLimit(country.id).then(setCredit).catch(() => {});
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  async function handleRequestLoan() {
    if (!selectedGroup) return;
    const r = await requestLoan(selectedGroup, country.id, principal);
    setNotice(r.ok ? "Loan issued." : r.error ?? "Failed");
    await refresh();
  }

  async function handleRepay(loanId: number) {
    const amount = repayAmounts[loanId] ?? 0;
    const r = await repayLoan(loanId, amount);
    setNotice(r.ok ? "Repayment applied." : r.error ?? "Failed");
    await refresh();
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-4">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Bank Loans</h2>

      {bankGroups.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          Join or found a Bank Group (unlocks in the Iron Age) via Diplomacy to borrow money.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedGroup ?? ""}
            onChange={(e) => setSelectedGroup(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">Borrow from…</option>
            {bankGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={principal}
            onChange={(e) => setPrincipal(Number(e.target.value))}
            placeholder="Principal"
            className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
          />
          <button
            onClick={handleRequestLoan}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Request Loan
          </button>
        </div>
      )}

      {bankGroups.length > 0 && credit && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Credit limit {Math.round(credit.max_loan).toLocaleString()} · interest{" "}
          {credit.interest_rate_pct}% (set by the bank, not by you). One loan at a time; let the
          balance reach 3x the principal and you default, costing approval and barring future loans.
        </p>
      )}

      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Your Loans</h3>
        <ul className="space-y-2">
          {loans.map((l) => (
            <li key={l.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 flex justify-between items-center">
              <span>
                {l.group_name}: {l.remaining_balance.toFixed(2)} owed ({l.interest_rate_pct}% interest, {l.status})
              </span>
              {l.status === "active" && (
                <span className="flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    value={repayAmounts[l.id] ?? 0}
                    onChange={(e) => setRepayAmounts((prev) => ({ ...prev, [l.id]: Number(e.target.value) }))}
                    className="w-16 bg-black/20 border border-white/10 rounded px-1 py-0.5"
                  />
                  <button onClick={() => handleRepay(l.id)} className="text-[var(--accent-primary)] hover:underline">
                    Repay
                  </button>
                </span>
              )}
            </li>
          ))}
          {loans.length === 0 && <li className="text-xs text-[var(--text-muted)]">No loans yet.</li>}
        </ul>
      </div>

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}
