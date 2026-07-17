// trade.ts
// Implements GDD §9 (Trading) and formulas doc §6. Two distinct trade
// mechanics, per the design docs:
//  1. Gold is bought/sold directly against the world at a computed price
//     (formulas §6.2) — a savings/inflation-hedge instrument, not
//     peer-to-peer, and the same mechanic that later becomes the
//     real-money Gold purchase hook from the monetization decisions.
//  2. Everything else (land + other resources) trades via single-sided
//     sell orders: post a sell order, other countries buy against it
//     directly. Land additionally enforces the shared daily cap
//     (formulas §6.1).

import { db } from "./db.js";
import { sameWorld } from "./worlds.js";

type TradeableResource = "land" | "metal" | "gold" | "oil" | "wood" | "uranium" | "food";

const RESOURCE_COLUMN: Record<TradeableResource, string> = {
  land: "land",
  metal: "metal_reserve",
  gold: "gold_reserve",
  oil: "oil_reserve",
  wood: "wood_reserve",
  uranium: "uranium_reserve",
  food: "food_reserve",
};

const AGE_ORDER = ["stone", "bronze", "iron", "medieval", "renaissance", "industrial", "modern", "space"];

function logTransaction(
  countryId: number,
  counterpartyId: number | null,
  type: string,
  resourceOrCurrency: string,
  amount: number,
  notes?: string
) {
  db.prepare(
    `INSERT INTO country_transactions
      (country_id, counterparty_country_id, transaction_type, resource_or_currency, amount, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(countryId, counterpartyId, type, resourceOrCurrency, amount, notes ?? null);
}

// --- Gold market, formulas §6.2 ---

export function getGoldPrice(): number {
  const state = db
    .prepare("SELECT gold_base_price FROM planet_state WHERE id = 1")
    .get() as { gold_base_price: number };

  const countries = db
    .prepare("SELECT current_age, business_tech FROM countries")
    .all() as unknown as { current_age: string; business_tech: number }[];

  if (countries.length === 0) return state.gold_base_price;

  const avgAgeIndex =
    countries.reduce((sum, c) => sum + AGE_ORDER.indexOf(c.current_age), 0) / countries.length;
  const planetAgeIndexNorm = avgAgeIndex / (AGE_ORDER.length - 1); // 0..1

  const avgBusinessTech = countries.reduce((sum, c) => sum + c.business_tech, 0) / countries.length;
  const planetAvgIncomeNorm = Math.min(1, Math.max(0, (avgBusinessTech - 1) / 2)); // rough 0..1 normalization

  return state.gold_base_price * (1 + planetAgeIndexNorm * 0.02) * (1 + planetAvgIncomeNorm * 0.05);
}

export function buyGold(countryId: number, quantity: number): { ok: boolean; error?: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: "quantity must be positive" };
  const price = getGoldPrice();
  const cost = price * quantity;

  const country = db.prepare("SELECT money FROM countries WHERE id = ?").get(countryId) as
    | { money: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.money < cost) return { ok: false, error: "insufficient funds" };

  db.prepare("UPDATE countries SET money = money - ?, gold_reserve = gold_reserve + ? WHERE id = ?").run(
    cost,
    quantity,
    countryId
  );
  logTransaction(countryId, null, "gold_buy", "gold", quantity, `at ${price.toFixed(4)}/unit`);
  return { ok: true };
}

export function sellGold(countryId: number, quantity: number): { ok: boolean; error?: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: "quantity must be positive" };

  const country = db.prepare("SELECT gold_reserve FROM countries WHERE id = ?").get(countryId) as
    | { gold_reserve: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.gold_reserve < quantity) return { ok: false, error: "insufficient gold reserve" };

  const price = getGoldPrice();
  const proceeds = price * quantity;

  db.prepare("UPDATE countries SET money = money + ?, gold_reserve = gold_reserve - ? WHERE id = ?").run(
    proceeds,
    quantity,
    countryId
  );
  logTransaction(countryId, null, "gold_sell", "gold", quantity, `at ${price.toFixed(4)}/unit`);
  return { ok: true };
}

// --- Land daily cap, formulas §6.1 ---

function ensureLandCapDay() {
  const today = new Date().toISOString().slice(0, 10);
  const state = db.prepare("SELECT land_cap_date FROM planet_state WHERE id = 1").get() as {
    land_cap_date: string | null;
  };
  if (state.land_cap_date !== today) {
    db.prepare("UPDATE planet_state SET land_sold_today = 0, land_cap_date = ? WHERE id = 1").run(
      today
    );
  }
}

function getDailyLandCap(): number {
  const totalLand = db.prepare("SELECT COALESCE(SUM(land), 0) as total FROM countries").get() as {
    total: number;
  };
  return totalLand.total * 0.005; // 0.5% of total planet land per day, formulas §6.1
}

// --- Sell orders (land + other resources) ---

export function postSellOrder(
  countryId: number,
  resource: TradeableResource,
  quantity: number,
  pricePerUnit: number
): { ok: boolean; error?: string; orderId?: number } {
  if (!Number.isFinite(quantity) || !Number.isFinite(pricePerUnit) || quantity <= 0 || pricePerUnit <= 0) return { ok: false, error: "quantity and price must be positive" };

  const column = RESOURCE_COLUMN[resource];
  if (!column) return { ok: false, error: "unknown resource" };

  if (resource === "land") {
    ensureLandCapDay();
    const cap = getDailyLandCap();
    const state = db.prepare("SELECT land_sold_today FROM planet_state WHERE id = 1").get() as {
      land_sold_today: number;
    };
    if (state.land_sold_today + quantity > cap) {
      return {
        ok: false,
        error: `daily land trade cap reached (${cap.toFixed(2)} land/day planet-wide) — try again after the next reset`,
      };
    }
  }

  const country = db.prepare(`SELECT ${column} as amount FROM countries WHERE id = ?`).get(countryId) as
    | { amount: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.amount < quantity) return { ok: false, error: `insufficient ${resource}` };

  // Escrow: deduct from seller immediately so it can't be double-sold.
  db.prepare(`UPDATE countries SET ${column} = ${column} - ? WHERE id = ?`).run(quantity, countryId);

  if (resource === "land") {
    db.prepare("UPDATE planet_state SET land_sold_today = land_sold_today + ? WHERE id = 1").run(
      quantity
    );
  }

  const result = db
    .prepare(
      `INSERT INTO market_orders (country_id, resource, quantity_remaining, price_per_unit)
       VALUES (?, ?, ?, ?)`
    )
    .run(countryId, resource, quantity, pricePerUnit);

  logTransaction(countryId, null, "market_sell", resource, quantity, `listed at ${pricePerUnit}/unit`);
  return { ok: true, orderId: Number(result.lastInsertRowid) };
}

// --- Cancel an unsold order (reclaim escrowed resource) ---
// Without this, a resource escrowed into an order that never sells (e.g.
// priced too high) would be locked away permanently — a real trap for
// players. Cancelling returns the remaining quantity to the seller, and
// for land also credits it back to the daily cap so the player isn't
// penalised twice.
export function cancelOrder(
  countryId: number,
  orderId: number
): { ok: boolean; error?: string } {
  const order = db.prepare("SELECT * FROM market_orders WHERE id = ?").get(orderId) as
    | {
        id: number;
        country_id: number;
        resource: TradeableResource;
        quantity_remaining: number;
      }
    | undefined;
  if (!order) return { ok: false, error: "order not found" };
  if (order.country_id !== countryId) return { ok: false, error: "you do not own this order" };
  if (order.quantity_remaining <= 0) return { ok: false, error: "order already fully fulfilled" };

  const column = RESOURCE_COLUMN[order.resource];
  db.prepare(`UPDATE countries SET ${column} = ${column} + ? WHERE id = ?`).run(
    order.quantity_remaining,
    countryId
  );

  if (order.resource === "land") {
    ensureLandCapDay();
    db.prepare(
      "UPDATE planet_state SET land_sold_today = MAX(0, land_sold_today - ?) WHERE id = 1"
    ).run(order.quantity_remaining);
  }

  db.prepare("UPDATE market_orders SET quantity_remaining = 0, fulfilled_at = datetime('now') WHERE id = ?").run(
    orderId
  );

  logTransaction(countryId, null, "market_cancel", order.resource, order.quantity_remaining, "order cancelled");
  return { ok: true };
}

export function listOpenOrders(resource?: TradeableResource, worldId?: number | null) {
  // Item 1: markets are per-world — you can't trade across the galaxy.
  const clauses = ["mo.quantity_remaining > 0"];
  const params: any[] = [];
  if (resource) {
    clauses.push("mo.resource = ?");
    params.push(resource);
  }
  if (worldId !== undefined) {
    clauses.push("c.world_id IS ?");
    params.push(worldId);
  }
  return db
    .prepare(
      `SELECT mo.id, mo.resource, mo.quantity_remaining, mo.price_per_unit, mo.country_id,
              c.country_name
       FROM market_orders mo JOIN countries c ON c.id = mo.country_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY mo.price_per_unit ASC`
    )
    .all(...params);
}

export function buyFromOrder(
  buyerCountryId: number,
  orderId: number,
  quantity: number
): { ok: boolean; error?: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: "quantity must be positive" };

  const order = db.prepare("SELECT * FROM market_orders WHERE id = ?").get(orderId) as
    | {
        id: number;
        country_id: number;
        resource: TradeableResource;
        quantity_remaining: number;
        price_per_unit: number;
      }
    | undefined;
  if (!order || order.quantity_remaining <= 0) return { ok: false, error: "order not available" };
  if (order.country_id === buyerCountryId) return { ok: false, error: "cannot buy your own order" };

  // Item 1: buyer and seller must share a world.
  const worlds = db
    .prepare("SELECT (SELECT world_id FROM countries WHERE id = ?) as a, (SELECT world_id FROM countries WHERE id = ?) as b")
    .get(buyerCountryId, order.country_id) as { a: number | null; b: number | null };
  if (worlds.a !== worlds.b) return { ok: false, error: "that order is on another world" };
  if (quantity > order.quantity_remaining) return { ok: false, error: "not enough quantity remaining in this order" };

  const cost = quantity * order.price_per_unit;
  const buyer = db.prepare("SELECT money FROM countries WHERE id = ?").get(buyerCountryId) as
    | { money: number }
    | undefined;
  if (!buyer) return { ok: false, error: "buyer not found" };
  if (buyer.money < cost) return { ok: false, error: "insufficient funds" };

  const column = RESOURCE_COLUMN[order.resource];

  db.prepare("UPDATE countries SET money = money - ? WHERE id = ?").run(cost, buyerCountryId);
  db.prepare(`UPDATE countries SET ${column} = ${column} + ? WHERE id = ?`).run(quantity, buyerCountryId);
  db.prepare("UPDATE countries SET money = money + ? WHERE id = ?").run(cost, order.country_id);

  const remaining = order.quantity_remaining - quantity;
  db.prepare(
    `UPDATE market_orders SET quantity_remaining = ?, fulfilled_at = CASE WHEN ? <= 0 THEN datetime('now') ELSE fulfilled_at END WHERE id = ?`
  ).run(remaining, remaining, orderId);

  logTransaction(buyerCountryId, order.country_id, "market_buy", order.resource, quantity, `at ${order.price_per_unit}/unit`);
  logTransaction(order.country_id, buyerCountryId, "market_sell_fulfilled", order.resource, quantity, `at ${order.price_per_unit}/unit`);

  return { ok: true };
}

// --- Direct transfers (no cost — a gift/alliance-support mechanic) ---

export function transferDirect(
  fromCountryId: number,
  toCountryId: number,
  resourceOrMoney: TradeableResource | "money",
  amount: number
): { ok: boolean; error?: string } {
  // Item 1: resources cannot cross worlds — otherwise a player with countries
  // on several worlds could funnel everything to one of them.
  if (!sameWorld(fromCountryId, toCountryId)) {
    return { ok: false, error: "that country is on another world" };
  }
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "amount must be positive" };
  if (fromCountryId === toCountryId) return { ok: false, error: "cannot transfer to yourself" };

  const column = resourceOrMoney === "money" ? "money" : RESOURCE_COLUMN[resourceOrMoney];
  if (!column) return { ok: false, error: "unknown resource" };

  const sender = db.prepare(`SELECT ${column} as amount FROM countries WHERE id = ?`).get(fromCountryId) as
    | { amount: number }
    | undefined;
  if (!sender) return { ok: false, error: "sender not found" };
  if (sender.amount < amount) return { ok: false, error: `insufficient ${resourceOrMoney}` };

  db.prepare(`UPDATE countries SET ${column} = ${column} - ? WHERE id = ?`).run(amount, fromCountryId);
  db.prepare(`UPDATE countries SET ${column} = ${column} + ? WHERE id = ?`).run(amount, toCountryId);

  logTransaction(fromCountryId, toCountryId, "transfer_out", resourceOrMoney, amount);
  logTransaction(toCountryId, fromCountryId, "transfer_in", resourceOrMoney, amount);

  return { ok: true };
}

export function getTransactions(countryId: number) {
  return db
    .prepare(
      `SELECT ct.id, ct.transaction_type, ct.resource_or_currency, ct.amount, ct.occurred_at, ct.notes,
              c.country_name as counterparty_name
       FROM country_transactions ct LEFT JOIN countries c ON c.id = ct.counterparty_country_id
       WHERE ct.country_id = ?
       ORDER BY ct.occurred_at DESC
       LIMIT 30`
    )
    .all(countryId);
}
