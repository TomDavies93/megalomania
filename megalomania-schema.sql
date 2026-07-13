-- ============================================================================
-- MEGALOMANIA REMAKE — DATABASE SCHEMA v1
-- PostgreSQL. Companion to GDD + Balance/Formulas doc.
-- Every table has a comment linking it back to the doc section it implements.
-- Conventions: bigserial PKs, snake_case, timestamps in UTC, money/resources
-- as numeric(18,4) to avoid float drift over thousands of compounding ticks.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ACCOUNTS & AUTH
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id                  bigserial PRIMARY KEY,
    email               text NOT NULL UNIQUE,
    password_hash       text NOT NULL,
    display_name        text NOT NULL,
    community_points    integer NOT NULL DEFAULT 0,        -- GDD §4.1
    is_admin            boolean NOT NULL DEFAULT false,     -- for M.I.N. moderation queue, GDD §4
    is_subscriber       boolean NOT NULL DEFAULT false,     -- monetization tier, decisions log
    referral_code       text UNIQUE,
    referred_by_user_id bigint REFERENCES users(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    last_login_at       timestamptz
);

-- ---------------------------------------------------------------------------
-- PLANETS (SHARDS) — GDD §2.1
-- ---------------------------------------------------------------------------

CREATE TYPE planet_status AS ENUM ('open', 'closed', 'newbie');
CREATE TYPE age_tier AS ENUM (
    'stone', 'bronze', 'iron', 'medieval', 'renaissance', 'industrial', 'modern', 'space'
);

CREATE TABLE planets (
    id                      bigserial PRIMARY KEY,
    name                    text NOT NULL,
    status                  planet_status NOT NULL DEFAULT 'open',
    current_age             age_tier NOT NULL DEFAULT 'stone',
    -- relative abundance stats shown pre-join, GDD §2.1
    food_abundance          numeric(5,2) NOT NULL DEFAULT 1.0,
    metal_abundance         numeric(5,2) NOT NULL DEFAULT 1.0,
    uranium_abundance       numeric(5,2) NOT NULL DEFAULT 1.0,
    oil_abundance           numeric(5,2) NOT NULL DEFAULT 1.0,
    -- global shared pools referenced by formulas doc §2.2, §6.1, §6.2
    global_fish_stock       numeric(18,4) NOT NULL DEFAULT 1000000,
    global_fish_stock_max   numeric(18,4) NOT NULL DEFAULT 1000000,
    daily_land_trade_cap    numeric(18,4) NOT NULL DEFAULT 0,   -- recomputed from total land, formulas §6.1
    gold_base_price         numeric(18,4) NOT NULL DEFAULT 10,
    planet_age_index        numeric(6,4) NOT NULL DEFAULT 0,     -- formulas §6.2
    planet_avg_income_norm  numeric(6,4) NOT NULL DEFAULT 0,     -- formulas §6.2
    created_at              timestamptz NOT NULL DEFAULT now()
);

-- world-history time series, GDD §4 "World History" page
CREATE TABLE planet_history_snapshots (
    id                  bigserial PRIMARY KEY,
    planet_id           bigint NOT NULL REFERENCES planets(id),
    snapshot_at         timestamptz NOT NULL DEFAULT now(),
    total_population    bigint NOT NULL,
    total_land          numeric(18,4) NOT NULL,
    total_countries      integer NOT NULL,
    total_military_power numeric(18,4) NOT NULL,
    active_wars_count    integer NOT NULL
);

-- ---------------------------------------------------------------------------
-- COUNTRIES — the central entity. GDD §3, formulas §2–3.
-- ---------------------------------------------------------------------------

CREATE TYPE country_origin AS ENUM ('player', 'ai_neutral_pool');   -- your regime-collapse decision

