// space.ts
// Implements GDD §10 + formulas §7. Simplifications from the full design,
// noted where they matter:
//  - Ship travel resolves immediately rather than over multiple ticks
//    (formulas §7's TravelTime_ticks = Distance / PropulsionSpeed is
//    computed and returned so the frontend can show it, but this slice
//    doesn't hold a ship "in transit" across ticks yet).
//  - The galaxy is genuinely 100,000 x 100,000 (GDD §10.4) and bodies are
//    generated lazily on search rather than pre-populated, since
//    pre-seeding 10 billion cells obviously isn't sensible.
//  - Colonization skips the "target must be Modern Age+" gate from GDD
//    §10.6 because celestial bodies in this slice aren't full country/age
//    entities — that gate matters once multi-planet play (a native
//    population to protect) is modeled, which is beyond this slice.

import { db } from "./db.js";
import { createCapitalCity } from "./cities.js";

export type PropulsionType = "jump_hole" | "ion" | "hyperspace" | "solar" | "sub_light";

// GDD §10.1 — relative stats per propulsion type (speed/fuel efficiency/cargo).
export const PROPULSION_DATA: Record<
  PropulsionType,
  { speed: number; fuel_efficiency: number; cargo: number; base_cost: number }
> = {
  jump_hole: { speed: 10, fuel_efficiency: 0.3, cargo: 20, base_cost: 900 },
  ion: { speed: 6, fuel_efficiency: 0.8, cargo: 60, base_cost: 500 },
  hyperspace: { speed: 4, fuel_efficiency: 0.9, cargo: 90, base_cost: 450 },
  solar: { speed: 2, fuel_efficiency: 1.2, cargo: 130, base_cost: 400 },
  sub_light: { speed: 1, fuel_efficiency: 0.2, cargo: 15, base_cost: 150 },
};

