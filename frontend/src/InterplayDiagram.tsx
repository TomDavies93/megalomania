// InterplayDiagram.tsx
// Item 7: shows WHAT is flowing WHERE and whether each effect is helping or
// hurting right now.
//
// Layout is a clear two-part story instead of a scattered graph:
//   top row    = the four levers you control
//   bottom triangle = the live Approval -> Population -> Food -> Approval loop
//
// Every arrow is directional and coloured by its CURRENT sign, computed from
// the same rules the tick engine uses (see backend/src/formulas.ts), so the
// picture never disagrees with the simulation.

import { motion } from "framer-motion";
import type { Country } from "./api";

const POSITIVE = "#4ade80"; // helping
const NEGATIVE = "#f87171"; // hurting

interface DiagramNode {
  id: string;
  label: string;
  value: string;
  x: number;
  y: number;
  r: number;
  labelAbove: boolean;
  intensity: number;
}

interface DiagramEdge {
  from: string;
  to: string;
  positive: boolean;
  strength: number; // 0-1 -> line thickness
  note: string;
}

export function InterplayDiagram({ country }: { country: Country }) {
  // --- Normalisation that works at the new million-scale population ---------
  // (The old version divided population by 5,000 and food by population*2,
  // which pinned every value to its extreme once population started at 1M.)
  const foodNeededPerTick = Math.max(1, safe(country.population) * 0.01);
  const ticksOfFood = safe(country.food_reserve) / foodNeededPerTick;
  const foodHealth = clamp01(ticksOfFood / 20); // 20 ticks of reserve = full bar
  const starving = safe(country.food_reserve) <= 0;

  const approvalNorm = clamp01(safe(country.approval_rating) / 100);
  // Log scale so the node still reads sensibly from 1M through to billions.
  const populationNorm = clamp01(Math.log10(Math.max(10, safe(country.population))) / 9);

  const tax = safe(country.tax_rate_pct);
  const health = safe(country.health_spend_pct);
  const education = safe(country.education_spend_pct);
  const farmland = safe(country.farmland_ratio_pct);

  // --- Signs & strengths, mirroring formulas.ts ----------------------------
  // Approval delta: -(tax-20)*0.1  +sqrt(health)*0.09  +sqrt(edu)*0.07  -3 if starving
  const taxHelps = tax <= 20; // below 20% tax actually RAISES approval
  const taxStrength = clamp01(Math.abs(tax - 20) / 40);
  const healthStrength = clamp01(Math.sqrt(health) / 10);
  const educationStrength = clamp01(Math.sqrt(education) / 10);
  const farmlandStrength = clamp01(farmland / 100);
  // Population growth follows (approval - 50)/50
  const approvalHelpsPop = safe(country.approval_rating) >= 50;
  const popGrowthStrength = clamp01(Math.abs(safe(country.approval_rating) - 50) / 50);

  const nodes: DiagramNode[] = [
    { id: "tax", label: "Tax", value: `${tax.toFixed(0)}%`, x: 48, y: 46, r: 17, labelAbove: true, intensity: clamp01(tax / 100) },
    { id: "health", label: "Health", value: `${health.toFixed(0)}%`, x: 158, y: 46, r: 17, labelAbove: true, intensity: clamp01(health / 100) },
    { id: "education", label: "Education", value: `${education.toFixed(0)}%`, x: 268, y: 46, r: 17, labelAbove: true, intensity: clamp01(education / 100) },
    { id: "farmland", label: "Farmland", value: `${farmland.toFixed(0)}%`, x: 378, y: 46, r: 17, labelAbove: true, intensity: farmlandStrength },
    { id: "approval", label: "Approval", value: `${safe(country.approval_rating).toFixed(0)}%`, x: 120, y: 175, r: 23, labelAbove: true, intensity: approvalNorm },
    { id: "food", label: "Food", value: compact(safe(country.food_reserve)), x: 310, y: 175, r: 23, labelAbove: true, intensity: foodHealth },
    { id: "population", label: "Population", value: compact(safe(country.population)), x: 215, y: 280, r: 23, labelAbove: false, intensity: populationNorm },
  ];

  const edges: DiagramEdge[] = [
    { from: "tax", to: "approval", positive: taxHelps, strength: taxStrength, note: taxHelps ? "low tax" : "high tax" },
    { from: "health", to: "approval", positive: true, strength: healthStrength, note: "wellbeing" },
    { from: "education", to: "approval", positive: true, strength: educationStrength, note: "schooling" },
    { from: "farmland", to: "food", positive: true, strength: farmlandStrength, note: "grows" },
    { from: "food", to: "approval", positive: !starving, strength: starving ? 1 : 0.4, note: starving ? "starving!" : "fed" },
    { from: "approval", to: "population", positive: approvalHelpsPop, strength: popGrowthStrength, note: approvalHelpsPop ? "grows" : "shrinks" },
    { from: "population", to: "food", positive: false, strength: clamp01(populationNorm), note: "eats" },
  ];

  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

  return (
    <div>
      <svg viewBox="0 0 420 340" className="w-full h-auto">
        <defs>
          <marker id="arrow-pos" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={POSITIVE} />
          </marker>
          <marker id="arrow-neg" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={NEGATIVE} />
          </marker>
        </defs>

        {edges.map((e, i) => {
          const a = byId[e.from];
          const b = byId[e.to];
          // Trim the line back to each node's edge so the arrowhead stays visible.
          const [x1, y1, x2, y2] = trim(a.x, a.y, b.x, b.y, a.r + 3, b.r + 6);
          const colour = e.positive ? POSITIVE : NEGATIVE;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          return (
            <g key={i}>
              <motion.line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={colour}
                strokeWidth={1.2 + e.strength * 2.6}
                strokeOpacity={0.45 + e.strength * 0.45}
                strokeLinecap="round"
                markerEnd={`url(#${e.positive ? "arrow-pos" : "arrow-neg"})`}
                animate={{ strokeOpacity: [0.4 + e.strength * 0.3, 0.5 + e.strength * 0.5, 0.4 + e.strength * 0.3] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
              />
              <text x={mx} y={my - 4} textAnchor="middle" fontSize="8.5" fill={colour} fillOpacity={0.85} className="select-none">
                {e.positive ? "+" : "−"} {e.note}
              </text>
            </g>
          );
        })}

        {nodes.map((n) => (
          <g key={n.id}>
            <motion.circle
              cx={n.x}
              cy={n.y}
              r={n.r}
              fill="var(--accent-secondary)"
              fillOpacity={0.18 + n.intensity * 0.32}
              animate={{ fillOpacity: [0.18 + n.intensity * 0.28, 0.18 + n.intensity * 0.45, 0.18 + n.intensity * 0.28] }}
              transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
            />
            <circle cx={n.x} cy={n.y} r={n.r} fill="none" stroke="var(--accent-primary)" strokeOpacity={0.35} strokeWidth={1} />
            <text x={n.x} y={n.y + 3.5} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--text-primary)" className="select-none">
              {n.value}
            </text>
            <text
              x={n.x}
              y={n.labelAbove ? n.y - n.r - 7 : n.y + n.r + 14}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-muted)"
              className="select-none"
            >
              {n.label}
            </text>
          </g>
        ))}
      </svg>

      <div className="flex items-center gap-4 mt-2 text-[11px] text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-0.5 rounded" style={{ background: POSITIVE }} />
          helping
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-0.5 rounded" style={{ background: NEGATIVE }} />
          hurting
        </span>
        <span className="opacity-70">Thicker line = stronger effect</span>
      </div>
    </div>
  );
}

/** Pull a line's endpoints back by each node's radius so arrowheads show. */
function trim(x1: number, y1: number, x2: number, y2: number, padA: number, padB: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return [x1 + ux * padA, y1 + uy * padA, x2 - ux * padB, y2 - uy * padB] as const;
}

function compact(v: number): string {
  if (!Number.isFinite(v)) return "0";
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}k`;
  return v.toFixed(0);
}

function safe(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function clamp01(v: number) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}
