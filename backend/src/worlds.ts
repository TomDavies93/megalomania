// worlds.ts
// Item 1 & 2: players pick a WORLD before founding a country. Worlds spawn
// automatically as the newest one fills up (player count) or ages out (time
// cutoff), so there's always exactly one "open" world accepting newcomers.
//
// Each world has a type that materially changes how a country on it plays:
//   green  — lush: strong food and wood, poorer mining
//   ocean  — island seas: best food, little timber, rich gold/trade
//   ice    — harsh: poor food and timber, but the exposed rock is rich in
//            metal/uranium, and the hard life breeds a focused, studious people
//
// Item 2: each world tracks its own day count since creation, and the galaxy
// tracks days since this whole "season" of the game began.

import { db } from "./db.js";

export type WorldType = "green" | "ocean" | "ice";

/** A world is declared full once it holds this many countries... */
export const WORLD_PLAYER_CAP = 15;
/** ...or once it's been open this long, whichever comes first (item 1). */
export const WORLD_MAX_AGE_DAYS = 7;

export interface WorldEffects {
  food_mult: number;
  wood_mult: number;
  metal_mult: number;
  gold_mult: number;
  uranium_mult: number;
  oil_mult: number;
  research_mult: number;
  description: string;
}

const WORLD_EFFECTS: Record<WorldType, WorldEffects> = {
  green: {
    food_mult: 1.15,
    wood_mult: 1.5,
    metal_mult: 0.9,
    gold_mult: 0.9,
    uranium_mult: 0.9,
    oil_mult: 1.0,
    research_mult: 1.0,
    description: "Lush forests and fertile soil: strong food and abundant timber, but poorer ore.",
  },
  ocean: {
    food_mult: 1.3,
    wood_mult: 0.7,
    metal_mult: 0.9,
    gold_mult: 1.3,
    uranium_mult: 0.8,
    oil_mult: 1.25,
    research_mult: 1.0,
    description:
      "Scattered isles and rich seas: the best food in the galaxy and lucrative gold and oil, but little timber.",
  },
  ice: {
    food_mult: 0.75,
    wood_mult: 0.5,
    metal_mult: 1.5,
    gold_mult: 1.0,
    uranium_mult: 1.5,
    oil_mult: 0.9,
    research_mult: 1.15,
    description:
      "A frozen, unforgiving rock: farming and forestry struggle, but exposed ore is everywhere and the hard life breeds studious people.",
  },
};

const WORLD_NAMES = [
  "Verdance", "Tethys", "Borealis", "Calidon", "Maris", "Frosthold",
  "Elysia", "Nereid", "Glacius", "Sylvara", "Thalassa", "Rimefell",
  "Aurelia", "Pelagos", "Hibernia", "Viridian", "Coralis", "Nivalis",
];

export function worldEffects(type: WorldType): WorldEffects {
  return WORLD_EFFECTS[type] ?? WORLD_EFFECTS.green;
}

/** Effects for whichever world a country lives on. Falls back to neutral-ish
 *  green for any country without a world (e.g. pre-existing live data). */
export function effectsForCountry(countryId: number): WorldEffects {
  const row = db
    .prepare(
      `SELECT w.world_type FROM countries c
       LEFT JOIN worlds w ON w.id = c.world_id
       WHERE c.id = ?`
    )
    .get(countryId) as { world_type: WorldType | null } | undefined;
  if (!row || !row.world_type) return WORLD_EFFECTS.green;
  return worldEffects(row.world_type);
}

function daysSince(iso: string): number {
  const then = new Date(iso.includes("T") ? iso : iso + "Z").getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.floor((Date.now() - then) / 86_400_000);
}

/** Galaxy day: how long this season of the game has been running (item 2). */
export function getGalaxyDay(): number {
  const g = db.prepare("SELECT started_at FROM galaxy WHERE id = 1").get() as
    | { started_at: string }
    | undefined;
  if (!g) return 1;
  return daysSince(g.started_at) + 1; // day 1 on launch day
}

