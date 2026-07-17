// Dashboard.tsx
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CountUp } from "./CountUp";
import { InterplayDiagram } from "./InterplayDiagram";
import { getWorld, getGalaxy, getNextTick, type WorldSummary } from "./api";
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
  const [activeTab, setActiveTab] = useState("overview");
  // Item 2: this world's day, and the galaxy day for the season.
  const [world, setWorld] = useState<WorldSummary | null>(null);
  const [galaxyDay, setGalaxyDay] = useState<number | null>(null);
  // The world advances on a server schedule. Show the player when, rather than
  // handing them a button that fakes progress.
  const [nextTick, setNextTick] = useState<number | null>(null);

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
    getGalaxy().then((g) => setGalaxyDay(g.galaxy_day)).catch(() => {});
  }, []);

  // Poll the clock, and count down locally in between so it feels alive.
  useEffect(() => {
    let alive = true;
    const sync = () =>
      getNextTick()
        .then((t) => alive && setNextTick(t.seconds_until_next_tick))
        .catch(() => {});
    sync();
    const poll = setInterval(sync, 60000);
    const tickDown = setInterval(
      () => setNextTick((s) => (s === null ? null : Math.max(0, s - 1))),
      1000
    );
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(tickDown);
    };
  }, []);

  // NOTE: this hook runs before the `if (!country)` guard below — hooks can't be
  // conditional — so it must tolerate a null country. Using `country as any`
  // here previously threw "Cannot read properties of null (reading 'world_id')"
  // on every first render and white-screened the whole dashboard.
  useEffect(() => {
    const wid = country?.world_id;
    if (wid) getWorld(wid).then(setWorld).catch(() => {});
  }, [country?.world_id]);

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

  const TABS: { id: string; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "country", label: "Country" },
    { id: "economy", label: "Economy" },
    { id: "research", label: "Research" },
    { id: "military", label: "Military" },
    { id: "diplomacy", label: "Diplomacy" },
    { id: "trade", label: "Trade" },
    { id: "intelligence", label: "Intelligence" },
    ...(country.current_age === "space" ? [{ id: "space", label: "Space" }] : []),
    { id: "world", label: "World" },
    { id: "news", label: "M.I.N." },
  ];

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-10 space-y-6">
      {/* Brand + tick */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[var(--accent-primary)]">
            MEGALOMANIA
          </h1>
          <p className="text-[var(--text-muted)] text-xs md:text-sm">
            {country.country_name} · <span className="capitalize">{country.current_age}</span> age
            {country.origin === "ai_neutral_pool" && (
              <span className="ml-1 text-[var(--accent-secondary)]">— AI-controlled</span>
            )}
          </p>
          <p className="text-[var(--text-muted)] text-[11px]">
            {world ? `${world.name} · day ${world.world_day}` : "—"}
            {galaxyDay !== null && ` · galaxy day ${galaxyDay}`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              Next turn
            </div>
            <div className="text-sm font-medium tabular-nums text-[var(--accent-primary)]">
              {nextTick === null ? "—" : formatCountdown(nextTick)}
            </div>
          </div>
          {import.meta.env.DEV && (
            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={handleAdvanceTick}
              disabled={advancing}
              className="rounded-full px-3 py-1.5 text-xs bg-[var(--accent-secondary)] text-[var(--text-primary)] font-medium disabled:opacity-50"
              title="Development only — the live game ticks on a server schedule"
            >
              {advancing ? "…" : "Tick (dev)"}
            </motion.button>
          )}
        </div>
      </header>

      {/* Resource strip — always visible */}
      <div className="grid grid-cols-3 md:grid-cols-6 gap-2 md:gap-4">
        <ResourceCard label="Money" value={country.money} decimals={0} />
        <ResourceCard label="Gold" value={country.gold_reserve} decimals={2} />
        <ResourceCard label="Food" value={country.food_reserve} decimals={0} />
        <ResourceCard label="Wood" value={country.wood_reserve} decimals={0} />
        <ResourceCard label="Population" value={country.population} decimals={0} />
        <ResourceCard label="Approval" value={country.approval_rating} decimals={1} suffix="%" warn={country.approval_rating < 25} />
      </div>

      {/* Tab navigation — dropdown on mobile, tab row on desktop */}
      <div className="md:hidden">
        <select
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value)}
          className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-xl px-3 py-2.5 text-sm font-medium"
        >
          {TABS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="hidden md:flex flex-wrap gap-1 border-b border-white/10 pb-px">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-2 text-sm rounded-t-lg transition-colors ${
              activeTab === t.id
                ? "bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-5 md:p-6 border border-white/5">
            <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-3">
              Latest tick events
            </h2>
            {latestEvents.length === 0 ? (
              <p className="text-[var(--text-muted)] text-sm">All quiet. Your empire is running smoothly.</p>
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

          <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-5 md:p-6 border border-white/5">
            <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-4">
              How your country's stats affect each other
            </h2>
            <InterplayDiagram country={country} />
          </section>
        </div>
      )}

      {activeTab === "country" && (
        <section className="space-y-4">
          <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
            Country — Agriculture, Tax &amp; People
          </h2>
          <div className="grid md:grid-cols-2 gap-6">
            <SliderControl label="Tax Rate" value={country.tax_rate_pct} onChange={(v) => handleSlider("tax_rate_pct", v)} hint="Higher tax = more revenue, lower approval. Fund services to sustain higher rates." />
            <SliderControl label="Farmland Allocation" value={country.farmland_ratio_pct} onChange={(v) => handleSlider("farmland_ratio_pct", v)} hint="More farmland = more food & farmers, less wood regrowth." />
            <SliderControl label="Health Spending" value={country.health_spend_pct} onChange={(v) => handleSlider("health_spend_pct", v)} hint="Improves approval, lowers death rate." />
            <SliderControl label="Education Spending" value={country.education_spend_pct} onChange={(v) => handleSlider("education_spend_pct", v)} hint="Improves approval & wages, shifts workers to skilled jobs." />
          </div>
          <BankPanel country={country} refreshKey={refreshKey} />
        </section>
      )}

      {activeTab === "economy" && (
        <EconomyPanel country={country} onChanged={refresh} refreshKey={refreshKey} />
      )}
      {activeTab === "research" && (
        <ResearchPanel country={country} research={research} onChanged={refresh} />
      )}
      {activeTab === "military" && (
        <MilitaryPanel country={country} onChanged={refresh} refreshKey={refreshKey} />
      )}
      {activeTab === "diplomacy" && (
        <DiplomacyPanel country={country} refreshKey={refreshKey} />
      )}
      {activeTab === "trade" && (
        <TradePanel country={country} onChanged={refresh} refreshKey={refreshKey} />
      )}
      {activeTab === "intelligence" && (
        <IntelligencePanel country={country} refreshKey={refreshKey} />
      )}
      {activeTab === "space" && country.current_age === "space" && (
        <SpacePanel country={country} refreshKey={refreshKey} />
      )}
      {activeTab === "world" && (
        <WorldPanel refreshKey={refreshKey} worldId={country.world_id ?? undefined} />
      )}
      {activeTab === "news" && <NewsPanel country={country} refreshKey={refreshKey} />}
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
      className={`rounded-xl p-2.5 md:p-4 border ${
        warn ? "border-[var(--accent-secondary)]/60" : "border-white/5"
      } bg-[var(--bg-panel)]/60`}
    >
      <div className="text-[10px] md:text-xs text-[var(--text-muted)] uppercase tracking-wide mb-1 truncate">
        {label}
      </div>
      <div className="text-lg md:text-2xl font-semibold tabular-nums truncate">
        <CountUp value={value} decimals={decimals} suffix={suffix} compact />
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

/** mm:ss for under an hour, otherwise h:mm. */
function formatCountdown(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}
