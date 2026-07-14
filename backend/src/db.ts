// db.ts
// Dev/local persistence using Node's built-in SQLite (node:sqlite, Node 22+).
// Field names deliberately mirror megalomania-schema.sql so swapping to a
// real `pg` client for Postgres later is a driver swap, not a rewrite.
// NOTE: node:sqlite is still flagged experimental by Node — fine for local
// dev and prototyping, but the production target remains Postgres per the
// hosting plan (Railway). Swap `db.ts` for a `pg`-backed version when we
// move off this vertical slice.

import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { RESEARCH_SEED } from "./researchData.js";
import { UNIT_SEED } from "./unitData.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// In production (Railway) set DATABASE_PATH to a path on a mounted volume
// (e.g. /data/megalomania.db) so player data survives restarts/redeploys.
// Locally it falls back to a file next to the source.
const DB_PATH = process.env.DATABASE_PATH ?? path.join(__dirname, "..", "megalomania.db");

// Ensure parent directory exists before creating the database
const dbDir = path.dirname(DB_PATH);
await mkdir(dbDir, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  -- Users: real accounts, per the authentication system. Passwords are
  -- never stored in plain text — only a one-way bcrypt hash.
  CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    display_name    TEXT NOT NULL,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS countries (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_name        TEXT NOT NULL,
    capital_city_name   TEXT NOT NULL,
    current_age         TEXT NOT NULL DEFAULT 'stone',

    money               REAL NOT NULL DEFAULT 1000,
    land                REAL NOT NULL DEFAULT 100,
    metal_reserve       REAL NOT NULL DEFAULT 0,
    gold_reserve        REAL NOT NULL DEFAULT 0,
    oil_reserve         REAL NOT NULL DEFAULT 0,
    wood_reserve        REAL NOT NULL DEFAULT 200,
    uranium_reserve     REAL NOT NULL DEFAULT 0,
    food_reserve        REAL NOT NULL DEFAULT 500,

    metal_deposit       REAL NOT NULL DEFAULT 5000,
    gold_deposit        REAL NOT NULL DEFAULT 3000,
    oil_deposit         REAL NOT NULL DEFAULT 4000,
    uranium_deposit     REAL NOT NULL DEFAULT 1500,

    soil                REAL NOT NULL DEFAULT 1.0,
    farming_tech        REAL NOT NULL DEFAULT 1.0,
    farmland_ratio_pct  REAL NOT NULL DEFAULT 80.0,

    population          INTEGER NOT NULL DEFAULT 1000,
    approval_rating      REAL NOT NULL DEFAULT 60.0,
    approval_below_10_since TEXT,

    tax_rate_pct         REAL NOT NULL DEFAULT 20.0,
    health_spend_pct      REAL NOT NULL DEFAULT 10.0,
    education_spend_pct    REAL NOT NULL DEFAULT 10.0,

    origin                  TEXT NOT NULL DEFAULT 'player',
    owner_user_id              INTEGER REFERENCES users(id),
    created_at                 TEXT NOT NULL DEFAULT (datetime('now')),
    last_tick_processed_at        TEXT
  );

  CREATE TABLE IF NOT EXISTS tick_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id      INTEGER NOT NULL REFERENCES countries(id),
    tick_number      INTEGER NOT NULL,
    snapshot_json      TEXT NOT NULL,     -- resource deltas for that tick, drives count-up UI
    events_json           TEXT NOT NULL,     -- human-readable event strings (starvation, unrest, etc.)
    created_at               TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS planet_state (
    id                  INTEGER PRIMARY KEY CHECK (id = 1),
    current_tick_number  INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO planet_state (id, current_tick_number) VALUES (1, 0);

  -- Research: GDD §7, formulas §4. Simplified to a single active research
  -- slot per country for this slice (extra queue slots become the
  -- subscription perk mentioned in the monetization decisions later).
  CREATE TABLE IF NOT EXISTS research_items (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    key                     TEXT NOT NULL UNIQUE,
    display_name            TEXT NOT NULL,
    category                TEXT NOT NULL,   -- military | farming | business | space
    age_tier                TEXT NOT NULL,
    cost_research_points     REAL NOT NULL,
    prerequisite_keys           TEXT NOT NULL DEFAULT '[]',  -- JSON array of research keys
    effect_json                  TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS country_research (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    research_item_id    INTEGER NOT NULL REFERENCES research_items(id),
    status               TEXT NOT NULL DEFAULT 'locked', -- locked | available | in_progress | completed
    progress_points        REAL NOT NULL DEFAULT 0,
    completed_at              TEXT,
    UNIQUE (country_id, research_item_id)
  );

  -- Military: GDD §6, formulas §5. LAND domain only in this slice — see
  -- unitData.ts header for why sea/air are deferred.
  CREATE TABLE IF NOT EXISTS unit_types (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    key                     TEXT NOT NULL UNIQUE,
    display_name            TEXT NOT NULL,
    domain                  TEXT NOT NULL,
    role                     TEXT NOT NULL,
    attack_stat               REAL NOT NULL DEFAULT 0,
    defence_stat               REAL NOT NULL DEFAULT 0,
    health_stat                  REAL NOT NULL DEFAULT 0,
    speed_stat                    REAL NOT NULL DEFAULT 0,
    cost_money                      REAL NOT NULL DEFAULT 0,
    required_research_key              TEXT
  );

  CREATE TABLE IF NOT EXISTS country_units (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id      INTEGER NOT NULL REFERENCES countries(id),
    unit_type_id    INTEGER NOT NULL REFERENCES unit_types(id),
    count           INTEGER NOT NULL DEFAULT 0,
    UNIQUE (country_id, unit_type_id)
  );

  CREATE TABLE IF NOT EXISTS battles (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    attacker_country_id          INTEGER NOT NULL REFERENCES countries(id),
    defender_country_id          INTEGER NOT NULL REFERENCES countries(id),
    occurred_at                     TEXT NOT NULL DEFAULT (datetime('now')),
    combat_ratio                       REAL,
    land_captured                        REAL,
    attacker_casualties_json                TEXT,
    defender_casualties_json                TEXT,
    report_text                                TEXT
  );

  -- Diplomacy: GDD §6 (source doc's Diplomacy section — allies/enemies,
  -- messaging, groups). Groups: leader may lead only ONE of each type
  -- (enforced by the UNIQUE constraint below), no cap on membership count,
  -- per your decisions.
  CREATE TABLE IF NOT EXISTS country_relations (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    related_country_id  INTEGER NOT NULL REFERENCES countries(id),
    relation_type        TEXT NOT NULL CHECK (relation_type IN ('ally', 'enemy')),
    UNIQUE (country_id, related_country_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    from_country_id     INTEGER NOT NULL REFERENCES countries(id),
    to_country_id        INTEGER NOT NULL REFERENCES countries(id),
    body                  TEXT NOT NULL,
    sent_at                 TEXT NOT NULL DEFAULT (datetime('now')),
    read_at                    TEXT
  );

  CREATE TABLE IF NOT EXISTS groups (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    group_type          TEXT NOT NULL CHECK (group_type IN ('trade', 'bank', 'military', 'space')),
    name                  TEXT NOT NULL,
    leader_country_id      INTEGER NOT NULL REFERENCES countries(id),
    created_at                TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (leader_country_id, group_type)
  );

  CREATE TABLE IF NOT EXISTS group_members (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id        INTEGER NOT NULL REFERENCES groups(id),
    country_id      INTEGER NOT NULL REFERENCES countries(id),
    joined_at       TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (group_id, country_id)
  );

  -- Trade: GDD §9, formulas §6. Single-sided sell-order model (post a sell
  -- order, other countries buy directly against it) rather than a full
  -- matched order book — simpler to build, matches the original's
  -- described behavior closely enough. 'land' is a resource type here too,
  -- so the daily global cap (formulas §6.1) applies uniformly.
  CREATE TABLE IF NOT EXISTS market_orders (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    resource             TEXT NOT NULL, -- 'land' | 'metal' | 'gold' | 'oil' | 'wood' | 'uranium' | 'food'
    quantity_remaining     REAL NOT NULL,
    price_per_unit            REAL NOT NULL,
    created_at                   TEXT NOT NULL DEFAULT (datetime('now')),
    fulfilled_at                    TEXT
  );

  CREATE TABLE IF NOT EXISTS country_transactions (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id                  INTEGER NOT NULL REFERENCES countries(id),
    counterparty_country_id      INTEGER REFERENCES countries(id),
    transaction_type                TEXT NOT NULL, -- 'market_sell' | 'market_buy' | 'transfer_out' | 'transfer_in' | 'gold_buy' | 'gold_sell'
    resource_or_currency               TEXT NOT NULL,
    amount                                REAL NOT NULL,
    occurred_at                              TEXT NOT NULL DEFAULT (datetime('now')),
    notes                                        TEXT
  );

  -- Mining: GDD §3.4, formulas §2.5. One mine row per (country, resource);
  -- tier determines capacity_per_tick. Deposit columns already live on
  -- countries (metal_deposit etc).
  CREATE TABLE IF NOT EXISTS mines (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    resource             TEXT NOT NULL CHECK (resource IN ('metal', 'gold', 'oil', 'uranium')),
    tier                  INTEGER NOT NULL DEFAULT 1,
    capacity_per_tick        REAL NOT NULL DEFAULT 5,
    UNIQUE (country_id, resource)
  );

  -- Jobs: GDD §3.5. Replaces the flat AVG_INCOME_PER_CAPITA stand-in with a
  -- real per-category employment model that feeds Average Income.
  CREATE TABLE IF NOT EXISTS job_categories (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    key             TEXT NOT NULL UNIQUE,
    display_name    TEXT NOT NULL,
    base_income     REAL NOT NULL,
    min_age         TEXT NOT NULL DEFAULT 'stone'
  );

  CREATE TABLE IF NOT EXISTS country_jobs (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    job_category_id     INTEGER NOT NULL REFERENCES job_categories(id),
    workers_assigned       INTEGER NOT NULL DEFAULT 0,
    UNIQUE (country_id, job_category_id)
  );

  -- Bank loans: GDD §6 (Bank Groups). Interest accrues each tick against
  -- remaining_balance; a simple fixed-term-free model (pay any time).
  CREATE TABLE IF NOT EXISTS bank_loans (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    lender_group_id     INTEGER NOT NULL REFERENCES groups(id),
    borrower_country_id INTEGER NOT NULL REFERENCES countries(id),
    principal             REAL NOT NULL,
    interest_rate_pct        REAL NOT NULL,
    remaining_balance           REAL NOT NULL,
    issued_at                      TEXT NOT NULL DEFAULT (datetime('now')),
    status                            TEXT NOT NULL DEFAULT 'active' -- active | repaid
  );

  -- Intelligence/Spying: GDD source doc's Intelligence section.
  CREATE TABLE IF NOT EXISTS spy_reports (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    spying_country_id   INTEGER NOT NULL REFERENCES countries(id),
    target_country_id   INTEGER NOT NULL REFERENCES countries(id),
    revealed_data_json   TEXT NOT NULL,
    created_at              TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS intelligence_missions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    spying_country_id   INTEGER NOT NULL REFERENCES countries(id),
    target_country_id   INTEGER NOT NULL REFERENCES countries(id),
    mission_type          TEXT NOT NULL,
    status                  TEXT NOT NULL DEFAULT 'pending',
    executed_at                TEXT,
    created_at                    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Space: GDD §10, formulas §7. Galaxy is 100,000 x 100,000 (formulas §7 /
  -- GDD §10.4). LAND-domain ships only get replaced conceptually here —
  -- ships operate independent of the land/sea/air unit domain system.
  CREATE TABLE IF NOT EXISTS celestial_bodies (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    body_type            TEXT NOT NULL CHECK (body_type IN ('world', 'moon', 'asteroid')),
    galaxy_x                INTEGER NOT NULL,
    galaxy_y                INTEGER NOT NULL,
    discovered_by_country_id INTEGER REFERENCES countries(id),
    is_public                INTEGER NOT NULL DEFAULT 0,
    discovered_at               TEXT,
    UNIQUE (galaxy_x, galaxy_y)
  );

  CREATE TABLE IF NOT EXISTS ships (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    name                 TEXT NOT NULL,
    ship_class            TEXT NOT NULL,
    propulsion              TEXT NOT NULL,
    fuel_current              REAL NOT NULL DEFAULT 0,
    fuel_capacity                REAL NOT NULL,
    cargo_capacity                  REAL NOT NULL,
    orbiting_planet_id                 INTEGER,
    galaxy_x                             INTEGER,
    galaxy_y                             INTEGER,
    status                                 TEXT NOT NULL DEFAULT 'orbiting', -- orbiting | in_transit | abandoned
    created_at                                TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS colonies (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    home_country_id      INTEGER NOT NULL REFERENCES countries(id),
    colony_country_id    INTEGER NOT NULL REFERENCES countries(id),
    celestial_body_id     INTEGER NOT NULL REFERENCES celestial_bodies(id),
    founded_at              TEXT NOT NULL DEFAULT (datetime('now')),
    seed_research_keys        TEXT NOT NULL DEFAULT '[]' -- max 5 enforced at application layer
  );

  -- Cities & Monuments: GDD §3.3. Monuments generate a small tourism
  -- income (applied at tick time) and are primarily a status/leaderboard
  -- display, per the FAQ ("mainly status symbols").
  CREATE TABLE IF NOT EXISTS cities (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    name                 TEXT NOT NULL,
    is_capital             INTEGER NOT NULL DEFAULT 0,
    has_harbour_port         INTEGER NOT NULL DEFAULT 0,
    condition_pct              REAL NOT NULL DEFAULT 100.0,
    created_at                    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS monuments (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id              INTEGER NOT NULL REFERENCES cities(id),
    name                   TEXT NOT NULL,
    height_tier              INTEGER NOT NULL DEFAULT 1,
    tourism_income_per_tick     REAL NOT NULL DEFAULT 0,
    created_at                    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- M.I.N. (Megalomania Interactive News): GDD §4. Player/group-submitted
  -- posts require staff approval before appearing; system-generated posts
  -- (age transitions, nuclear strikes) are auto-approved.
  CREATE TABLE IF NOT EXISTS news_posts (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    author_country_id    INTEGER REFERENCES countries(id), -- NULL = system-generated
    title                 TEXT NOT NULL,
    body                    TEXT NOT NULL,
    status                    TEXT NOT NULL DEFAULT 'pending_review', -- pending_review | approved | rejected
    created_at                  TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at                    TEXT
  );

  -- Community Points: GDD §4.1. Earned for forum/community contribution
  -- (simulated here via a manual award endpoint) and for the ad-reward
  -- track discussed in the monetization decisions; spendable on small
  -- perks. Tracked directly on countries rather than users, since spending
  -- is always in the context of a specific country.
  CREATE TABLE IF NOT EXISTS community_point_awards (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id          INTEGER NOT NULL REFERENCES countries(id),
    amount               INTEGER NOT NULL,
    reason                 TEXT NOT NULL, -- 'forum_post' | 'referral' | 'ad_watch' | 'redemption'
    created_at                TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- World history snapshot: GDD §4 "World History" page — a simple time
  -- series taken once per global tick.
  CREATE TABLE IF NOT EXISTS planet_history_snapshots (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_at          TEXT NOT NULL DEFAULT (datetime('now')),
    total_population      INTEGER NOT NULL,
    total_land              REAL NOT NULL,
    total_countries            INTEGER NOT NULL,
    total_military_power          REAL NOT NULL
  );
`);

try {
  db.exec(`ALTER TABLE countries ADD COLUMN community_points INTEGER NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}

// Extend planet_state with the fields the Gold price formula (§6.2) and the
// land daily-cap tracker (§6.1) need. Migration-style ALTERs since
// planet_state predates Trade.
try {
  db.exec(`ALTER TABLE planet_state ADD COLUMN gold_base_price REAL NOT NULL DEFAULT 10`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE planet_state ADD COLUMN land_sold_today REAL NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE planet_state ADD COLUMN land_cap_date TEXT`);
} catch {
  /* column already exists */
}

// business_tech multiplies average income (research effect target); farming_tech
// already existed for the Agriculture slice. Added here via migration-style
// ALTER since the base countries table was defined before Research existed.
try {
  db.exec(`ALTER TABLE countries ADD COLUMN business_tech REAL NOT NULL DEFAULT 1.0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN research_output_bonus REAL NOT NULL DEFAULT 1.0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN power_score REAL NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN no_target_streak_ticks INTEGER NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN metal_deposit REAL NOT NULL DEFAULT 5000`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN gold_deposit REAL NOT NULL DEFAULT 3000`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN oil_deposit REAL NOT NULL DEFAULT 4000`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN uranium_deposit REAL NOT NULL DEFAULT 1500`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN is_attackable INTEGER NOT NULL DEFAULT 0`);
} catch {
  /* column already exists — starts false: no military = unattackable, GDD §6 */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN owner_user_id INTEGER REFERENCES users(id)`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN contamination_level REAL NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}
try {
  db.exec(`ALTER TABLE countries ADD COLUMN approval_below_threshold_ticks INTEGER NOT NULL DEFAULT 0`);
} catch {
  /* column already exists */
}

const insertResearch = db.prepare(`
  INSERT OR IGNORE INTO research_items
    (key, display_name, category, age_tier, cost_research_points, prerequisite_keys, effect_json)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
for (const item of RESEARCH_SEED) {
  insertResearch.run(
    item.key,
    item.display_name,
    item.category,
    item.age_tier,
    item.cost_research_points,
    JSON.stringify(item.prerequisite_keys),
    JSON.stringify(item.effect_json)
  );
}

const insertUnit = db.prepare(`
  INSERT OR IGNORE INTO unit_types
    (key, display_name, domain, role, attack_stat, defence_stat, health_stat, speed_stat, cost_money, required_research_key)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
for (const unit of UNIT_SEED) {
  insertUnit.run(
    unit.key,
    unit.display_name,
    unit.domain,
    unit.role,
    unit.attack_stat,
    unit.defence_stat,
    unit.health_stat,
    unit.speed_stat,
    unit.cost_money,
    unit.required_research_key
  );
}

const insertJobCategory = db.prepare(`
  INSERT OR IGNORE INTO job_categories (key, display_name, base_income, min_age)
  VALUES (?, ?, ?, ?)
`);
const JOB_CATEGORIES = [
  { key: "farmers", display_name: "Farmers", base_income: 0.8, min_age: "stone" },
  { key: "laborers", display_name: "Laborers", base_income: 1.0, min_age: "stone" },
  { key: "artisans", display_name: "Artisans", base_income: 1.4, min_age: "bronze" },
  { key: "merchants", display_name: "Merchants", base_income: 1.8, min_age: "iron" },
  { key: "clerks", display_name: "Clerks", base_income: 2.2, min_age: "medieval" },
  { key: "industrialists", display_name: "Industrialists", base_income: 3.0, min_age: "industrial" },
  { key: "technicians", display_name: "Technicians", base_income: 3.8, min_age: "modern" },
];
for (const jc of JOB_CATEGORIES) {
  insertJobCategory.run(jc.key, jc.display_name, jc.base_income, jc.min_age);
}

export function nextTickNumber(): number {
  const row = db.prepare("SELECT current_tick_number FROM planet_state WHERE id = 1").get() as
    | { current_tick_number: number }
    | undefined;
  return (row?.current_tick_number ?? 0) + 1;
}

export function advancePlanetTick(tickNumber: number) {
  db.prepare("UPDATE planet_state SET current_tick_number = ? WHERE id = 1").run(tickNumber);
}

