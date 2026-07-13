// InterplayDiagram.tsx
// The "if we get one thing right, get this right" element from
// megalomania-ui-art-direction.md §3 — a soft glowing node-and-connection
// diagram showing Tax -> Approval -> Migration -> Population -> Food -> Approval
// as a live loop, with node glow intensity tied to current values.

import { motion } from "framer-motion";
import type { Country } from "./api";

interface Node {
  id: string;
  label: string;
  x: number;
  y: number;
  intensity: number; // 0-1, drives glow radius/opacity
}

interface Edge {
  from: string;
  to: string;
  strength: number; // 0-1
}

export function InterplayDiagram({ country }: { country: Country }) {
  const foodBalance = clamp01(country.food_reserve / (country.population * 2 || 1));
  const taxPressure = clamp01(country.tax_rate_pct / 100);
  const approvalNorm = clamp01(country.approval_rating / 100);
  const populationNorm = clamp01(country.population / 5000);

  const nodes: Node[] = [
    { id: "tax", label: "Tax Rate", x: 60, y: 60, intensity: taxPressure },
    { id: "approval", label: "Approval", x: 300, y: 40, intensity: approvalNorm },
    { id: "migration", label: "Migration", x: 500, y: 100, intensity: 1 - approvalNorm },
    { id: "population", label: "Population", x: 460, y: 220, intensity: populationNorm },
    { id: "food", label: "Food Supply", x: 220, y: 220, intensity: foodBalance },
  ];

  const edges: Edge[] = [
    { from: "tax", to: "approval", strength: taxPressure },
    { from: "approval", to: "migration", strength: 1 - approvalNorm },
    { from: "migration", to: "population", strength: 1 - approvalNorm },
    { from: "population", to: "food", strength: populationNorm },
    { from: "food", to: "approval", strength: 1 - foodBalance },
  ];

  const nodeById = Object.fromEntries(nodes.map((n) => [n.id, n]));

  return (
    <svg viewBox="0 0 560 280" className="w-full h-auto">
      {edges.map((e, i) => {
        const a = nodeById[e.from];
        const b = nodeById[e.to];
        return (
          <motion.line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--accent-primary)"
            strokeWidth={1 + e.strength * 3}
            strokeOpacity={0.25 + e.strength * 0.5}
            strokeLinecap="round"
            animate={{ strokeOpacity: [0.25 + e.strength * 0.3, 0.25 + e.strength * 0.6, 0.25 + e.strength * 0.3] }}
            transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          />
        );
      })}
      {nodes.map((n) => {
        const intensity = Number.isFinite(n.intensity) ? n.intensity : 0;
        const baseR = 18 + intensity * 10;
        return (
        <g key={n.id}>
          <motion.circle
            cx={n.x}
            cy={n.y}
            r={baseR}
            fill="var(--accent-secondary)"
            fillOpacity={0.15 + intensity * 0.35}
            animate={{ fillOpacity: [0.15 + intensity * 0.35, 0.15 + intensity * 0.5, 0.15 + intensity * 0.35] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          />
          <circle cx={n.x} cy={n.y} r={10} fill="var(--glow)" fillOpacity={0.5 + intensity * 0.5} />
          <text
            x={n.x}
            y={n.y + 34}
            textAnchor="middle"
            fontSize="12"
            fill="var(--text-muted)"
            className="select-none"
          >
            {n.label}
          </text>
        </g>
        );
      })}
    </svg>
  );
}

function clamp01(v: number) {
  if (!Number.isFinite(v)) return 0; // undefined/null/NaN/Infinity -> safe 0
  return Math.min(1, Math.max(0, v));
}
