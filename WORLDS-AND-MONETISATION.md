# Worlds, Seasons, Gold & Music — what shipped

## 1. Worlds (start page + auto-spawn + real effects)

You now **pick a world before naming your country**. The picker leads with what
each world does to your economy, not just its name.

| World | Food | Wood | Metal | Gold | Uranium | Research |
|---|---|---|---|---|---|---|
| **Green** | +15% | +50% | −10% | −10% | −10% | — |
| **Ocean** | +30% | −30% | −10% | +30% | −20% | — |
| **Ice** | −25% | −50% | +50% | — | +50% | +15% |

Ocean also gets +25% oil. Ice is the harsh/high-reward pick: bad farming and
forestry, but the best ore and a studious population.

**Auto-spawn**: the open world closes once it holds 15 countries **or** is 7
days old, whichever comes first, and a fresh one opens immediately. Types rotate
green → ocean → ice so the galaxy always offers variety. Verified: filling a
world to 15 flipped Verdance (green) to `full` and opened Tethys (ocean).

**Worlds are genuinely separate.** Scoped: attack targets, the market,
leaderboards/records/totals, resource transfers, group membership and diplomacy.
Verified with two countries of *identical* power (82.0) on different worlds —
neither can see the other, while a same-world country of the same power is
targetable.

## 2. Dates & seasons

- **World day** — days since that world was created (day 1, 2, 3…), shown on the
  picker and in the header.
- **Galaxy day** — days since this *season* of the game began, from the `galaxy`
  table. To start a new season, reset that row (and wipe as you see fit).

## 3. Buying gold (mechanic built; payments need your keys)

Four packages, priced like a coffee rather than a whale ladder — the top tier is
only ~1.5x the value-per-pound of the smallest:

| Package | Gold | Price |
|---|---|---|
| Pouch | 500 | £0.99 |
| Chest | 2,750 + 250 bonus | £4.99 |
| Vault | 6,000 + 1,000 bonus | £9.99 |
| Royal Treasury | 13,000 + 3,500 bonus | £19.99 |

**Not pay-to-win by design**: gold buys resources and prestige — never military
units, research, land or approval. A paying player skips grind, not competition.

**What still needs you**: a Stripe account + `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Everything up to that boundary is built: packages, an
order ledger, and idempotent fulfilment that can never double-credit. Fulfilment
is deliberately **not** an authenticated route — only a signature-verified
webhook may call it, or players could mint gold themselves. Verified: checkout
records an order but credits **zero** gold, and the webhook returns 503 without
keys.

## 4. Age pacing fixed

Research output was **flat at ~2.2/tick** while the points needed per age climbed
100 → 700. That's why the late game crawled. Output now starts at 12 and grows
15% per age.

| Age | Before | Now |
|---|---|---|
| stone → bronze | ~45 ticks | **8** |
| industrial | ~192 ticks | **22** |
| modern | ~245 ticks | **25** |
| **full run to Space** | ~35 days | **115 ticks (~4.8 days)** |

Early ages are now "a few hours", and the whole arc fits inside a weekly world
cycle.

## 5. Music

The uploaded theme loops quietly (18% volume) with a mute button bottom-right on
every screen. The preference persists in localStorage. Hovering reveals a volume
slider. Autoplay is blocked by browsers until you interact with the page, so it
starts on your first click rather than failing silently.

Note: the MP3 is 4.5MB and ships in the frontend bundle — fine for Netlify, but
it's the largest asset in the app.

## Final sweep — bugs found and fixed

- **Ice worlds re-created the doom loop.** Item 1's food penalty interacted with
  the item 5 fix: an ice world with soil at the low end of the roll (0.7) had a
  food capacity of **787,500 against a 1,000,000 starting population** — a
  permanent deficit from tick one. Since soil rolls 0.7–1.3, **~31% of ice-world
  players would have spawned into an unwinnable country.** Fixed by sizing the
  food constant (18,750 → 31,000) so the worst combination still supports ~1.30M,
  while keeping the spread between worlds (best ocean roll ~4.19M).
- **Three cross-world leaks.** Resource transfers, group joins and diplomacy had
  no world checks — proven by moving 50 wood between worlds and having a world-2
  country join a world-1 group for an 8% defence bonus. All three now blocked;
  same-world behaviour verified still working.
- **Two self-inflicted regressions from regex surgery** on `world.ts`: I dropped
  `topMonuments` from `getRecords` (the World tab calls `.map()` on it — it would
  have crashed) and renamed `biggest` to `mostLand` (the panel reads `biggest`).
  TypeScript couldn't catch either because the frontend types them as `any`.
  Both restored and now covered by a regression test.

Full regression: 34/34. Browser clean at 390px and 1440px, zero console errors.
