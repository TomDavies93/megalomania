// WorldPicker.tsx
// Item 1: you choose a WORLD before you name a country. The choice matters —
// each world type has real, stated effects — so this screen leads with what
// each world does to your economy rather than just its name.
// Item 2: shows each world's own day count and the galaxy day.

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { getWorlds, getGalaxy, type WorldSummary } from "./api";

const TYPE_ART: Record<string, { label: string; ring: string; body: string; glow: string }> = {
  green: { label: "Green World", ring: "#4ade80", body: "#166534", glow: "#4ade8055" },
  ocean: { label: "Ocean World", ring: "#38bdf8", body: "#075985", glow: "#38bdf855" },
  ice: { label: "Ice World", ring: "#a5f3fc", body: "#155e75", glow: "#a5f3fc55" },
};

export function WorldPicker({ onPick }: { onPick: (world: WorldSummary) => void }) {
  const [worlds, setWorlds] = useState<WorldSummary[]>([]);
  const [galaxyDay, setGalaxyDay] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([getWorlds(), getGalaxy()])
      .then(([w, g]) => {
        setWorlds(w);
        setGalaxyDay(g.galaxy_day);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const open = worlds.filter((w) => w.is_open);
  const full = worlds.filter((w) => !w.is_open);

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-10 space-y-6">
      <header className="text-center space-y-1">
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--accent-primary)]">
          MEGALOMANIA
        </h1>
        <p className="text-sm text-[var(--text-muted)]">Choose a world to settle</p>
        {galaxyDay !== null && (
          <p className="text-xs text-[var(--text-muted)]">
            Galaxy day {galaxyDay} · new worlds open as the last fills up
          </p>
        )}
      </header>

      {loading && <p className="text-center text-sm text-[var(--text-muted)]">Scanning the galaxy…</p>}

      {!loading && open.length === 0 && (
        <p className="text-center text-sm text-[var(--text-muted)]">
          No worlds are accepting settlers right now. Try again shortly.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {open.map((w) => (
          <WorldCard key={w.id} world={w} onPick={onPick} />
        ))}
      </div>

      {full.length > 0 && (
        <div className="pt-2">
          <h2 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
            Established worlds (closed to new settlers)
          </h2>
          <div className="flex flex-wrap gap-2">
            {full.map((w) => (
              <span
                key={w.id}
                className="text-xs px-3 py-1.5 rounded-full bg-black/20 border border-white/5 text-[var(--text-muted)]"
              >
                {w.name} · {TYPE_ART[w.world_type]?.label ?? w.world_type} · day {w.world_day} ·{" "}
                {w.country_count} nations
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function WorldCard({ world, onPick }: { world: WorldSummary; onPick: (w: WorldSummary) => void }) {
  const art = TYPE_ART[world.world_type] ?? TYPE_ART.green;
  const fx = world.effects;

  return (
    <motion.button
      whileHover={{ scale: 1.015 }}
      whileTap={{ scale: 0.99 }}
      onClick={() => onPick(world)}
      className="text-left rounded-2xl p-5 border border-white/10 bg-[var(--bg-panel)]/60 hover:border-white/25 transition-colors"
    >
      <div className="flex items-center gap-4">
        <svg width="56" height="56" viewBox="0 0 56 56" className="shrink-0">
          <circle cx="28" cy="28" r="26" fill={art.glow} />
          <circle cx="28" cy="28" r="20" fill={art.body} stroke={art.ring} strokeWidth="2" />
          {world.world_type === "green" && (
            <>
              <ellipse cx="22" cy="24" rx="7" ry="4" fill={art.ring} opacity="0.65" />
              <ellipse cx="34" cy="34" rx="5" ry="3" fill={art.ring} opacity="0.5" />
            </>
          )}
          {world.world_type === "ocean" && (
            <>
              <circle cx="24" cy="26" r="4" fill={art.ring} opacity="0.5" />
              <circle cx="35" cy="33" r="2.5" fill={art.ring} opacity="0.45" />
            </>
          )}
          {world.world_type === "ice" && (
            <>
              <path d="M18 22 L38 34 M38 22 L18 34" stroke={art.ring} strokeWidth="1.5" opacity="0.5" />
              <circle cx="28" cy="28" r="20" fill="white" opacity="0.08" />
            </>
          )}
        </svg>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h3 className="text-lg font-semibold truncate">{world.name}</h3>
            <span className="text-[10px] uppercase tracking-wide" style={{ color: art.ring }}>
              {art.label}
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Day {world.world_day} · {world.country_count} nations
          </p>
        </div>
      </div>

      <p className="text-xs text-[var(--text-muted)] mt-3">{fx.description}</p>

      <div className="flex flex-wrap gap-1.5 mt-3">
        <Effect label="Food" mult={fx.food_mult} />
        <Effect label="Wood" mult={fx.wood_mult} />
        <Effect label="Metal" mult={fx.metal_mult} />
        <Effect label="Gold" mult={fx.gold_mult} />
        <Effect label="Uranium" mult={fx.uranium_mult} />
        <Effect label="Research" mult={fx.research_mult} />
      </div>

      <div className="mt-3 text-xs font-medium text-[var(--accent-primary)]">Settle here →</div>
    </motion.button>
  );
}

/** Only show a modifier if it actually differs from neutral — no noise. */
function Effect({ label, mult }: { label: string; mult: number }) {
  if (Math.abs(mult - 1) < 0.001) return null;
  const good = mult > 1;
  return (
    <span
      className="text-[10px] px-2 py-0.5 rounded-full border"
      style={{
        color: good ? "#4ade80" : "#f87171",
        borderColor: good ? "#4ade8055" : "#f8717155",
        background: good ? "#4ade801a" : "#f871711a",
      }}
    >
      {label} {good ? "+" : ""}
      {Math.round((mult - 1) * 100)}%
    </span>
  );
}
