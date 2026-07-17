// WorldPanel.tsx
// GDD §4 (World tab): Countries/Groups leaderboards, Records, active wars,
// and the World History time-series. This is planet-wide data, not
// specific to the current country, so it doesn't need onChanged wiring.

import { useEffect, useState } from "react";
import { getWorldCountries, getWorldGroups, getWorldRecords, getWorldWars, getWorldTotals } from "./api";

export function WorldPanel({ refreshKey, worldId }: { refreshKey: number; worldId?: number }) {
  const [countries, setCountries] = useState<any[]>([]);
  const [sort, setSort] = useState("land");
  const [groups, setGroups] = useState<any[]>([]);
  const [records, setRecords] = useState<any>(null);
  const [wars, setWars] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>(null);

  async function refresh() {
    const [c, g, r, w, t] = await Promise.all([
      getWorldCountries(sort, worldId),
      getWorldGroups(),
      getWorldRecords(worldId),
      getWorldWars(),
      getWorldTotals(worldId),
    ]);
    setCountries(c);
    setGroups(g);
    setRecords(r);
    setWars(w);
    setTotals(t);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, refreshKey, worldId]);

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">World</h2>

      {totals && (
        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className="bg-black/10 rounded-lg px-3 py-2">
            <div className="text-[var(--text-muted)]">Total Population</div>
            <div className="text-sm font-medium">{totals.total_population.toLocaleString()}</div>
          </div>
          <div className="bg-black/10 rounded-lg px-3 py-2">
            <div className="text-[var(--text-muted)]">Total Land</div>
            <div className="text-sm font-medium">{totals.total_land.toLocaleString()}</div>
          </div>
          <div className="bg-black/10 rounded-lg px-3 py-2">
            <div className="text-[var(--text-muted)]">Countries</div>
            <div className="text-sm font-medium">{totals.total_countries}</div>
          </div>
        </div>
      )}

      <div>
        <div className="flex justify-between items-center mb-2">
          <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)]">Countries</h3>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="land">By Land</option>
            <option value="money">By Money</option>
            <option value="population">By Population</option>
          </select>
        </div>
        <ul className="space-y-1">
          {countries.map((c, i) => {
            const metric =
              sort === "money"
                ? Math.round(c.money).toLocaleString()
                : sort === "population"
                ? Math.round(c.population).toLocaleString()
                : Math.round(c.land).toLocaleString();
            const metricLabel = sort === "money" ? "gold" : sort === "population" ? "pop" : "land";
            return (
              <li key={c.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 flex justify-between">
                <span>
                  #{i + 1} {c.country_name}{" "}
                  {c.origin === "ai_neutral_pool" && (
                    <span className="text-[var(--accent-secondary)]">(AI)</span>
                  )}
                </span>
                <span className="text-[var(--text-muted)]">
                  {metric} {metricLabel} · <span className="capitalize">{c.current_age}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Groups</h3>
        <ul className="space-y-1">
          {groups.map((g) => (
            <li key={g.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 flex justify-between">
              <span className="capitalize">
                {g.name} ({g.group_type})
              </span>
              <span className="text-[var(--text-muted)]">{g.member_count} members</span>
            </li>
          ))}
          {groups.length === 0 && <li className="text-xs text-[var(--text-muted)]">No groups founded yet.</li>}
        </ul>
      </div>

      {records && (
        <div className="pt-4 border-t border-white/5 grid sm:grid-cols-2 gap-4">
          <RecordList title="Biggest (Land)" items={records.biggest} valueKey="land" />
          <RecordList title="Richest" items={records.richest} valueKey="money" />
          <RecordList title="Most Populated" items={records.mostPopulated} valueKey="population" />
          <div>
            <h4 className="text-xs text-[var(--text-muted)] mb-1">Top Monuments</h4>
            <ul className="space-y-1">
              {records.topMonuments.map((m: any, i: number) => (
                <li key={i} className="text-xs bg-black/10 rounded-lg px-2 py-1">
                  {m.name} (tier {m.height_tier}) — {m.country_name}
                </li>
              ))}
              {records.topMonuments.length === 0 && (
                <li className="text-xs text-[var(--text-muted)]">None built yet.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Recent Battles</h3>
        <ul className="space-y-1 max-h-32 overflow-y-auto">
          {wars.map((w) => (
            <li key={w.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
              {w.attacker_name} → {w.defender_name}: ratio {w.combat_ratio?.toFixed(2)}, {w.land_captured?.toFixed(1)} land captured
            </li>
          ))}
          {wars.length === 0 && <li className="text-xs text-[var(--text-muted)]">No battles yet.</li>}
        </ul>
      </div>
    </section>
  );
}

function RecordList({ title, items, valueKey }: { title: string; items: any[]; valueKey: string }) {
  const safeItems = Array.isArray(items) ? items : [];
  return (
    <div>
      <h4 className="text-xs text-[var(--text-muted)] mb-1">{title}</h4>
      <ul className="space-y-1">
        {safeItems.map((item, i) => (
          <li key={i} className="text-xs bg-black/10 rounded-lg px-2 py-1 flex justify-between">
            <span>{item.country_name}</span>
            <span className="text-[var(--text-muted)]">
              {typeof item[valueKey] === "number" ? item[valueKey].toFixed(0) : item[valueKey]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
