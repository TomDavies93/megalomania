// ResearchPanel.tsx
// GDD §7 + balance doc §4, presented per the calm/ASMR direction: current
// age's research as the focus, with a soft progress bar showing how close
// the country is to the next age, and future ages dimmed rather than hidden
// (a small "peek ahead" that costs nothing to show and satisfies curiosity).

import { motion } from "framer-motion";
import { useState } from "react";
import type { Country, ResearchEntry } from "./api";
import { startResearch } from "./api";

const AGE_ORDER = [
  "stone",
  "bronze",
  "iron",
  "medieval",
  "renaissance",
  "industrial",
  "modern",
  "space",
];

const AGE_RESEARCH_REQUIRED: Record<string, number> = {
  stone: 100,
  bronze: 150,
  iron: 200,
  medieval: 300,
  renaissance: 400,
  industrial: 550,
  modern: 700,
};

export function ResearchPanel({
  country,
  research,
  onChanged,
}: {
  country: Country;
  research: ResearchEntry[];
  onChanged: () => void;
}) {
  const [starting, setStarting] = useState<string | null>(null);

  const currentAgeItems = research.filter((r) => r.age_tier === country.current_age);
  const completedInAge = currentAgeItems
    .filter((r) => r.status === "completed")
    .reduce((sum, r) => sum + r.cost_research_points, 0);
  const required = AGE_RESEARCH_REQUIRED[country.current_age] ?? null;
  const ageProgressPct = required ? Math.min(100, (completedInAge / required) * 100) : 100;

  const futureAges = AGE_ORDER.slice(AGE_ORDER.indexOf(country.current_age) + 1);

  async function handleStart(key: string) {
    setStarting(key);
    await startResearch(country.id, key);
    onChanged();
    setStarting(null);
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-5">
      <div>
        <div className="flex justify-between items-baseline mb-2">
          <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
            Research — <span className="capitalize">{country.current_age}</span> Age
          </h2>
          {required && (
            <span className="text-xs text-[var(--text-muted)]">
              {completedInAge.toFixed(0)} / {required} pts to next age
            </span>
          )}
        </div>
        {required && (
          <div className="w-full h-2 rounded-full bg-black/30 overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ background: "var(--accent-primary)" }}
              animate={{ width: `${ageProgressPct}%` }}
              transition={{ duration: 0.8, ease: "easeOut" }}
            />
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        {currentAgeItems.map((item) => (
          <div
            key={item.key}
            className={`rounded-xl p-4 border flex flex-col gap-2 ${
              item.status === "completed"
                ? "border-[var(--accent-primary)]/40 bg-black/10"
                : item.status === "locked"
                ? "border-white/5 opacity-40"
                : "border-white/10"
            }`}
          >
            <div className="flex justify-between items-start">
              <div>
                <div className="font-medium">{item.display_name}</div>
                <div className="text-xs text-[var(--text-muted)] capitalize">{item.category}</div>
              </div>
              <StatusBadge status={item.status} />
            </div>

            {item.status === "in_progress" && (
              <div className="w-full h-1.5 rounded-full bg-black/30 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(item.progress_points / item.cost_research_points) * 100}%`,
                    background: "var(--glow)",
                  }}
                />
              </div>
            )}

            {(item.status === "available" || item.status === "in_progress") && (
              <button
                onClick={() => handleStart(item.key)}
                disabled={starting === item.key || item.status === "in_progress"}
                className="self-start text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50 mt-1"
              >
                {item.status === "in_progress"
                  ? "Researching…"
                  : starting === item.key
                  ? "Starting…"
                  : "Research this"}
              </button>
            )}
          </div>
        ))}
      </div>

      {futureAges.length > 0 && (
        <div className="pt-2 border-t border-white/5">
          <p className="text-xs text-[var(--text-muted)] mb-2">Future ages</p>
          <div className="flex flex-wrap gap-2">
            {futureAges.map((age) => (
              <span
                key={age}
                className="text-xs px-3 py-1 rounded-full bg-black/20 text-[var(--text-muted)] capitalize"
              >
                {age}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function StatusBadge({ status }: { status: ResearchEntry["status"] }) {
  const map: Record<string, string> = {
    completed: "Completed",
    in_progress: "Active",
    available: "Available",
    locked: "Locked",
  };
  const color: Record<string, string> = {
    completed: "text-[var(--accent-primary)]",
    in_progress: "text-[var(--glow)]",
    available: "text-[var(--text-muted)]",
    locked: "text-[var(--text-muted)]",
  };
  return <span className={`text-xs ${color[status]}`}>{map[status]}</span>;
}