function hasResearch(countryId: number, key: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM country_research cr JOIN research_items ri ON ri.id = cr.research_item_id
       WHERE cr.country_id = ? AND ri.key = ? AND cr.status = 'completed'`
    )
    .get(countryId, key);
  return !!row;
}

export function buildShip(
  countryId: number,
  name: string,
  shipClass: "colony" | "trade" | "battleship",
  propulsion: PropulsionType
): { ok: boolean; error?: string } {
  if (!hasResearch(countryId, "space_dock")) {
    return { ok: false, error: "Space Dock research required to build ships" };
  }

  const data = PROPULSION_DATA[propulsion];
  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.money < data.base_cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(data.base_cost, countryId);
  db.prepare(
    `INSERT INTO ships (country_id, name, ship_class, propulsion, fuel_capacity, cargo_capacity, status)
     VALUES (?, ?, ?, ?, ?, ?, 'orbiting')`
  ).run(countryId, name, shipClass, propulsion, 100, data.cargo);

  return { ok: true };
}

export function getShips(countryId: number) {
  return db.prepare("SELECT * FROM ships WHERE country_id = ?").all(countryId);
}

export function loadFuel(
  shipId: number,
  countryId: number,
  amount: number
): { ok: boolean; error?: string } {
  const ship = db
    .prepare("SELECT * FROM ships WHERE id = ? AND country_id = ?")
    .get(shipId, countryId) as { id: number; fuel_current: number; fuel_capacity: number } | undefined;
  if (!ship) return { ok: false, error: "ship not found" };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "fuel amount must be positive" };

  const newFuel = Math.min(ship.fuel_capacity, ship.fuel_current + amount);
  const actualAmount = newFuel - ship.fuel_current;

  const country = db.prepare("SELECT uranium_reserve FROM countries WHERE id = ?").get(countryId) as {
    uranium_reserve: number;
  };
  if (country.uranium_reserve < actualAmount) return { ok: false, error: "insufficient uranium" };

  db.prepare("UPDATE countries SET uranium_reserve = uranium_reserve - ? WHERE id = ?").run(
    actualAmount,
    countryId
  );
  db.prepare("UPDATE ships SET fuel_current = ? WHERE id = ?").run(newFuel, shipId);

  return { ok: true };
}

/** formulas.md §7 — fuel/time cost for a move (see file header re: immediate-resolution simplification). */
export function estimateTravel(propulsion: PropulsionType, distance: number) {
  const data = PROPULSION_DATA[propulsion];
  return {
    fuelRequired: distance / data.fuel_efficiency,
    travelTimeTicks: Math.ceil(distance / data.speed),
  };
}

export function moveShip(
  shipId: number,
  countryId: number,
  destX: number,
  destY: number
): { ok: boolean; error?: string } {
  const ship = db
    .prepare("SELECT * FROM ships WHERE id = ? AND country_id = ?")
    .get(shipId, countryId) as
    | { id: number; propulsion: PropulsionType; fuel_current: number; galaxy_x: number | null; galaxy_y: number | null }
    | undefined;
  if (!ship) return { ok: false, error: "ship not found" };
  if (!Number.isFinite(destX) || !Number.isFinite(destY)) {
    return { ok: false, error: "destination coordinates must be valid numbers" };
  }

  const originX = ship.galaxy_x ?? 0;
  const originY = ship.galaxy_y ?? 0;
  const distance = Math.sqrt((destX - originX) ** 2 + (destY - originY) ** 2);
  const { fuelRequired } = estimateTravel(ship.propulsion, distance);

  if (ship.fuel_current < fuelRequired) {
    return { ok: false, error: "insufficient fuel loaded for this trip" };
  }

  db.prepare(
    "UPDATE ships SET galaxy_x = ?, galaxy_y = ?, fuel_current = fuel_current - ?, status = 'orbiting', orbiting_planet_id = NULL WHERE id = ?"
  ).run(destX, destY, fuelRequired, shipId);

  return { ok: true };
}

// --- Exploration, GDD §10.4 ---

const SEARCH_DISCOVERY_CHANCE = 0.15; // tuning constant for this slice

export function searchGalaxy(
  countryId: number,
  centerX: number,
  centerY: number,
  radius: 1 | 3 | 5 | 7 | 9 | 11
): { ok: boolean; error?: string; discovered?: unknown[] } {
  if (!hasResearch(countryId, "telescope")) {
    return { ok: false, error: "Telescope research required to search" };
  }
  if (radius > 1 && !hasResearch(countryId, "radio_telescope")) {
    return { ok: false, error: "Radio Telescope research required for wider search areas" };
  }
  if (centerX < 0 || centerX > 100000 || centerY < 0 || centerY > 100000) {
    return { ok: false, error: "coordinates must be within the 100,000 x 100,000 galaxy" };
  }

  const discovered: { body_type: string; galaxy_x: number; galaxy_y: number }[] = [];
  const half = Math.floor(radius / 2);

  for (let dx = -half; dx <= half; dx++) {
    for (let dy = -half; dy <= half; dy++) {
      const x = centerX + dx;
      const y = centerY + dy;

      const existing = db
        .prepare("SELECT * FROM celestial_bodies WHERE galaxy_x = ? AND galaxy_y = ?")
        .get(x, y);
      if (existing) continue;

      if (Math.random() < SEARCH_DISCOVERY_CHANCE) {
        const bodyType = ["world", "moon", "asteroid"][Math.floor(Math.random() * 3)];
        db.prepare(
          `INSERT INTO celestial_bodies (body_type, galaxy_x, galaxy_y, discovered_by_country_id, discovered_at)
           VALUES (?, ?, ?, ?, datetime('now'))`
        ).run(bodyType, x, y, countryId);
        discovered.push({ body_type: bodyType, galaxy_x: x, galaxy_y: y });
      }
    }
  }

  return { ok: true, discovered };
}

export function makeBodyPublic(bodyId: number, countryId: number): { ok: boolean; error?: string } {
  const body = db.prepare("SELECT * FROM celestial_bodies WHERE id = ?").get(bodyId) as
    | { discovered_by_country_id: number | null }
    | undefined;
  if (!body) return { ok: false, error: "body not found" };
  if (body.discovered_by_country_id !== countryId) {
    return { ok: false, error: "only the discoverer can make this public" };
  }
  db.prepare("UPDATE celestial_bodies SET is_public = 1 WHERE id = ?").run(bodyId);
  return { ok: true };
}

export function getKnownBodies(countryId: number) {
  return db
    .prepare(
      "SELECT * FROM celestial_bodies WHERE is_public = 1 OR discovered_by_country_id = ? ORDER BY discovered_at DESC"
    )
    .all(countryId);
}

// --- Colonization, GDD §10.6 ---

const MAX_COLONIES = 3;
const MAX_SEED_RESEARCH = 5;

export function foundColony(
  homeCountryId: number,
  shipId: number,
  bodyId: number,
  colonyName: string,
  seedResearchKeys: string[]
): { ok: boolean; error?: string; colonyCountryId?: number } {
  if (seedResearchKeys.length > MAX_SEED_RESEARCH) {
    return { ok: false, error: `can only bring ${MAX_SEED_RESEARCH} research items to a new colony` };
  }

  const existingColonies = db
    .prepare("SELECT COUNT(*) as count FROM colonies WHERE home_country_id = ?")
    .get(homeCountryId) as { count: number };
  if (existingColonies.count >= MAX_COLONIES) {
    return { ok: false, error: `maximum of ${MAX_COLONIES} colonies already reached` };
  }

  const ship = db
    .prepare("SELECT * FROM ships WHERE id = ? AND country_id = ? AND ship_class = 'colony'")
    .get(shipId, homeCountryId) as { id: number; galaxy_x: number; galaxy_y: number } | undefined;
  if (!ship) return { ok: false, error: "colony ship not found or not owned by this country" };

  const body = db.prepare("SELECT * FROM celestial_bodies WHERE id = ?").get(bodyId) as
    | { id: number; galaxy_x: number; galaxy_y: number }
    | undefined;
  if (!body) return { ok: false, error: "celestial body not found" };
  if (ship.galaxy_x !== body.galaxy_x || ship.galaxy_y !== body.galaxy_y) {
    return { ok: false, error: "colony ship must be at the target body's location" };
  }

  for (const key of seedResearchKeys) {
    const completed = db
      .prepare(
        `SELECT 1 FROM country_research cr JOIN research_items ri ON ri.id = cr.research_item_id
         WHERE cr.country_id = ? AND ri.key = ? AND cr.status = 'completed'`
      )
      .get(homeCountryId, key);
    if (!completed) {
      return { ok: false, error: `research "${key}" has not been completed by the home country` };
    }
  }

  const homeOwner = db
    .prepare("SELECT owner_user_id FROM countries WHERE id = ?")
    .get(homeCountryId) as { owner_user_id: number | null } | undefined;

  const result = db
    .prepare(
      `INSERT INTO countries (country_name, capital_city_name, current_age, land, population, owner_user_id)
       VALUES (?, ?, 'space', 20, 100, ?)`
    )
    .run(colonyName, `${colonyName} Landing`, homeOwner?.owner_user_id ?? null);
  const colonyCountryId = Number(result.lastInsertRowid);
  createCapitalCity(colonyCountryId, `${colonyName} Landing`);

  db.prepare(
    `INSERT INTO colonies (home_country_id, colony_country_id, celestial_body_id, seed_research_keys)
     VALUES (?, ?, ?, ?)`
  ).run(homeCountryId, colonyCountryId, bodyId, JSON.stringify(seedResearchKeys));

  for (const key of seedResearchKeys) {
    const item = db.prepare("SELECT * FROM research_items WHERE key = ?").get(key) as
      | { id: number; effect_json: string; cost_research_points: number }
      | undefined;
    if (!item) continue;
    db.prepare(
      `INSERT INTO country_research (country_id, research_item_id, status, progress_points, completed_at)
       VALUES (?, ?, 'completed', ?, datetime('now'))`
    ).run(colonyCountryId, item.id, item.cost_research_points);

    const effects = JSON.parse(item.effect_json);
    if (effects.farming_tech_bonus) {
      db.prepare("UPDATE countries SET farming_tech = farming_tech + ? WHERE id = ?").run(
        effects.farming_tech_bonus,
        colonyCountryId
      );
    }
    if (effects.business_tech_bonus) {
      db.prepare("UPDATE countries SET business_tech = business_tech + ? WHERE id = ?").run(
        effects.business_tech_bonus,
        colonyCountryId
      );
    }
  }

  // Consume the colony ship — it's spent on founding, per genre convention.
  db.prepare("DELETE FROM ships WHERE id = ?").run(shipId);

  return { ok: true, colonyCountryId };
}

export function getColonies(homeCountryId: number) {
  return db
    .prepare(
      `SELECT c.id, c.colony_country_id, cc.country_name as colony_name, c.celestial_body_id,
              c.founded_at, c.seed_research_keys
       FROM colonies c JOIN countries cc ON cc.id = c.colony_country_id
       WHERE c.home_country_id = ?`
    )
    .all(homeCountryId);
}
