// CountUp.tsx
// The single highest-leverage ASMR element from megalomania-ui-art-direction.md §3:
// numbers animate through their delta with easing rather than snapping instantly,
// and pulse softly when they change. Deliberately hand-rolled with
// requestAnimationFrame rather than a dependency — this is simple enough not
// to need one, per the "cheapest and most efficient" stack direction.

import { useEffect, useRef, useState } from "react";

interface CountUpProps {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
  /** Abbreviate large values (12.3M, 1.4B) so they fit narrow mobile cards.
   *  The economy scales exponentially into the billions, so the raw
   *  toLocaleString form overflows a 3-column mobile grid badly. */
  compact?: boolean;
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function formatValue(v: number, decimals: number, compact: boolean): string {
  if (!Number.isFinite(v)) return "0";
  if (!compact) {
    return v.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(1)}T`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${Math.round(v / 1e3).toLocaleString()}k`;
  // Below 10k, show the real number — but drop cosmetic decimals once we're
  // into the thousands so "4,320.00" can't overflow either.
  if (abs >= 1e3) return Math.round(v).toLocaleString();
  return v.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function CountUp({ value, decimals = 0, suffix = "", className = "", compact = false }: CountUpProps) {
  const [display, setDisplay] = useState(value);
  const [pulsing, setPulsing] = useState(false);
  const displayRef = useRef(value); // tracks the currently-shown value across frames
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const from = displayRef.current; // animate from what's on screen NOW, even mid-flight
    const to = value;
    if (from === to) return;

    setPulsing(true);
    const duration = 800;
    const start = performance.now();

    function tick(now: number) {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      const eased = easeOutCubic(t);
      const current = from + (to - from) * eased;
      displayRef.current = current;
      setDisplay(current);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        displayRef.current = to;
        setPulsing(false);
      }
    }
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span
      className={`${className} ${pulsing ? "pulse-on-change rounded-lg px-1" : ""}`}
      title={
        compact
          ? `${value.toLocaleString(undefined, { maximumFractionDigits: decimals })}${suffix}`
          : undefined
      }
    >
      {formatValue(display, decimals, compact)}
      {suffix}
    </span>
  );
}
