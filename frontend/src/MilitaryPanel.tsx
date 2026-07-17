// MilitaryPanel.tsx
// GDD §6 + formulas doc §5. Two halves: your army roster (buy units, locked
// units dimmed same as ResearchPanel's convention) and your current valid
// attack targets (the matchmaking band, which widens automatically server
// -side if you've had no valid targets for a while — see military.ts).

import { useEffect, useState } from "react";
import type { Country, UnitRosterEntry, AttackTarget, BattleResult } from "./api";
import { getUnits, buyUnits, getAttackTargets, launchAttack, launchWmd } from "./api";

export function MilitaryPanel({ country, onChanged, refreshKey }: { country: Country; onChanged: () => void; refreshKey: number }) {
  const [units, setUnits] = useState<UnitRosterEntry[]>([]);
  const [targets, setTargets] = useState<AttackTarget[]>([]);
  const [buyAmount, setBuyAmount] = useState<Record<string, number>>({});
  const [lastBattle, setLastBattle] = useState<BattleResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    const [u, t] = await Promise.all([getUnits(country.id), getAttackTargets(country.id)]);
    setUnits(u);
    setTargets(t);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  async function handleBuy(key: string) {
    const qty = buyAmount[key] ?? 1;
    setBusy(key);
    await buyUnits(country.id, key, qty);
    await refresh();
    onChanged();
    setBusy(null);
  }

  async function handleAttack(targetId: number) {
    setBusy(`attack-${targetId}`);
    const result = await launchAttack(country.id, targetId);
    setLastBattle(result);
    await refresh();
    onChanged();
    setBusy(null);
  }

  async function handleWmd(targetId: number, unitKey: string) {
    if (!confirm(`Launch ${unitKey.replace(/_/g, " ")} against this target? This cannot be undone.`)) return;
    setBusy(`wmd-${targetId}`);
    const result = await launchWmd(country.id, targetId, unitKey);
    setLastBattle(result);
    await refresh();
    onChanged();
    setBusy(null);
  }

  const attackUnits = units.filter((u) => u.role === "attack");
  const defenceUnits = units.filter((u) => u.role === "defence");
  const specialWeapons = units.filter((u) => u.role === "special_weapon");
  const ownedWmds = specialWeapons.filter((u) => u.owned_count > 0);

  // Item 16: total force strength summaries.
  const totalAttack = units.reduce((s, u) => s + u.attack_stat * u.owned_count, 0);
  const totalDefence = units.reduce((s, u) => s + u.defence_stat * u.owned_count, 0);
  const totalUnits = units.reduce((s, u) => s + u.owned_count, 0);

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Military</h2>

      {/* Force strength summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-black/20 rounded-xl px-4 py-3 border border-white/5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Total Attack</div>
          <div className="text-lg font-semibold text-[var(--accent-primary)]">
            {Math.round(totalAttack).toLocaleString()}
          </div>
        </div>
        <div className="bg-black/20 rounded-xl px-4 py-3 border border-white/5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Total Defence</div>
          <div className="text-lg font-semibold text-[var(--accent-secondary)]">
            {Math.round(totalDefence).toLocaleString()}
          </div>
        </div>
        <div className="bg-black/20 rounded-xl px-4 py-3 border border-white/5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Total Units</div>
          <div className="text-lg font-semibold">{totalUnits.toLocaleString()}</div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <UnitGroup
          title="Attack Units"
          list={attackUnits}
          buyAmount={buyAmount}
          setBuyAmount={setBuyAmount}
          onBuy={handleBuy}
          busy={busy}
        />
        <UnitGroup
          title="Defence Units"
          list={defenceUnits}
          buyAmount={buyAmount}
          setBuyAmount={setBuyAmount}
          onBuy={handleBuy}
          busy={busy}
        />
      </div>

      {specialWeapons.length > 0 && (
        <div>
          <UnitGroup
            title="Special Weapons (WMDs) — bypass normal combat entirely, launched separately below"
            list={specialWeapons}
            buyAmount={buyAmount}
            setBuyAmount={setBuyAmount}
            onBuy={handleBuy}
            busy={busy}
          />
        </div>
      )}

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-sm uppercase tracking-wide text-[var(--text-muted)] mb-3">
          Valid Attack Targets
        </h3>
        {targets.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            No countries currently within your matchmaking range. This widens automatically the
            longer none are found — check back soon.
          </p>
        ) : (
          <ul className="space-y-2">
            {targets.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between bg-black/10 rounded-lg px-4 py-2"
              >
                <span>
                  {t.country_name}{" "}
                  {t.origin === "ai_neutral_pool" && (
                    <span className="text-xs text-[var(--accent-secondary)]">(AI-controlled)</span>
                  )}
                  <span className="text-xs text-[var(--text-muted)] ml-2">
                    Power: {t.power_score.toFixed(0)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <button
                    onClick={() => handleAttack(t.id)}
                    disabled={busy === `attack-${t.id}`}
                    className="text-xs rounded-full px-3 py-1 bg-[var(--accent-secondary)] text-[var(--text-primary)] font-medium disabled:opacity-50"
                  >
                    {busy === `attack-${t.id}` ? "Attacking…" : "Attack"}
                  </button>
                  {ownedWmds.map((w) => (
                    <button
                      key={w.key}
                      onClick={() => handleWmd(t.id, w.key)}
                      disabled={busy === `wmd-${t.id}`}
                      className="text-xs rounded-full px-3 py-1 bg-red-900/60 text-[var(--text-primary)] font-medium disabled:opacity-50"
                      title={`Launch ${w.display_name} (${w.owned_count} in stock)`}
                    >
                      {busy === `wmd-${t.id}` ? "Launching…" : `☢ ${w.display_name}`}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {lastBattle && (
        <div className="pt-4 border-t border-white/5 text-sm">
          <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-1">
            Last Battle Report
          </h3>
          {lastBattle.ok ? (
            <p>{lastBattle.reportText}</p>
          ) : (
            <p className="text-[var(--accent-secondary)]">{lastBattle.error}</p>
          )}
        </div>
      )}
    </section>
  );
}

function UnitGroup({
  title,
  list,
  buyAmount,
  setBuyAmount,
  onBuy,
  busy,
}: {
  title: string;
  list: UnitRosterEntry[];
  buyAmount: Record<string, number>;
  setBuyAmount: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  onBuy: (key: string) => void;
  busy: string | null;
}) {
  return (
    <div>
      <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">{title}</h3>
      <div className="space-y-2">
        {list.map((u) => (
          <div
            key={u.key}
            className={`rounded-xl p-3 border ${
              u.unlocked ? "border-white/10" : "border-white/5 opacity-40"
            } bg-black/10`}
          >
            <div className="flex justify-between items-baseline">
              <span className="font-medium text-sm">{u.display_name}</span>
              <span className="text-xs text-[var(--text-muted)]">
                Owned: {u.owned_count}
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-1">
              ATK {u.attack_stat} · DEF {u.defence_stat} · HP {u.health_stat} · SPD {u.speed_stat} · {u.cost_money}💰
            </div>
            {u.unlocked && (
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  min={1}
                  value={buyAmount[u.key] ?? 1}
                  onChange={(e) =>
                    setBuyAmount((prev) => ({ ...prev, [u.key]: Number(e.target.value) }))
                  }
                  className="w-16 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
                />
                <button
                  onClick={() => onBuy(u.key)}
                  disabled={busy === u.key}
                  className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50"
                >
                  {busy === u.key ? "Buying…" : "Buy"}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
