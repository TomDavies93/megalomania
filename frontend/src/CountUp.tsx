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
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

export function CountUp({ value, decimals = 0, suffix = "", className = "" }: CountUpProps) {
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
    <span className={`${className} ${pulsing ? "pulse-on-change rounded-lg px-1" : ""}`}>
      {display.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}