CREATE TABLE countries (
    id                      bigserial PRIMARY KEY,
    planet_id               bigint NOT NULL REFERENCES planets(id),
    owner_user_id            bigint REFERENCES users(id),           -- NULL when ai_neutral_pool
    origin                  country_origin NOT NULL DEFAULT 'player',
    is_attackable            boolean NOT NULL DEFAULT true,          -- false only while military = 0, GDD §6
    country_name             text NOT NULL,
    capital_city_name        text NOT NULL,
    current_age              age_tier NOT NULL DEFAULT 'stone',
    flag_image_url           text,                                   -- 200x300, direct upload per GDD §11.5

    -- core resources, formulas doc §2
    money                    numeric(18,4) NOT NULL DEFAULT 1000,
    land                     numeric(18,4) NOT NULL DEFAULT 100,
    metal_reserve             numeric(18,4) NOT NULL DEFAULT 0,
    gold_reserve              numeric(18,4) NOT NULL DEFAULT 0,
    oil_reserve                numeric(18,4) NOT NULL DEFAULT 0,
    wood_reserve               numeric(18,4) NOT NULL DEFAULT 0,
    uranium_reserve            numeric(18,4) NOT NULL DEFAULT 0,
    food_reserve                numeric(18,4) NOT NULL DEFAULT 500,

    -- deposits (finite mining pools), formulas §2.5
    metal_deposit             numeric(18,4) NOT NULL DEFAULT 10000,
    gold_deposit               numeric(18,4) NOT NULL DEFAULT 10000,
    oil_deposit                 numeric(18,4) NOT NULL DEFAULT 10000,
    uranium_deposit             numeric(18,4) NOT NULL DEFAULT 10000,

    -- agriculture, formulas §2.1, §2.4
    soil                       numeric(5,4) NOT NULL DEFAULT 1.0,     -- random 0.7-1.3 at creation
    farming_tech                numeric(6,4) NOT NULL DEFAULT 1.0,
    farmland_ratio_pct           numeric(5,2) NOT NULL DEFAULT 80.0,   -- player-set slider, 0-100
    wood_cut_rate_setting          numeric(18,4) NOT NULL DEFAULT 0,     -- player-set

    -- population & approval, formulas §3
    population                  bigint NOT NULL DEFAULT 1000,
    approval_rating              numeric(5,2) NOT NULL DEFAULT 60.00,   -- 0-100 scale, confirmed
    approval_below_10_since      timestamptz,                            -- for 48-tick regime collapse timer
    tax_rate_pct                  numeric(5,2) NOT NULL DEFAULT 20.0,
    health_spend_pct               numeric(5,2) NOT NULL DEFAULT 10.0,
    education_spend_pct             numeric(5,2) NOT NULL DEFAULT 10.0,

    -- research accumulation, formulas §4
    research_points_current_age     numeric(18,4) NOT NULL DEFAULT 0,

    -- combat matchmaking, formulas §5.1
    power_score                     numeric(18,4) NOT NULL DEFAULT 0,
    no_target_streak_ticks            integer NOT NULL DEFAULT 0,        -- drives band-widening timer

    -- meta
    is_newbie_protected              boolean NOT NULL DEFAULT true,      -- lifted after N days or first attack made
    created_at                         timestamptz NOT NULL DEFAULT now(),
    last_tick_processed_at              timestamptz
);

CREATE INDEX idx_countries_planet ON countries(planet_id);
CREATE INDEX idx_countries_owner ON countries(owner_user_id);
CREATE INDEX idx_countries_power_score ON countries(planet_id, power_score);  -- for matchmaking queries

-- ---------------------------------------------------------------------------
-- TICK PROCESSING LOG — engineering necessity for the hourly cron, §2.3
-- ---------------------------------------------------------------------------

CREATE TABLE tick_runs (
    id              bigserial PRIMARY KEY,
    planet_id       bigint NOT NULL REFERENCES planets(id),
    started_at      timestamptz NOT NULL DEFAULT now(),
    completed_at    timestamptz,
    countries_processed integer,
    status          text NOT NULL DEFAULT 'running'   -- running | completed | failed
);

-- ---------------------------------------------------------------------------
-- CITIES & MONUMENTS — GDD §3.3
-- ---------------------------------------------------------------------------

