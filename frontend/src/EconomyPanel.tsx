// EconomyPanel.tsx
// GDD §3.4 (Mining), §3.5 (Jobs), §3.3 (Cities & Monuments), and §4.1
// (Community Points). Kept in one compact panel since all four are small,
// closely related extensions of the Country economy loop rather than
// standalone systems in their own right.

import { useEffect, useState } from "react";
import type { Country, MineSummary, JobAssignment } from "./api";
import {
  getMines,
  buildMine,
  getJobs,
  assignWorkers,
  getCities,
  buildMonument,
  getMonuments,
  claimAdWatchReward,
  getRedemptionOptions,
  redeemCommunityPoints,
} from "./api";

export function EconomyPanel({ country, onChanged, refreshKey }: { country: Country; onChanged: () => void; refreshKey: number }) {
  const [mines, setMines] = useState<MineSummary[]>([]);
  const [jobs, setJobs] = useState<JobAssignment[]>([]);
  const [cities, setCities] = useState<any[]>([]);
  const [monuments, setMonuments] = useState<any[]>([]);
  const [monumentCity, setMonumentCity] = useState<number | null>(null);
  const [monumentName, setMonumentName] = useState("");
  const [redemptionOptions, setRedemptionOptions] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [m, j, c, mo, ro] = await Promise.all([
      getMines(country.id),
      getJobs(country.id),
      getCities(country.id),
      getMonuments(country.id),
      getRedemptionOptions(),
    ]);
    setMines(m);
    setJobs(j);
    setCities(c);
    setMonuments(mo);
    setRedemptionOptions(ro);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  async function handleBuildMine(resource: string) {
    setBusy(resource);
    const r = await buildMine(country.id, resource);
    setNotice(r.ok ? `${resource} mine upgraded.` : r.error ?? "Failed");
    await refresh();
    onChanged();
    setBusy(null);
  }

  async function handleAssign(key: string, workers: number) {
    const r = await assignWorkers(country.id, key, workers);
    if (!r.ok) setNotice(r.error ?? "Failed");
    await refresh();
    onChanged();
  }

  async function handleBuildMonument() {
    if (!monumentCity || !monumentName.trim()) return;
    const r = await buildMonument(monumentCity, country.id, monumentName);
    setNotice(r.ok ? "Monument built." : r.error ?? "Failed");
    setMonumentName("");
    await refresh();
    onChanged();
  }

  async function handleWatchAd() {
    const r = await claimAdWatchReward(country.id);
    setNotice(r.ok ? `Earned ${r.awarded} community points.` : r.error ?? "Failed");
    onChanged();
  }

  async function handleRedeem(key: string) {
    const r = await redeemCommunityPoints(country.id, key);
    setNotice(r.ok ? "Redeemed." : r.error ?? "Failed");
    await refresh();
    onChanged();
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
        Economy — Mining, Jobs, Cities &amp; Community
      </h2>

      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Mines</h3>
        <div className="grid sm:grid-cols-2 gap-2">
          {mines.map((m) => (
            <div key={m.resource} className="rounded-xl p-3 border border-white/10 bg-black/10">
              <div className="flex justify-between items-baseline">
                <span className="font-medium text-sm capitalize">{m.resource}</span>
                <span className="text-xs text-[var(--text-muted)]">Tier {m.tier}</span>
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-1">
                {m.capacity_per_tick}/tick · deposit {m.deposit_remaining.toFixed(0)} remaining
              </div>
              <button
                onClick={() => handleBuildMine(m.resource)}
                disabled={busy === m.resource}
                className="mt-2 text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50"
              >
                {busy === m.resource ? "Building…" : `${m.tier === 0 ? "Build" : "Upgrade"} (${m.upgrade_cost.toFixed(0)}💰)`}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Jobs — assign workers from your population of {country.population.toLocaleString()}
        </h3>
        <div className="space-y-2">
          {jobs.map((j) => (
            <div
              key={j.key}
              className={`flex items-center justify-between rounded-xl p-3 border ${
                j.unlocked ? "border-white/10" : "border-white/5 opacity-40"
              } bg-black/10`}
            >
              <div>
                <span className="text-sm font-medium">{j.display_name}</span>
                <span className="text-xs text-[var(--text-muted)] ml-2">income {j.base_income}/worker</span>
              </div>
              {j.unlocked && (
                <input
                  type="number"
                  min={0}
                  value={j.workers_assigned}
                  onChange={(e) => handleAssign(j.key, Number(e.target.value))}
                  className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
                />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Cities &amp; Monuments — mostly status symbols, with a small tourism income
        </h3>
        <ul className="space-y-1 mb-2">
          {cities.map((c) => (
            <li key={c.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 flex justify-between">
              <span>
                {c.name} {c.is_capital ? "(capital)" : ""} — condition {c.condition_pct.toFixed(0)}%
              </span>
              <span className="text-[var(--text-muted)]">{c.monument_count} monuments</span>
            </li>
          ))}
        </ul>
        <ul className="space-y-1 mb-2">
          {monuments.map((m) => (
            <li key={m.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
              {m.name} (tier {m.height_tier}) in {m.city_name} — {m.tourism_income_per_tick.toFixed(2)}/tick
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={monumentCity ?? ""}
            onChange={(e) => setMonumentCity(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">City…</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            value={monumentName}
            onChange={(e) => setMonumentName(e.target.value)}
            placeholder="Monument name"
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <button
            onClick={handleBuildMonument}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Build Monument
          </button>
        </div>
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Community Points — {country.community_points}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleWatchAd}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Watch Ad (+points, daily cap)
          </button>
          {Object.entries(redemptionOptions).map(([key, opt]) => (
            <button
              key={key}
              onClick={() => handleRedeem(key)}
              className="text-xs rounded-full px-3 py-1 bg-black/20 hover:bg-black/30"
            >
              Redeem {key.replace(/_/g, " ")} ({opt.cost} pts)
            </button>
          ))}
        </div>
      </div>

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}
