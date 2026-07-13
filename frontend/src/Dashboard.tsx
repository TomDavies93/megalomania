// Dashboard.tsx
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CountUp } from "./CountUp";
import { InterplayDiagram } from "./InterplayDiagram";
import { ResearchPanel } from "./ResearchPanel";
import { MilitaryPanel } from "./MilitaryPanel";
import { DiplomacyPanel } from "./DiplomacyPanel";
import { TradePanel } from "./TradePanel";
import { EconomyPanel } from "./EconomyPanel";
import { BankPanel } from "./BankPanel";
import { IntelligencePanel } from "./IntelligencePanel";
import { SpacePanel } from "./SpacePanel";
import { WorldPanel } from "./WorldPanel";
import { NewsPanel } from "./NewsPanel";
import { applyAgeTheme } from "./ageThemes";
import {
  type Country,
  type TickLogEntry,
  type ResearchEntry,
  getCountry,
  updateSettings,
  getTicks,
  getResearch,
  runTick,
} from "./api";

export function Dashboard({ countryId }: { countryId: number }) {
  const [country, setCountry] = useState<Country | null>(null);
  const [ticks, setTicks] = useState<TickLogEntry[]>([]);
  const [research, setResearch] = useState<ResearchEntry[]>([]);
  const [advancing, setAdvancing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  async function refresh() {
    const [c, t, r] = await Promise.all([
      getCountry(countryId),
      getTicks(countryId),
      getResearch(countryId),
    ]);
    setCountry(c);
    setTicks(t);
    setResearch(r);
    setRefreshKey((k) => k + 1); // tells every child panel it's time to re-fetch its own data too
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryId]);

  useEffect(() => {
    if (country) applyAgeTheme(country.current_age);
  }, [country?.current_age]);

  async function handleSlider(field: keyof Country, value: number) {
    if (!country) return;
    setCountry({ ...country, [field]: value }); // optimistic, for a responsive slider feel
    await updateSettings(countryId, { [field]: value });
  }

  async function handleAdvanceTick() {
    setAdvancing(true);
    await runTick();
    await refresh();
    setAdvancing(false);
  }

  if (!country) {
    return <div className="text-[var(--text-muted)] p-8">Loading your empire…</div>;
  }

  const latestEvents = ticks[0]?.events ?? [];

  return (
    <div className="max-w-5xl mx-auto p-6 md:p-10 space-y-8">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{country.country_name}</h1>
          <p className="text-[var(--text-muted)] text-sm">
            Capital: {country.capital_city_name} · Age:{" "}
            <span className="capitalize">{country.current_age}</span>
            {country.origin === "ai_neutral_pool" && (
              <span className="ml-2 text-[var(--accent-secondary)]">— AI-controlled (regime collapsed)</span>
            )}
          </p>
        </div>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={handleAdvanceTick}
          disabled={advancing}
          className="rounded-full px-5 py-2 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium shadow-lg shadow-black/30 disabled:opacity-50"
        >
          {advancing ? "Processing tick…" : "Advance Tick"}
        </motion.button>
      </header>

      {/* Resource strip — count-up + soft pulse per UI direction doc §3 */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        <ResourceCard label="Money" value={country.money} decimals={0} />
        <ResourceCard label="Gold" value={country.gold_reserve} decimals={2} />
        <ResourceCard label="Food Reserve" value={country.food_reserve} decimals={0} />
        <ResourceCard label="Wood Reserve" value={country.wood_reserve} decimals={0} />
        <ResourceCard label="Population" value={country.population} decimals={0} />
        <ResourceCard label="Approval" value={country.approval_rating} decimals={1} suffix="%" warn={country.approval_rating < 25} />
      </div>

      {/* Event feed — what just happened, front and center before anything else */}
      <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5">
        <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-3">
          Latest tick events
        </h2>
        {latestEvents.length === 0 ? (
          <p className="text-[var(--text-muted)] text-sm">
            All quiet. Your empire is running smoothly.
          </p>
        ) : (
          <ul className="space-y-2">
            {latestEvents.map((e, i) => (
              <li key={i} className="text-sm text-[var(--text-primary)]">
                {e}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Interplay diagram — why your numbers are moving the way they are */}
      <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5">
        <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-4">
          How your country's stats are affecting each other right now
        </h2>
        <InterplayDiagram country={country} />
      </section>

      {/* Country management — Agriculture, Tax & People (GDD §3.6-3.7). Kept
          near the top since these are the core levers a new player reaches
          for first, mirroring the original guide's Country tab. */}
      <section className="space-y-4">
        <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
          Country — Agriculture, Tax &amp; People
        </h2>
        <div className="grid md:grid-cols-2 gap-6">
          <SliderControl
            label="Tax Rate"
            value={country.tax_rate_pct}
            onChange={(v) => handleSlider("tax_rate_pct", v)}
            hint="Higher tax = more revenue, lower approval."
          />
          <SliderControl
            label="Farmland Allocation"
            value={country.farmland_ratio_pct}
            onChange={(v) => handleSlider("farmland_ratio_pct", v)}
            hint="Below 80%: faster migration & wood regrowth, less food."
          />
          <SliderControl
            label="Health Spending"
            value={country.health_spend_pct}
            onChange={(v) => handleSlider("health_spend_pct", v)}
            hint="Improves approval, lowers death rate."
          />
          <SliderControl
            label="Education Spending"
            value={country.education_spend_pct}
            onChange={(v) => handleSlider("education_spend_pct", v)}
            hint="Improves approval & income, lowers birth rate."
          />
        </div>
      </section>

      {/* Economy — Mining, Jobs, Cities & Monuments, Community Points */}
      <EconomyPanel country={country} onChanged={refresh} refreshKey={refreshKey} />

      {/* Bank Loans — original guide places borrowing on the Country/Tax
          page ("take loans out from bank groups"), so it sits here too. */}
      <BankPanel country={country} refreshKey={refreshKey} />

      {/* Research — the next major decision layer once your economy is running */}
      <ResearchPanel country={country} research={research} onChanged={refresh} />

      {/* Military */}
      <MilitaryPanel country={country} onChanged={refresh} refreshKey={refreshKey} />

      {/* Diplomacy */}
      <DiplomacyPanel country={country} refreshKey={refreshKey} />

      {/* Trade */}
      <TradePanel country={country} onChanged={refresh} refreshKey={refreshKey} />

      {/* Intelligence — GDD: tab only unlocks once Spying is researched; the panel itself
          shows a locked state until then, matching that behavior without needing a
          separate visibility check here. */}
      <IntelligencePanel country={country} refreshKey={refreshKey} />

      {/* Space — GDD: tab only unlocks once any space tech is researched; only worth
          rendering once the country has actually reached the Space age. */}
      {country.current_age === "space" && <SpacePanel country={country} refreshKey={refreshKey} />}

      {/* World / Meta — informational, kept near the end since it's not actionable */}
      <WorldPanel refreshKey={refreshKey} />

      {/* M.I.N. News */}
      <NewsPanel country={country} refreshKey={refreshKey} />
    </div>
  );
}

function ResourceCard({
  label,
  value,
  decimals = 0,
  suffix = "",
  warn = false,
}: {
  label: string;
  value: number;
  decimals?: number;
  suffix?: string;
  warn?: boolean;
}) {
  return (
    <div
      className={`rounded-xl p-4 border ${
        warn ? "border-[var(--accent-secondary)]/60" : "border-white/5"
      } bg-[var(--bg-panel)]/60`}
    >
      <div className="text-xs text-[var(--text-muted)] uppercase tracking-wide mb-1">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">
        <CountUp value={value} decimals={decimals} suffix={suffix} />
      </div>
    </div>
  );
}

function SliderControl({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint: string;
}) {
  return (
    <div className="bg-[var(--bg-panel)]/60 rounded-2xl p-5 border border-white/5">
      <div className="flex justify-between items-baseline mb-2">
        <label className="text-sm font-medium">{label}</label>
        <span className="text-sm tabular-nums text-[var(--accent-primary)]">
          {value.toFixed(0)}%
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--accent-primary)]"
      />
      <p className="text-xs text-[var(--text-muted)] mt-2">{hint}</p>
    </div>
  );
}
