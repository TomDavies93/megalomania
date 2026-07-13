// IntelligencePanel.tsx
// GDD Intelligence section. Gated behind the 'spying' research (checked
// server-side); shows a locked message otherwise. Missions require a prior
// successful spy report against the same target, enforced server-side.

import { useEffect, useState } from "react";
import type { Country, SpyReportEntry } from "./api";
import {
  getIntelligenceUnlocked,
  spyOnCountry,
  getSpyReports,
  launchMission,
  listCountries,
} from "./api";

const MISSION_TYPES = [
  "sabotage_power",
  "sabotage_mine",
  "sabotage_wmd_launcher",
  "steal_wmd",
  "steal_resource",
  "steal_tech",
];

export function IntelligencePanel({ country, refreshKey }: { country: Country; refreshKey: number }) {
  const [unlocked, setUnlocked] = useState(false);
  const [reports, setReports] = useState<SpyReportEntry[]>([]);
  const [allCountries, setAllCountries] = useState<{ id: number; country_name: string }[]>([]);
  const [spyTarget, setSpyTarget] = useState<number | null>(null);
  const [missionTarget, setMissionTarget] = useState<number | null>(null);
  const [missionType, setMissionType] = useState(MISSION_TYPES[0]);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [u, r, c] = await Promise.all([
      getIntelligenceUnlocked(country.id),
      getSpyReports(country.id),
      listCountries(),
    ]);
    setUnlocked(u.unlocked);
    setReports(r);
    setAllCountries(c.filter((x) => x.id !== country.id));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  async function handleSpy() {
    if (!spyTarget) return;
    const r = await spyOnCountry(country.id, spyTarget);
    setNotice(r.ok ? "Spy report received." : r.error ?? "Failed");
    await refresh();
  }

  async function handleMission() {
    if (!missionTarget) return;
    const r = await launchMission(country.id, missionTarget, missionType);
    setNotice(r.ok ? "Mission successful." : r.error ?? "Mission failed.");
    await refresh();
  }

  if (!unlocked) {
    return (
      <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5">
        <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-2">Intelligence</h2>
        <p className="text-xs text-[var(--text-muted)]">
          Locked — complete the Espionage research (Modern Age) to unlock spying and missions.
        </p>
      </section>
    );
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-4">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Intelligence</h2>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={spyTarget ?? ""}
          onChange={(e) => setSpyTarget(Number(e.target.value))}
          className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
        >
          <option value="">Spy on…</option>
          {allCountries.map((c) => (
            <option key={c.id} value={c.id}>
              {c.country_name}
            </option>
          ))}
        </select>
        <button
          onClick={handleSpy}
          className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
        >
          Send Spy
        </button>
      </div>

      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Reports</h3>
        <ul className="space-y-1 max-h-40 overflow-y-auto">
          {reports.map((r) => {
            const data = JSON.parse(r.revealed_data_json);
            return (
              <li key={r.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
                <span className="text-[var(--accent-primary)]">{r.target_name}</span> — power score{" "}
                {data.military_power_score?.toFixed?.(0)}, land {data.land?.toFixed?.(0)}, WMDs {data.wmd_count}
              </li>
            );
          })}
          {reports.length === 0 && <li className="text-xs text-[var(--text-muted)]">No reports yet.</li>}
        </ul>
      </div>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Missions — requires a prior spy report on the target
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={missionTarget ?? ""}
            onChange={(e) => setMissionTarget(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">Target…</option>
            {reports.map((r) => (
              <option key={r.target_country_id} value={r.target_country_id}>
                {r.target_name}
              </option>
            ))}
          </select>
          <select
            value={missionType}
            onChange={(e) => setMissionType(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            {MISSION_TYPES.map((m) => (
              <option key={m} value={m}>
                {m.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <button
            onClick={handleMission}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-secondary)] text-[var(--text-primary)] font-medium"
          >
            Launch Mission
          </button>
        </div>
      </div>

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}
