// purchases.ts
// Item 3: buying Gold with real money.
//
// DESIGN INTENT — deliberately NOT pay-to-win:
// Gold is a *convenience and vanity* currency, not power. What real money buys
// you here is the same thing watching ads buys you, just faster and in bulk:
// a modest head start and cosmetic prestige. It cannot buy military units,
// research, land, or approval directly. A paying player and a free player who
// plays well should end a season within reach of each other — the paying player
// simply skips some grind.
//
// PAYMENT PROVIDER: not wired. Charging a real card needs a Stripe (or similar)
// account, a publishable/secret key pair, and a webhook endpoint that verifies
// the signature server-side. Everything up to that boundary is built here:
// packages, an order record, idempotent fulfilment, and a receipt trail. See
// `beginCheckout` / `fulfilOrder` and the note in README/REWORK-STATUS.

import { db } from "./db.js";

export interface GoldPackage {
  key: string;
  label: string;
  gold: number;
  bonus_gold: number;
  price_gbp: number;
  blurb: string;
}

/**
 * Pricing rationale: gold's in-game utility is capped (see the redemption
 * options and the fact that gold buys no military power), so these are priced
 * like a coffee, not like a slot machine. Bigger tiers give a better rate,
 * which is standard and fair, but the top tier is only ~1.5x the value of the
 * smallest per pound — not a 10x whale ladder.
 */
export const GOLD_PACKAGES: GoldPackage[] = [
  { key: "pouch", label: "Pouch of Gold", gold: 500, bonus_gold: 0, price_gbp: 0.99, blurb: "A little help." },
  { key: "chest", label: "Chest of Gold", gold: 2750, bonus_gold: 250, price_gbp: 4.99, blurb: "Best for a casual season." },
  { key: "vault", label: "Vault of Gold", gold: 6000, bonus_gold: 1000, price_gbp: 9.99, blurb: "Most popular." },
  { key: "treasury", label: "Royal Treasury", gold: 13000, bonus_gold: 3500, price_gbp: 19.99, blurb: "For the committed ruler." },
];

export function listPackages(): GoldPackage[] {
  return GOLD_PACKAGES;
}

export function getPackage(key: string): GoldPackage | undefined {
  return GOLD_PACKAGES.find((p) => p.key === key);
}

export interface CheckoutResult {
  ok: boolean;
  error?: string;
  order_id?: number;
  /** Where the client would be sent to pay. Null until a provider is wired. */
  checkout_url?: string | null;
  payment_provider_configured?: boolean;
}

function providerConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/**
 * Create a pending order. With a provider configured this is where we'd create
 * a Stripe Checkout Session and hand back its URL. Without one we still record
 * the order so the flow, receipts and fulfilment are real and testable.
 */
export function beginCheckout(
  userId: number,
  countryId: number,
  packageKey: string
): CheckoutResult {
  const pkg = getPackage(packageKey);
  if (!pkg) return { ok: false, error: "unknown package" };

  const owns = db
    .prepare("SELECT 1 FROM countries WHERE id = ? AND owner_user_id = ?")
    .get(countryId, userId);
  if (!owns) return { ok: false, error: "you do not own that country" };

  const r = db
    .prepare(
      `INSERT INTO gold_orders (user_id, country_id, package_key, gold_total, price_gbp, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`
    )
    .run(userId, countryId, pkg.key, pkg.gold + pkg.bonus_gold, pkg.price_gbp);

  return {
    ok: true,
    order_id: Number(r.lastInsertRowid),
    checkout_url: null, // set to the Stripe Checkout Session URL once keys exist
    payment_provider_configured: providerConfigured(),
  };
}

/**
 * Credit the gold for a PAID order. Idempotent: replaying the same order (a
 * duplicate webhook, a retry, a refresh) can never double-credit.
 *
 * This must only ever be called from a verified provider webhook. It is
 * deliberately NOT exposed as a plain authenticated route — otherwise any
 * player could mint gold by calling it themselves.
 */
export function fulfilOrder(orderId: number): { ok: boolean; error?: string; gold?: number } {
  const order = db.prepare("SELECT * FROM gold_orders WHERE id = ?").get(orderId) as
    | { id: number; country_id: number; gold_total: number; status: string }
    | undefined;
  if (!order) return { ok: false, error: "order not found" };
  if (order.status === "fulfilled") return { ok: true, gold: 0 }; // already credited

  db.prepare("UPDATE countries SET gold_reserve = gold_reserve + ? WHERE id = ?").run(
    order.gold_total,
    order.country_id
  );
  db.prepare("UPDATE gold_orders SET status = 'fulfilled', fulfilled_at = datetime('now') WHERE id = ?").run(
    orderId
  );
  return { ok: true, gold: order.gold_total };
}

export function getOrders(userId: number) {
  return db
    .prepare(
      `SELECT id, package_key, gold_total, price_gbp, status, created_at, fulfilled_at
       FROM gold_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 25`
    )
    .all(userId);
}
