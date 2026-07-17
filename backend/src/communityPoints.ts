// communityPoints.ts
// Implements GDD §4.1 + the monetization decisions from the design docs:
// Community Points are earned for forum contribution, referrals, and
// (the modern addition) watching a rewarded ad, capped low relative to
// organic play so it stays a convenience track rather than pay/watch-to
// -win. Spendable on small resource/speed perks.

import { db } from "./db.js";
import { ageMultiplier } from "./formulas.js";

const AD_WATCH_REWARD = 8;
const AD_COOLDOWN_HOURS = 8; // item 13: claimable once every 8 hours (was once/day)

export function awardPoints(countryId: number, amount: number, reason: string): { ok: boolean; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "amount must be positive" };
  db.prepare("UPDATE countries SET community_points = community_points + ? WHERE id = ?").run(
    amount,
    countryId
  );
  db.prepare(
    "INSERT INTO community_point_awards (country_id, amount, reason) VALUES (?, ?, ?)"
  ).run(countryId, amount, reason);
  return { ok: true };
}

/**
 * Rewarded-ad hook. The actual video is served by the ad network on the
 * frontend; this endpoint grants the reward and enforces an 8-hour cooldown
 * (item 13) so it stays a light convenience track, not watch-to-win.
 */
export function claimAdWatchReward(countryId: number): { ok: boolean; error?: string; awarded?: number; next_claim_hours?: number } {
  const lastClaim = db
    .prepare(
      `SELECT created_at FROM community_point_awards
       WHERE country_id = ? AND reason = 'ad_watch'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(countryId) as { created_at: string } | undefined;

  if (lastClaim) {
    const hoursSince = (Date.now() - new Date(lastClaim.created_at + "Z").getTime()) / 3_600_000;
    if (hoursSince < AD_COOLDOWN_HOURS) {
      const wait = Math.ceil(AD_COOLDOWN_HOURS - hoursSince);
      return {
        ok: false,
        error: `You can watch another ad in about ${wait} hour${wait === 1 ? "" : "s"}.`,
        next_claim_hours: wait,
      };
    }
  }

  awardPoints(countryId, AD_WATCH_REWARD, "ad_watch");
  return { ok: true, awarded: AD_WATCH_REWARD };
}

// Base redemption amounts at stone age; these scale up with age (item 14) so
// the reward stays worthwhile as the economy grows, while the cost stays fixed
// so it never becomes a decisive advantage.
const REDEMPTION_OPTIONS: Record<string, { cost: number; resource: string; baseAmount: number; label: string }> = {
  small_gold: { cost: 20, resource: "gold_reserve", baseAmount: 2, label: "Gold" },
  small_food: { cost: 10, resource: "food_reserve", baseAmount: 50, label: "Food" },
  small_wood: { cost: 10, resource: "wood_reserve", baseAmount: 50, label: "Wood" },
};

function redemptionAmount(baseAmount: number, age: string): number {
  return Math.round(baseAmount * ageMultiplier(age));
}

export function redeemPoints(countryId: number, optionKey: string): { ok: boolean; error?: string } {
  const option = REDEMPTION_OPTIONS[optionKey];
  if (!option) return { ok: false, error: "unknown redemption option" };

  const country = db
    .prepare("SELECT community_points, current_age FROM countries WHERE id = ?")
    .get(countryId) as { community_points: number; current_age: string } | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.community_points < option.cost) return { ok: false, error: "not enough community points" };

  const amount = redemptionAmount(option.baseAmount, country.current_age);

  db.prepare(
    `UPDATE countries SET community_points = community_points - ?, ${option.resource} = ${option.resource} + ? WHERE id = ?`
  ).run(option.cost, amount, countryId);

  db.prepare(
    "INSERT INTO community_point_awards (country_id, amount, reason) VALUES (?, ?, 'redemption')"
  ).run(countryId, -option.cost);

  return { ok: true };
}

/** Redemption options with the ACTUAL amount the player will receive at their
 *  current age, so the UI can show "50 food for 10 points" etc. (item 14). */
export function getRedemptionOptions(countryId?: number) {
  let age = "stone";
  if (countryId) {
    const c = db.prepare("SELECT current_age FROM countries WHERE id = ?").get(countryId) as
      | { current_age: string }
      | undefined;
    if (c) age = c.current_age;
  }
  const out: Record<string, { cost: number; resource: string; amount: number; label: string }> = {};
  for (const [key, o] of Object.entries(REDEMPTION_OPTIONS)) {
    out[key] = {
      cost: o.cost,
      resource: o.resource,
      amount: redemptionAmount(o.baseAmount, age),
      label: o.label,
    };
  }
  return out;
}

export function getAwardHistory(countryId: number) {
  return db
    .prepare(
      "SELECT amount, reason, created_at FROM community_point_awards WHERE country_id = ? ORDER BY created_at DESC LIMIT 20"
    )
    .all(countryId);
}
