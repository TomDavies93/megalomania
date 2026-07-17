// ResearchPanel.tsx
// Item 15: a proper, visible research TREE. Every age is shown (not just the
// current one), grouped into the three branches (Farming / Military /
// Business) so the tree structure is legible at a glance. Each node states
// what it actually DOES and what it needs first, so research stops being a
// black box.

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

const BRANCHES = [
  { key: "farming", label: "Farming" },
  { key: "military", label: "Military" },
  { key: "business", label: "Business" },
];

/** Turn a research item's effects into plain English (item 15). */
function describeEffects(effects: Record<string, number>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(effects ?? {})) {
    const pct = Math.round(value * 100);
    switch (key) {
      case "farming_tech_bonus":
        parts.push(`+${pct}% food production`);
        break;
      case "business_tech_bonus":
        parts.push(`+${pct}% wages & tax income`);
        break;
      case "military_tech_bonus":
        parts.push(`+${pct}% combat strength`);
        break;
      case "research_output_bonus":
        parts.push(`+${pct}% research speed`);
        break;
      default:
        parts.push(`${key.replace(/_/g, " ")} +${pct}%`);
    }
  }
  return parts.length ? parts.join(" · ") : "Unlocks new units and buildings";
}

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
  const [openAge, setOpenAge] = useState<string>(country.current_age);

  const currentAgeItems = research.filter((r) => r.age_tier === country.current_age);
  const completedInAge = currentAgeItems
    .filter((r) => r.status === "completed")
    .reduce((sum, r) => sum + r.cost_research_points, 0);
  const required = AGE_RESEARCH_REQUIRED[country.current_age] ?? null;
  const ageProgressPct = required ? Math.min(100, (completedInAge / required) * 100) : 100;

  const nameByKey = new Map(research.map((r) => [r.key, r.display_name]));
  const currentAgeIdx = AGE_ORDER.indexOf(country.current_age);

  async function handleStart(key: string) {
    setStarting(key);
    await startResearch(country.id, key);
    onChanged();
    setStarting(null);
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-5 md:p-6 border border-white/5 space-y-5">
      <div>
        <div className="flex justify-between items-baseline mb-2">
          <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
            Research Tree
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

      {/* The tree: one collapsible section per age, three branches within each */}
      <div className="space-y-3">
        {AGE_ORDER.map((age, ageIdx) => {
          const items = research.filter((r) => r.age_tier === age);
          if (items.length === 0) return null;

          const isCurrent = age === country.current_age;
          const isPast = ageIdx < currentAgeIdx;
          const isFuture = ageIdx > currentAgeIdx;
          const isOpen = openAge === age;
          const doneCount = items.filter((r) => r.status === "completed").length;

          return (
            <div
              key={age}
              className={`rounded-xl border ${
                isCurrent
                  ? "border-[var(--accent-primary)]/40 bg-black/10"
                  : "border-white/5 bg-black/5"
              }`}
            >
              <button
                onClick={() => setOpenAge(isOpen ? "" : age)}
                className="w-full flex items-center justify-between px-4 py-3 text-left"
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`text-sm font-medium capitalize ${
                      isFuture ? "text-[var(--text-muted)]" : ""
                    }`}
                  >
                    {age} Age
                  </span>
                  {isCurrent && (
                    <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-[var(--accent-primary)] text-[var(--bg-deep)]">
                      Current
                    </span>
                  )}
                  {isPast && <span className="text-[10px] text-[var(--text-muted)]">Passed</span>}
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {doneCount}/{items.length} · {isOpen ? "−" : "+"}
                </span>
              </button>

              {isOpen && (
                <div className="px-4 pb-4 grid gap-3 md:grid-cols-3">
                  {BRANCHES.map((branch) => {
                    const branchItems = items.filter((r) => r.category === branch.key);
                    if (branchItems.length === 0) return null;
                    return (
                      <div key={branch.key} className="space-y-2">
                        <div className="text-[10px] uppercase tracking-wide text-[var(--accent-secondary)]">
                          {branch.label}
                        </div>
                        {branchItems.map((item) => (
                          <div
                            key={item.key}
                            className={`rounded-lg p-3 border text-xs ${
                              item.status === "completed"
                                ? "border-[var(--accent-primary)]/40 bg-black/20"
                                : item.status === "locked"
                                ? "border-white/5 opacity-50"
                                : "border-white/10 bg-black/10"
                            }`}
                          >
                            <div className="flex justify-between items-start gap-2">
                              <span className="font-medium">{item.display_name}</span>
                              <StatusBadge status={item.status} />
                            </div>

                            <div className="text-[11px] text-[var(--text-muted)] mt-1">
                              {describeEffects(item.effect_json)}
                            </div>

                            <div className="text-[11px] text-[var(--text-muted)] mt-1">
                              Cost: {item.cost_research_points} pts
                            </div>

                            {item.prerequisite_keys?.length > 0 && (
                              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                                Needs:{" "}
                                {item.prerequisite_keys
                                  .map((k) => nameByKey.get(k) ?? k.replace(/_/g, " "))
                                  .join(", ")}
                              </div>
                            )}

                            {item.status === "in_progress" && (
                              <div className="w-full h-1.5 rounded-full bg-black/30 overflow-hidden mt-2">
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
                                className="mt-2 text-[11px] rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50"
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
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function StatusBadge({ status }: { status: ResearchEntry["status"] }) {
  const map: Record<string, string> = {
    completed: "Done",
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
  return <span className={`text-[10px] shrink-0 ${color[status]}`}>{map[status]}</span>;
}