CREATE TABLE cities (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    name                text NOT NULL,
    is_capital           boolean NOT NULL DEFAULT false,
    has_harbour_port      boolean NOT NULL DEFAULT false,   -- gates fishing, formulas §2.2
    condition_pct          numeric(5,2) NOT NULL DEFAULT 100.0,
    transport_level          integer NOT NULL DEFAULT 1,
    created_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE monuments (
    id              bigserial PRIMARY KEY,
    city_id         bigint NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
    name            text NOT NULL,
    height_tier     integer NOT NULL DEFAULT 1,           -- cost scales with this, GDD §3.3
    age_built       age_tier NOT NULL,
    tourism_income_per_tick numeric(18,4) NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- MINES & POWER — GDD §3.4
-- ---------------------------------------------------------------------------

CREATE TYPE mine_resource AS ENUM ('metal', 'gold', 'oil', 'uranium');

CREATE TABLE mines (
    id              bigserial PRIMARY KEY,
    country_id      bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    resource        mine_resource NOT NULL,
    tier            integer NOT NULL DEFAULT 1,
    capacity_per_tick numeric(18,4) NOT NULL DEFAULT 10,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- JOBS & EMPLOYMENT — GDD §3.5
-- ---------------------------------------------------------------------------

CREATE TABLE job_categories (
    id              bigserial PRIMARY KEY,
    name            text NOT NULL,
    base_income     numeric(18,4) NOT NULL,
    min_age         age_tier NOT NULL DEFAULT 'stone'
);

CREATE TABLE country_jobs (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    job_category_id     bigint NOT NULL REFERENCES job_categories(id),
    workers_assigned    bigint NOT NULL DEFAULT 0,
    UNIQUE (country_id, job_category_id)
);

-- ---------------------------------------------------------------------------
-- RESEARCH — GDD §7, formulas §4
-- ---------------------------------------------------------------------------

CREATE TYPE research_category AS ENUM ('military', 'farming', 'business', 'space');

CREATE TABLE research_items (
    id                  bigserial PRIMARY KEY,
    key                 text NOT NULL UNIQUE,           -- e.g. 'plough', 'cattle_breeding'
    display_name        text NOT NULL,
    category            research_category NOT NULL,
    age_tier            age_tier NOT NULL,
    cost_research_points numeric(18,4) NOT NULL,
    prerequisite_ids     bigint[] NOT NULL DEFAULT '{}', -- simple array-based tech tree edges
    effect_json          jsonb NOT NULL DEFAULT '{}'      -- e.g. {"farming_tech_bonus": 0.15}
);

CREATE TYPE research_status AS ENUM ('locked', 'in_progress', 'completed', 'acquired_inactive');
-- 'acquired_inactive' = obtained via trade but not yet restarted, formulas §4 restart rule

CREATE TABLE country_research (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    research_item_id    bigint NOT NULL REFERENCES research_items(id),
    status              research_status NOT NULL DEFAULT 'locked',
    progress_points     numeric(18,4) NOT NULL DEFAULT 0,
    completed_at        timestamptz,
    UNIQUE (country_id, research_item_id)
);

-- ---------------------------------------------------------------------------
-- MILITARY — GDD §6, formulas §5
-- ---------------------------------------------------------------------------

CREATE TYPE unit_domain AS ENUM ('land', 'sea', 'air');
CREATE TYPE unit_role AS ENUM ('attack', 'defence', 'special_weapon');

CREATE TABLE unit_types (
    id              bigserial PRIMARY KEY,
    key             text NOT NULL UNIQUE,
    display_name    text NOT NULL,
    domain          unit_domain NOT NULL,
    role            unit_role NOT NULL,
    can_engage_domains unit_domain[] NOT NULL DEFAULT '{}',  -- hard counter rule, formulas §5.2
    attack_stat      numeric(10,2) NOT NULL DEFAULT 0,
    defence_stat      numeric(10,2) NOT NULL DEFAULT 0,
    health_stat        numeric(10,2) NOT NULL DEFAULT 0,
    speed_stat          numeric(10,2) NOT NULL DEFAULT 0,
    required_research_id bigint REFERENCES research_items(id),
    planet_specific_only  boolean NOT NULL DEFAULT false,   -- flavor units, GDD §10.5
    cost_money            numeric(18,4) NOT NULL DEFAULT 0
);

CREATE TABLE country_units (
    id              bigserial PRIMARY KEY,
    country_id      bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    unit_type_id    bigint NOT NULL REFERENCES unit_types(id),
    count           bigint NOT NULL DEFAULT 0,
    UNIQUE (country_id, unit_type_id)
);

CREATE TABLE defensive_buildings (
    id              bigserial PRIMARY KEY,
    country_id      bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    building_type   text NOT NULL,      -- 'castle', 'nuclear_bunker', 'energy_shield'
    tier            integer NOT NULL DEFAULT 1,
    defence_bonus   numeric(10,2) NOT NULL DEFAULT 0
);

CREATE TABLE battles (
    id                  bigserial PRIMARY KEY,
    attacker_country_id bigint NOT NULL REFERENCES countries(id),
    defender_country_id bigint NOT NULL REFERENCES countries(id),
    occurred_at          timestamptz NOT NULL DEFAULT now(),
    combat_ratio          numeric(10,4),
    land_captured           numeric(18,4),
    attacker_casualties_json jsonb,       -- unit_type_id -> count lost
    defender_casualties_json jsonb,
    report_text             text
);

CREATE TABLE country_contamination (
    country_id       bigint PRIMARY KEY REFERENCES countries(id) ON DELETE CASCADE,
    contamination_level numeric(6,4) NOT NULL DEFAULT 0,
    updated_at            timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- DIPLOMACY & GROUPS — GDD §6
-- ---------------------------------------------------------------------------

CREATE TABLE country_relations (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    related_country_id  bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    relation_type        text NOT NULL CHECK (relation_type IN ('ally', 'enemy')),
    UNIQUE (country_id, related_country_id)
);

CREATE TABLE messages (
    id                  bigserial PRIMARY KEY,
    from_country_id     bigint NOT NULL REFERENCES countries(id),
    to_country_id        bigint NOT NULL REFERENCES countries(id),
    body                  text NOT NULL,
    sent_at                timestamptz NOT NULL DEFAULT now(),
    read_at                 timestamptz
);

CREATE TYPE group_type AS ENUM ('trade', 'bank', 'military', 'space');

CREATE TABLE groups (
    id              bigserial PRIMARY KEY,
    planet_id       bigint NOT NULL REFERENCES planets(id),
    group_type      group_type NOT NULL,
    name            text NOT NULL,
    leader_country_id bigint NOT NULL REFERENCES countries(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    -- min_age gate per GDD §11 update notes (Bank->Iron Age, Space->Space Age)
    UNIQUE (leader_country_id, group_type)   -- enforces "only 1 of each type led" per your decision
);

CREATE TABLE group_members (
    id              bigserial PRIMARY KEY,
    group_id        bigint NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    country_id      bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    joined_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (group_id, country_id)
    -- no cap on membership count across groups, per your decision
);

CREATE TABLE bank_loans (
    id                  bigserial PRIMARY KEY,
    lender_group_id     bigint NOT NULL REFERENCES groups(id),
    borrower_country_id bigint NOT NULL REFERENCES countries(id),
    principal             numeric(18,4) NOT NULL,
    interest_rate_pct      numeric(5,2) NOT NULL,
    remaining_balance        numeric(18,4) NOT NULL,
    issued_at                  timestamptz NOT NULL DEFAULT now(),
    status                      text NOT NULL DEFAULT 'active'  -- active | repaid | defaulted
);

CREATE TABLE planet_council (
    -- "planet elects a group to represent it", GDD §6 — lightweight council/policy-vote implementation
    id              bigserial PRIMARY KEY,
    planet_id       bigint NOT NULL REFERENCES planets(id),
    represented_group_id bigint REFERENCES groups(id),
    elected_at        timestamptz,
    term_ends_at        timestamptz
);

-- ---------------------------------------------------------------------------
-- TRADE — GDD §9, formulas §6
-- ---------------------------------------------------------------------------

CREATE TABLE resource_exchange_orders (
    id              bigserial PRIMARY KEY,
    country_id      bigint NOT NULL REFERENCES countries(id),
    resource        text NOT NULL,   -- 'metal' | 'gold' | 'oil' | 'wood' | 'uranium' | 'food'
    order_side      text NOT NULL CHECK (order_side IN ('buy', 'sell')),
    quantity          numeric(18,4) NOT NULL,
    price_per_unit      numeric(18,4) NOT NULL,
    created_at            timestamptz NOT NULL DEFAULT now(),
    fulfilled_at            timestamptz
);

CREATE TABLE land_exchange_orders (
    id              bigserial PRIMARY KEY,
    country_id      bigint NOT NULL REFERENCES countries(id),
    order_side      text NOT NULL CHECK (order_side IN ('buy', 'sell')),
    quantity          numeric(18,4) NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    fulfilled_at          timestamptz
);

CREATE TABLE land_exchange_daily_usage (
    -- tracks the shared global cap, formulas §6.1
    planet_id       bigint NOT NULL REFERENCES planets(id),
    trade_date      date NOT NULL,
    volume_sold     numeric(18,4) NOT NULL DEFAULT 0,
    PRIMARY KEY (planet_id, trade_date)
);

CREATE TABLE tech_exchange_offers (
    id                  bigserial PRIMARY KEY,
    from_country_id      bigint NOT NULL REFERENCES countries(id),
    research_item_id     bigint NOT NULL REFERENCES research_items(id),
    price_money            numeric(18,4),
    created_at              timestamptz NOT NULL DEFAULT now(),
    accepted_by_country_id  bigint REFERENCES countries(id),
    accepted_at              timestamptz
);

CREATE TABLE country_transactions (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id),
    counterparty_country_id bigint REFERENCES countries(id),
    transaction_type      text NOT NULL,   -- 'trade', 'transfer', 'tax', 'loan_repayment', 'gold_purchase' (real-money), etc.
    resource_or_currency    text NOT NULL,
    amount                    numeric(18,4) NOT NULL,
    occurred_at                timestamptz NOT NULL DEFAULT now(),
    notes                        text
);

-- ---------------------------------------------------------------------------
-- INTELLIGENCE / SPYING — GDD §10 (source doc's §X)
-- ---------------------------------------------------------------------------

CREATE TABLE spy_reports (
    id                  bigserial PRIMARY KEY,
    spying_country_id   bigint NOT NULL REFERENCES countries(id),
    target_country_id   bigint NOT NULL REFERENCES countries(id),
    revealed_data_json   jsonb NOT NULL,   -- military/resources/power/WMD snapshot at time of spy
    created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE intelligence_missions (
    id                  bigserial PRIMARY KEY,
    spying_country_id   bigint NOT NULL REFERENCES countries(id),
    target_country_id   bigint NOT NULL REFERENCES countries(id),
    mission_type          text NOT NULL,  -- 'sabotage_power' | 'sabotage_mine' | 'sabotage_wmd_launcher'
                                            -- | 'steal_wmd' | 'steal_resource' | 'steal_tech'
    status                  text NOT NULL DEFAULT 'pending',  -- pending | success | failed
    executed_at               timestamptz,
    created_at                   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- SPACE — GDD §10, formulas §7
-- ---------------------------------------------------------------------------

CREATE TYPE propulsion_type AS ENUM ('jump_hole', 'ion', 'hyperspace', 'solar', 'sub_light', 'special');

CREATE TABLE ships (
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    name                 text NOT NULL,
    ship_class            text NOT NULL,   -- 'colony', 'trade', 'battleship', etc.
    propulsion             propulsion_type NOT NULL,
    fuel_current              numeric(18,4) NOT NULL DEFAULT 0,
    fuel_capacity               numeric(18,4) NOT NULL,
    cargo_capacity                numeric(18,4) NOT NULL,
    -- current position: either orbiting a planet, or in transit through the galaxy grid
    orbiting_planet_id            bigint REFERENCES planets(id),
    galaxy_x                        integer,
    galaxy_y                        integer,
    destination_x                     integer,
    destination_y                     integer,
    eta_tick                            timestamptz,
    status                                 text NOT NULL DEFAULT 'docked',  -- docked | orbiting | in_transit | abandoned
    weapons_json                            jsonb NOT NULL DEFAULT '[]',
    created_at                                timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ship_cargo (
    id              bigserial PRIMARY KEY,
    ship_id         bigint NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    resource_or_unit text NOT NULL,
    quantity          numeric(18,4) NOT NULL DEFAULT 0
);

CREATE TABLE celestial_bodies (
    -- galaxy is 100,000 x 100,000, GDD §10.4
    id                  bigserial PRIMARY KEY,
    body_type            text NOT NULL,  -- 'world' | 'moon' | 'asteroid'
    galaxy_x                integer NOT NULL,
    galaxy_y                integer NOT NULL,
    discovered_by_country_id bigint REFERENCES countries(id),
    is_public                boolean NOT NULL DEFAULT false,
    discovered_at               timestamptz,
    UNIQUE (galaxy_x, galaxy_y)
);

CREATE TABLE colonies (
    id                  bigserial PRIMARY KEY,
    home_country_id      bigint NOT NULL REFERENCES countries(id),
    colony_country_id    bigint NOT NULL REFERENCES countries(id),   -- colonies are themselves `countries` rows
    celestial_body_id     bigint NOT NULL REFERENCES celestial_bodies(id),
    founded_at              timestamptz NOT NULL DEFAULT now(),
    seed_research_ids         bigint[] NOT NULL DEFAULT '{}'          -- max 5 enforced at application layer
    -- max 3 colonies per home_country_id enforced at application layer (needs COUNT check, not a simple constraint)
);

CREATE TABLE space_stations (
    id              bigserial PRIMARY KEY,
    group_id        bigint NOT NULL REFERENCES groups(id),   -- built by a Space Group, GDD §6
    galaxy_x        integer NOT NULL,
    galaxy_y        integer NOT NULL,
    fuel_stock        numeric(18,4) NOT NULL DEFAULT 0,
    supplies_stock       numeric(18,4) NOT NULL DEFAULT 0,
    created_at              timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- NEWS / MODERATION — GDD §4 (M.I.N.), §11
-- ---------------------------------------------------------------------------

CREATE TYPE news_status AS ENUM ('pending_review', 'approved', 'rejected');

CREATE TABLE news_posts (
    id                  bigserial PRIMARY KEY,
    planet_id           bigint REFERENCES planets(id),   -- NULL = galaxy-wide
    author_country_id    bigint REFERENCES countries(id), -- NULL = system-generated
    title                  text NOT NULL,
    body                    text NOT NULL,
    status                    news_status NOT NULL DEFAULT 'pending_review',
    reviewed_by_user_id         bigint REFERENCES users(id),
    created_at                    timestamptz NOT NULL DEFAULT now(),
    reviewed_at                     timestamptz
);

CREATE TABLE country_news_events (
    -- private, per-country news feed for decisions/events (e.g. smugglers caught), GDD §3
    id                  bigserial PRIMARY KEY,
    country_id          bigint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    event_type           text NOT NULL,
    body                    text NOT NULL,
    requires_decision         boolean NOT NULL DEFAULT false,
    decision_options_json       jsonb,
    resolved_at                    timestamptz,
    created_at                       timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- MODERATION / RULES ENFORCEMENT — GDD §11 rules section
-- ---------------------------------------------------------------------------

CREATE TABLE strikes (
    id              bigserial PRIMARY KEY,
    user_id         bigint NOT NULL REFERENCES users(id),
    reason          text NOT NULL,
    issued_by_user_id bigint NOT NULL REFERENCES users(id),
    issued_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- MONETIZATION — decisions log (Gold purchases, subscriptions, ad rewards)
-- ---------------------------------------------------------------------------

CREATE TABLE real_money_purchases (
    id                  bigserial PRIMARY KEY,
    user_id              bigint NOT NULL REFERENCES users(id),
    country_id            bigint REFERENCES countries(id),
    purchase_type           text NOT NULL,   -- 'gold' | 'subscription' | 'cosmetic'
    amount_usd_cents           integer NOT NULL,
    resource_granted_json         jsonb,
    created_at                       timestamptz NOT NULL DEFAULT now(),
    payment_provider_ref               text
);

CREATE TABLE ad_reward_claims (
    id              bigserial PRIMARY KEY,
    user_id         bigint NOT NULL REFERENCES users(id),
    country_id      bigint NOT NULL REFERENCES countries(id),
    reward_type     text NOT NULL,   -- 'gold_small' | 'speed_up_research' | 'speed_up_build'
    claimed_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_subscriptions (
    id                  bigserial PRIMARY KEY,
    user_id              bigint NOT NULL REFERENCES users(id) UNIQUE,
    tier                   text NOT NULL DEFAULT 'free',   -- 'free' | 'subscriber'
    started_at               timestamptz,
    renews_at                  timestamptz,
    cancelled_at                  timestamptz
);
