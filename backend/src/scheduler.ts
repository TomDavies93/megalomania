// scheduler.ts
// The game is built around "1 tick = 1 hour", and the tick engine's own comments
// said production would use "a real scheduler". None was ever written. The
// result: the world only moved when a human pressed a button, and because
// POST /api/tick/run was unauthenticated, ANY stranger could advance the entire
// game for every player as fast as they could send requests (a full run to the
// Space Age took under four seconds).
//
// This is that missing scheduler. Two properties matter:
//
//  1. CATCH-UP. A plain setInterval loses time whenever the process restarts or
//     the host sleeps the container — players would silently lose hours. Instead
//     we persist the last tick's timestamp and, on each check, run however many
//     whole intervals have elapsed since then. Restarts cost nothing.
//
//  2. A BURST CAP. If the server was down for a week we do not want to run 168
//     ticks in one blocking loop. We cap the catch-up per check and let it drain
//     over subsequent checks.

import { db } from "./db.js";
import { runGlobalTick } from "./tickEngine.js";

const DEFAULT_TICK_INTERVAL_MS = 3_600_000; // one in-game hour
const MIN_TICK_INTERVAL_MS = 1_000; // guard rail: never faster than 1s/tick

/**
 * Parse the interval defensively. A bare `Number(process.env.X ?? default)` is a
 * trap here:
 *   - an env var that exists but is BLANK (very easy to do in a Railway/Netlify
 *     dashboard) yields Number("") === 0 -> `elapsed / 0` is Infinity, so the
 *     scheduler would fire its full catch-up burst on EVERY check — the game
 *     would sprint through the ages.
 *   - a typo like "1 hour" yields NaN -> setInterval(fn, NaN) fires immediately
 *     and repeatedly, and `new Date(NaN).toISOString()` throws RangeError,
 *     killing the scheduler on every check.
 * Anything not a sane positive number falls back to the default, loudly.
 */
function parseInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_TICK_INTERVAL_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < MIN_TICK_INTERVAL_MS) {
    console.warn(
      `[scheduler] TICK_INTERVAL_MS=${JSON.stringify(raw)} is not a usable interval; ` +
        `falling back to ${DEFAULT_TICK_INTERVAL_MS}ms (1 hour).`
    );
    return DEFAULT_TICK_INTERVAL_MS;
  }
  return n;
}

/** One in-game hour by default. Override for testing/faster seasons. */
export const TICK_INTERVAL_MS = parseInterval(process.env.TICK_INTERVAL_MS);

/** How often we check whether a tick is due. */
const CHECK_INTERVAL_MS = Math.min(60_000, Math.max(1_000, TICK_INTERVAL_MS));

/** Never run more than this many catch-up ticks in a single check. */
const MAX_CATCHUP_TICKS = 12;

function lastTickAt(): number {
  const row = db.prepare("SELECT last_tick_at FROM planet_state WHERE id = 1").get() as
    | { last_tick_at: string | null }
    | undefined;
  if (!row?.last_tick_at) return 0;
  const raw = row.last_tick_at;
  const t = new Date(raw.includes("T") ? raw : raw + "Z").getTime();
  return Number.isFinite(t) ? t : 0;
}

function markTicked(at: number) {
  // Belt and braces: new Date(NaN).toISOString() throws RangeError, which would
  // take the scheduler down on every check.
  const safe = Number.isFinite(at) ? at : Date.now();
  db.prepare("UPDATE planet_state SET last_tick_at = ? WHERE id = 1").run(
    new Date(safe).toISOString()
  );
}

/** Run any ticks that are due. Exported so it can be tested directly. */
export function runDueTicks(now = Date.now()): number {
  const last = lastTickAt();
  if (last === 0) {
    // First ever run: start the clock, don't retroactively tick.
    markTicked(now);
    return 0;
  }

  const elapsed = now - last;
  if (elapsed < TICK_INTERVAL_MS) return 0;

  const due = Math.floor(elapsed / TICK_INTERVAL_MS);
  const toRun = Math.min(due, MAX_CATCHUP_TICKS);

  for (let i = 0; i < toRun; i++) {
    try {
      runGlobalTick();
    } catch (err) {
      console.error("[scheduler] tick failed:", err);
      break;
    }
  }

  // Advance the clock only by the ticks we actually ran, so any remainder is
  // still owed and drains on the next check.
  markTicked(last + toRun * TICK_INTERVAL_MS);
  return toRun;
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startScheduler() {
  if (timer) return;
  // Catch up immediately on boot (covers restarts/deploys), then poll.
  runDueTicks();
  timer = setInterval(() => {
    try {
      runDueTicks();
    } catch (err) {
      console.error("[scheduler] check failed:", err);
    }
  }, CHECK_INTERVAL_MS);
  // Don't hold the process open on shutdown.
  if (typeof timer.unref === "function") timer.unref();
  console.log(
    `[scheduler] running: 1 tick every ${TICK_INTERVAL_MS / 1000}s (checking every ${
      CHECK_INTERVAL_MS / 1000
    }s)`
  );
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Seconds until the next tick, for the UI. */
export function secondsUntilNextTick(now = Date.now()): number {
  const last = lastTickAt();
  if (last === 0) return Math.round(TICK_INTERVAL_MS / 1000);
  const next = last + TICK_INTERVAL_MS;
  return Math.max(0, Math.round((next - now) / 1000));
}
