// communityPoints.ts
// Implements GDD §4.1 + the monetization decisions from the design docs:
// Community Points are earned for forum contribution, referrals, and
// (the modern addition) watching a rewarded ad, capped low relative to
// organic play so it stays a convenience track rather than pay/watch-to
// -win. Spendable on small resource/speed perks.

import { db } from "./db.js";

const AD_WATCH_REWARD = 5;
const AD_WATCH_DAILY_CAP = 25; // max points/day from ads, per the "capped low" decision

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

/** The rewarded-video-ad hook from the monetization decisions — capped per day. */
export function claimAdWatchReward(countryId: number): { ok: boolean; error?: string; awarded?: number } {
  const today = new Date().toISOString().slice(0, 10);
  const earnedToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total FROM community_point_awards
       WHERE country_id = ? AND reason = 'ad_watch' AND date(created_at) = ?`
    )
    .get(countryId, today) as { total: number };

  if (earnedToday.total >= AD_WATCH_DAILY_CAP) {
    return { ok: false, error: "daily ad-reward cap reached — check back tomorrow" };
  }

  const award = Math.min(AD_WATCH_REWARD, AD_WATCH_DAILY_CAP - earnedToday.total);
  awardPoints(countryId, award, "ad_watch");
  return { ok: true, awarded: award };
}

const REDEMPTION_OPTIONS: Record<string, { cost: number; resource: string; amount: number }> = {
  small_gold: { cost: 20, resource: "gold_reserve", amount: 2 },
  small_food: { cost: 10, resource: "food_reserve", amount: 50 },
  small_wood: { cost: 10, resource: "wood_reserve", amount: 50 },
};

export function redeemPoints(countryId: number, optionKey: string): { ok: boolean; error?: string } {
  const option = REDEMPTION_OPTIONS[optionKey];
  if (!option) return { ok: false, error: "unknown redemption option" };

  const country = db.prepare("SELECT community_points FROM countries WHERE id = ?").get(countryId) as
    | { community_points: number }
    | undefined;
  if (!country) return { ok: false, error: "country not found" };
  if (country.community_points < option.cost) return { ok: false, error: "not enough community points" };

  db.prepare(
    `UPDATE countries SET community_points = community_points - ?, ${option.resource} = ${option.resource} + ? WHERE id = ?`
  ).run(option.cost, option.amount, countryId);

  db.prepare(
    "INSERT INTO community_point_awards (country_id, amount, reason) VALUES (?, ?, 'redemption')"
  ).run(countryId, -option.cost);

  return { ok: true };
}

export function getRedemptionOptions() {
  return REDEMPTION_OPTIONS;
}

export function getAwardHistory(countryId: number) {
  return db
    .prepare(
      "SELECT amount, reason, created_at FROM community_point_awards WHERE country_id = ? ORDER BY created_at DESC LIMIT 20"
    )
    .all(countryId);
}