export interface WorldSummary {
  id: number;
  name: string;
  world_type: WorldType;
  status: string;
  created_at: string;
  country_count: number;
  world_day: number;
  effects: WorldEffects;
  is_open: boolean;
}

function rowToSummary(w: any): WorldSummary {
  return {
    id: w.id,
    name: w.name,
    world_type: w.world_type,
    status: w.status,
    created_at: w.created_at,
    country_count: w.country_count ?? 0,
    world_day: daysSince(w.created_at) + 1, // item 2: day 1, 2, 3...
    effects: worldEffects(w.world_type),
    is_open: w.status === "open",
  };
}

export function listWorlds(): WorldSummary[] {
  ensureOpenWorld();
  const rows = db
    .prepare(
      `SELECT w.*, (SELECT COUNT(*) FROM countries c WHERE c.world_id = w.id) as country_count
       FROM worlds w ORDER BY w.id DESC`
    )
    .all() as any[];
  return rows.map(rowToSummary);
}

export function getWorld(worldId: number): WorldSummary | null {
  const w = db
    .prepare(
      `SELECT w.*, (SELECT COUNT(*) FROM countries c WHERE c.world_id = w.id) as country_count
       FROM worlds w WHERE w.id = ?`
    )
    .get(worldId) as any;
  return w ? rowToSummary(w) : null;
}

function createWorld(): number {
  const types: WorldType[] = ["green", "ocean", "ice"];
  const used = db.prepare("SELECT COUNT(*) as c FROM worlds").get() as { c: number };
  // Rotate types so the galaxy always offers variety rather than random runs.
  const type = types[used.c % types.length];
  const name =
    WORLD_NAMES[used.c % WORLD_NAMES.length] +
    (used.c >= WORLD_NAMES.length ? ` ${Math.floor(used.c / WORLD_NAMES.length) + 1}` : "");
  const r = db
    .prepare("INSERT INTO worlds (name, world_type, status) VALUES (?, ?, 'open')")
    .run(name, type);
  return Number(r.lastInsertRowid);
}

/**
 * Item 1's auto-spawn rule. Closes the open world once it hits the player cap
 * or the time cutoff, then opens a fresh one. Always leaves exactly one world
 * accepting new countries. Safe to call on every read.
 */
export function ensureOpenWorld(): number {
  const open = db
    .prepare(
      `SELECT w.*, (SELECT COUNT(*) FROM countries c WHERE c.world_id = w.id) as country_count
       FROM worlds w WHERE w.status = 'open' ORDER BY w.id DESC LIMIT 1`
    )
    .get() as any;

  if (!open) return createWorld();

  const full = open.country_count >= WORLD_PLAYER_CAP;
  const expired = daysSince(open.created_at) >= WORLD_MAX_AGE_DAYS;
  if (full || expired) {
    db.prepare("UPDATE worlds SET status = 'full' WHERE id = ?").run(open.id);
    return createWorld();
  }
  return open.id;
}

/** The world new countries are placed in unless the player picks another. */
export function getOpenWorldId(): number {
  return ensureOpenWorld();
}

/** A player may only join a world that's still accepting countries. */
export function canJoinWorld(worldId: number): { ok: boolean; error?: string } {
  const w = getWorld(worldId);
  if (!w) return { ok: false, error: "world not found" };
  if (w.status !== "open") {
    return { ok: false, error: `${w.name} is full — pick a world that's still open` };
  }
  return { ok: true };
}


/** True when both countries live on the same world. Used to keep transfers,
 *  groups and diplomacy inside a single world (item 1). */
export function sameWorld(countryA: number, countryB: number): boolean {
  const r = db
    .prepare(
      "SELECT (SELECT world_id FROM countries WHERE id = ?) as a, (SELECT world_id FROM countries WHERE id = ?) as b"
    )
    .get(countryA, countryB) as { a: number | null; b: number | null } | undefined;
  if (!r) return false;
  return r.a === r.b;
}
