// EconomyPanel.tsx
// GDD §3.4 (Mining), §3.5 (Jobs), §3.3 (Cities & Monuments), and §4.1
// (Community Points). Kept in one compact panel since all four are small,
// closely related extensions of the Country economy loop rather than
// standalone systems in their own right.

import { useEffect, useState } from "react";
import { showRewardedAd, adsConfigured } from "./ads";
import type { Country, MineSummary, JobBreakdown } from "./api";
import {
  getMines,
  buildMine,
  getJobs,
  getCities,
  buildMonument,
  getMonuments,
  getMonumentSizes,
  getGoldPackages,
  beginGoldCheckout,
  claimAdWatchReward,
  getRedemptionOptions,
  redeemCommunityPoints,
} from "./api";

export function EconomyPanel({ country, onChanged, refreshKey }: { country: Country; onChanged: () => void; refreshKey: number }) {
  const [mines, setMines] = useState<MineSummary[]>([]);
  const [jobs, setJobs] = useState<JobBreakdown[]>([]);
  const [cities, setCities] = useState<any[]>([]);
  const [monuments, setMonuments] = useState<any[]>([]);
  const [monumentCity, setMonumentCity] = useState<number | null>(null);
  const [monumentName, setMonumentName] = useState("");
  const [monumentSize, setMonumentSize] = useState("small");
  const [monumentSizes, setMonumentSizes] = useState<any[]>([]);
  // Item 3: real-money gold packages.
  const [goldPacks, setGoldPacks] = useState<any[]>([]);
  const [payProvider, setPayProvider] = useState(false);
  const [showGold, setShowGold] = useState(false);
  const [redemptionOptions, setRedemptionOptions] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [m, j, c, mo, ro] = await Promise.all([
      getMines(country.id),
      getJobs(country.id),
      getCities(country.id),
      getMonuments(country.id),
      getRedemptionOptions(country.id),
    ]);
    setMines(m);
    setJobs(j);
    setCities(c);
    setMonuments(mo);
    setRedemptionOptions(ro);
  }

  useEffect(() => {
    getGoldPackages()
      .then((g) => {
        setGoldPacks(g.packages ?? []);
        setPayProvider(Boolean(g.payment_provider_configured));
      })
      .catch(() => {});
  }, []);

  async function handleBuyGold(key: string) {
    const r = await beginGoldCheckout(country.id, key);
    if (r.error) return setNotice(r.error);
    if (r.checkout_url) {
      window.location.href = r.checkout_url;
      return;
    }
    setNotice(
      "Store isn't live yet — payments aren't connected. Your order was recorded but nothing was charged."
    );
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  // Monument prices rise with how many monuments the chosen city already has,
  // so they must be re-fetched whenever the city selection changes — otherwise
  // the player is shown the previous city's price.
  useEffect(() => {
    getMonumentSizes(country.id, monumentCity ?? undefined)
      .then(setMonumentSizes)
      .catch(() => {});
  }, [country.id, monumentCity, refreshKey, monuments.length]);

  async function handleBuildMine(resource: string) {
    setBusy(resource);
    const r = await buildMine(country.id, resource);
    setNotice(r.ok ? `${resource} mine upgraded.` : r.error ?? "Failed");
    await refresh();
    onChanged();
    setBusy(null);
  }

  async function handleBuildMonument() {
    if (!monumentCity || !monumentName.trim()) return;
    const r = await buildMonument(monumentCity, country.id, monumentName, monumentSize);
    setNotice(r.ok ? "Monument built." : r.error ?? "Failed");
    setMonumentName("");
    await refresh();
    onChanged();
  }

  const [watchingAd, setWatchingAd] = useState(false);

  async function handleWatchAd() {
    if (watchingAd) return;
    setWatchingAd(true);
    try {
      // With a publisher ID configured, actually show the rewarded video and
      // only credit the player if they genuinely watched it through.
      if (adsConfigured()) {
        const outcome = await showRewardedAd();
        if (outcome === "dismissed") {
          setNotice("No reward — the ad wasn't watched to the end.");
          return;
        }
        if (outcome === "unavailable") {
          setNotice("No ad available right now. Try again shortly.");
          return;
        }
      }
      // No ads configured (dev/pre-launch) -> fall through and claim, so the
      // reward mechanic stays testable. The server still enforces the 8h cooldown.
      const r = await claimAdWatchReward(country.id);
      setNotice(r.ok ? `Earned ${r.awarded} community points.` : r.error ?? "Failed");
      onChanged();
    } finally {
      setWatchingAd(false);
    }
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
                {fmt(m.capacity_per_tick)}/tick · deposit {fmt(m.deposit_remaining)} of {fmt(m.deposit_max)}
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
          Workforce — auto-allocated from your population of {country.population.toLocaleString()}
        </h3>
        <p className="text-[11px] text-[var(--text-muted)] mb-2">
          Workers distribute themselves automatically. Raise farmland for more farmers, education
          for more skilled, higher-paid jobs. New professions unlock as you advance ages.
        </p>
        <div className="space-y-2">
          {jobs.filter((j) => j.unlocked).map((j) => (
            <div
              key={j.key}
              className="flex items-center justify-between rounded-xl p-3 border border-white/10 bg-black/10"
            >
              <div>
                <span className="text-sm font-medium">{j.display_name}</span>
                <span className="text-xs text-[var(--text-muted)] ml-2">
                  {j.workers.toLocaleString()} workers · {j.share_pct}%
                </span>
              </div>
              <span className="text-xs text-[var(--accent-secondary)]">
                {j.wage.toFixed(2)}/worker
              </span>
            </div>
          ))}
          {jobs.some((j) => !j.unlocked) && (
            <div className="text-[11px] text-[var(--text-muted)] pt-1">
              Locked professions:{" "}
              {jobs.filter((j) => !j.unlocked).map((j) => j.display_name).join(", ")}
            </div>
          )}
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
              {m.name} in {m.city_name} — earns {m.tourism_income_per_tick.toFixed(2)} gold/tick in tourism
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
          <select
            value={monumentSize}
            onChange={(e) => setMonumentSize(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            {monumentSizes.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} — {s.cost.toLocaleString()} gold
              </option>
            ))}
          </select>
          <button
            onClick={handleBuildMonument}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Build Monument
          </button>
        </div>
        {monumentSizes.length > 0 && (
          <p className="text-[11px] text-[var(--text-muted)] mt-2">
            Bigger monuments cost more but give a larger one-off approval boost and more
            tourism income each tick. Each extra monument in the same city costs
            significantly more than the last.{" "}
            {(() => {
              const s = monumentSizes.find((x) => x.key === monumentSize);
              return s
                ? `${s.label}: +${s.approval_boost} approval, ${s.tourism_per_tick}/tick tourism.`
                : "";
            })()}
          </p>
        )}
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Community Points — {country.community_points}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleWatchAd}
            disabled={watchingAd}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50"
          >
            {watchingAd ? "Loading ad…" : "Watch Ad (+8 points, every 8h)"}
          </button>
          {Object.entries(redemptionOptions).map(([key, opt]) => (
            <button
              key={key}
              onClick={() => handleRedeem(key)}
              className="text-xs rounded-full px-3 py-1 bg-black/20 hover:bg-black/30"
            >
              {opt.amount.toLocaleString()} {opt.label} ({opt.cost} pts)
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[var(--text-muted)] mt-2">
          Watch a short ad every 8 hours for points, then redeem them for resources. Amounts
          scale up as you advance ages.
        </p>
      </div>

      {/* Item 3: buying gold with real money. Convenience & vanity only — gold
          buys no military power, research or land.
          Hidden from players until payments are actually wired: a store that
          announces it can't take money is worse than no store. Always shown in
          dev so it can be worked on. */}
      {(payProvider || import.meta.env.DEV) && (
      <div className="pt-4 border-t border-white/5">
        <button
          onClick={() => setShowGold((v) => !v)}
          className="text-xs uppercase tracking-wide text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-2"
        >
          Gold Store {showGold ? "−" : "+"}
        </button>
        {showGold && (
          <div className="mt-3 space-y-2">
            <p className="text-[11px] text-[var(--text-muted)]">
              Gold is a convenience: it buys resources and prestige, never military strength,
              research or land. A free player who plays well stays competitive.
            </p>
            {!payProvider && (
              <p className="text-[11px] text-[var(--accent-secondary)]">
                Store not live yet — payments aren't connected, so nothing can be charged.
              </p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {goldPacks.map((p) => (
                <button
                  key={p.key}
                  onClick={() => handleBuyGold(p.key)}
                  className="rounded-xl p-3 border border-white/10 bg-black/10 hover:border-white/25 text-left"
                >
                  <div className="text-xs font-medium">{p.label}</div>
                  <div className="text-[11px] text-[var(--accent-primary)]">
                    {(p.gold + p.bonus_gold).toLocaleString()} gold
                  </div>
                  {p.bonus_gold > 0 && (
                    <div className="text-[10px] text-[var(--accent-secondary)]">
                      incl. {p.bonus_gold.toLocaleString()} bonus
                    </div>
                  )}
                  <div className="text-[11px] text-[var(--text-muted)] mt-1">£{p.price_gbp}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}

/** Deposits and yields run into the millions/billions — keep them readable. */
function fmt(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${Math.round(v / 1e3).toLocaleString()}k`;
  return Math.round(v).toLocaleString();
}
