# How to redeploy

Same as before — push to GitHub, Railway and Netlify auto-build — **plus one
new required step**. Full list, in order:

## 1. Set environment variables on Railway (REQUIRED — new)

Railway → your backend service → **Variables**:

| Variable | Value | Why |
|---|---|---|
| `ADMIN_SECRET` | any long random string | Locks the manual tick endpoint. Without this, **anyone on the internet could fast-forward your entire game** (see below). |
| `NODE_ENV` | `production` | Turns on the lockdown. Railway usually sets this already — check. |

Leave `TICK_INTERVAL_MS` **unset** unless you want faster seasons. It defaults to
3600000 (1 hour per tick).

> **Do not create `TICK_INTERVAL_MS` and leave it blank.** A blank value used to
> parse as `0`, which would have run 12 ticks *every second*. That's now guarded
> — a blank/typo'd value falls back to 1 hour with a warning in the logs — but
> there's no reason to set it at all.

Your existing variables stay as they are:
`DATABASE_PATH=/data/megalomania.db`, `JWT_SECRET=...`,
`FRONTEND_ORIGIN=https://megalomania.netlify.app`.

Netlify needs no changes (`VITE_API_BASE` is already set).

## 2. Push the code

Upload/commit this zip's contents to `TomDavies93/megalomania` as usual. Railway
rebuilds the backend, Netlify rebuilds the frontend.

## 3. Decide: wipe or keep your existing data

**You don't have to wipe** — existing countries are adopted onto world 1
automatically and keep playing (tested: a pre-worlds country with pop 19,800 and
old 5,000 deposits grows into the new scale over ~150 ticks rather than breaking).

**But I'd wipe.** Reasons:
- Seasons are now a real concept — the galaxy clock starts counting from the
  `galaxy` table's `started_at`. A clean start makes day 1 mean day 1.
- Existing countries keep their old population (~19,800, not 1,000,000) and
  crawl up to the new scale, so they'd start behind a fresh country.
- Your live data is from a soft-launch test, and the balance has changed
  substantially underneath it.

To wipe: delete the Railway volume's `megalomania.db` (or the volume itself and
re-add it at `/data`). It rebuilds itself on boot.

## 4. Check it's actually ticking

After the deploy, watch the Railway logs for:

```
[scheduler] running: 1 tick every 3600s (checking every 60s)
```

If you don't see that line, the world is not moving. In the game, the header
should show a live **"Next turn 59:36"** countdown.

## 5. Still outstanding (needs you, not code)

- **Ads (item 13)** — the 8-hour reward mechanic works; the actual video needs an
  ad network account (AdMob/Unity) and a publisher ID.
- **Gold payments (item 3)** — packages, order ledger and idempotent fulfilment
  are built. Needs `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, plus the
  signature-verification block in the webhook handler (marked `TODO(payments)`).
  Until then the store is hidden from players.


## What the last sweep fixed (all in this build)

- **The database had no PRAGMAs**, so SQLite ran in default rollback-journal mode
  and **fsync'd on every single write** — 3.46ms per UPDATE vs 0.022ms with WAL,
  about **157x**. A single global tick took **1,247ms with only 45 countries**, so
  the scheduler's catch-up burst would have frozen the (single-threaded) server
  for ~15 seconds on every boot after an outage, and every player action was
  sluggish too. Railway's network-backed volume would have made it worse.
  Now `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`.
  **Measured: 1,247ms -> 53ms per tick (23x), catch-up 15s -> 0.64s.**
  WAL also lets reads proceed while a write is in flight, which matters now the
  scheduler ticks in the background while players are using the API.

- **The music player white-screened the whole app in Safari private browsing.**
  `localStorage.setItem` throws `QuotaExceededError` there (and under some
  privacy extensions / enterprise policies). My unguarded write sat inside a
  React effect, so it took the entire dashboard down — verified: blank page,
  `dashboard renders: false`. Every access is now wrapped; if storage is
  unavailable the preference just doesn't persist. Verified: app renders, mute
  and unmute both work, zero errors.

- **`TICK_INTERVAL_MS` was a footgun** (see the warning above). A blank value
  parsed to `0` -> `elapsed / 0` = Infinity -> a full catch-up burst on every
  check. A typo gave `NaN` -> `new Date(NaN).toISOString()` throws RangeError,
  killing the scheduler each check. Now validated with a loud fallback to 1 hour.

- **WMDs had become pointless.** Damage was an absolute head count
  (`attack_stat * 2`) balanced for the old 1,000-person countries — a Fire Bomb
  killed 0.1% of a starting nation and 0.0003% of a space-age one. Now
  proportional: ~20% of population at any scale.

- **Armies had become free late-game.** Mines and monuments scale their costs by
  age; units never did, so at the space age you could afford ~8.9 *billion* of
  the priciest unit. Now scaled: 100 at stone, 24,000 at industrial, early game
  untouched.


## Sweep seven: military secrecy was fake, and spying bought nothing

Item 19 asked for military strength to be secret, "potentially unlocked with
intelligence". It wasn't. Three linked defects:

- **`GET /api/countries/:id` was public and did `SELECT *`.** A complete stranger
  — no account, no token — could read any country's money, every resource, soil,
  contamination and `power_score`. I'd hidden military from the World panel UI,
  but the API handed it out freely; a player only had to open devtools.
- **The leaderboard shipped `power_score` to every client**, and the World tab
  had a "Strongest" record list ranking countries by military — directly against
  the requirement.
- **`GET /api/countries/:id/targets` was also public**, so anyone could read any
  country's target list, power scores included.

The consequence was worse than the leak itself: **the entire Intelligence system
was pointless.** Every field a spy report reveals — money, metal, gold, oil,
uranium, power_score, land — was already free. The research you spend on Spying
bought literally nothing.

Fixed:
- Country detail now returns the full record to the **owner** and a public subset
  to everyone else (name, capital, age, land, population, origin, world) —
  exactly what the leaderboard already shows.
- `power_score` removed from the leaderboard payload; the "Strongest" record list
  is gone from both the API and the World tab.
- The targets endpoint requires ownership.

Verified: owner still gets all 39 fields (dashboard intact); a stranger and a
rival both get 8 public fields with no money, no military, no resources; and
**nothing a spy report reveals is obtainable for free any more** — spying finally
buys real information.


## Sweep eight: auditing every item against the API, not the screen

Sweep seven's lesson was that I'd implemented item 19 at the UI layer only —
"military isn't displayed" instead of "military is secret". So this sweep checked
every one of the original 20 items against what the **API actually enforces**.

**The good news — these are genuinely enforced server-side, not just greyed out
in the UI:**
- Research prerequisites ("Needs: Fire" really is refused: `prerequisites not met`)
- Research age-gating (you cannot start Space tech in the Stone Age)
- Unit research gates (`required research not completed`)
- Attack power bands (attacking outside your range is refused, not just hidden)
- Monument sizes, slider clamping, world membership, community-point balances

**IDOR audit — 14 attempts, all blocked.** Playing as player B with B's token
while naming A's country: founding a group as them, dragging them into my group,
spending their money on monuments and mines, selling their resources, buying with
their wallet, cancelling their orders, transferring their goods to myself,
wrecking their tax policy, dictating their research, claiming their ad reward,
posting to M.I.N. in their name, ordering their army to attack. Every one
returned `you do not own this country`.

**No XSS vector**: nothing uses `dangerouslySetInnerHTML`; React escapes all
interpolated text.

### Found and fixed: names had no limits

M.I.N. posts were length-limited from day one (120/2000). Names never were:
- a **100,000-character display name** was accepted
- a **100,000-character capital city name** was accepted
- a **whitespace-only country name** was accepted, rendering as a blank entry on
  the public leaderboard
- a 200,000-character country name produced an opaque 500 rather than a clean
  validation error

These are shown on every other player's leaderboard, so it's a griefing and
payload-size problem (not XSS — React escapes). All names are now trimmed,
required, and capped at 40 characters, with type-confusion (`{"a":1}` as a name)
rejected too. Verified normal play is untouched: `"  Great Britain  "` is
accepted and stored as `"Great Britain"`.

### Known, correctly deferred

**The ad reward has no proof a video was watched** — `POST .../ad-watch` can be
curled directly for its 8 points. This cannot be fixed from our side: it needs
the ad network's **server-side verification callback** (AdMob calls this SSV),
where their servers sign a request to us confirming the impression. Worth knowing
the impact is a *revenue* leak, not a balance one — a cheater gets the same 8
points an honest viewer gets, they just skip the ad. When you wire up AdMob, use
SSV rather than trusting the client.

Regression: 39/39.


## Sweep nine: what a full SEASON does (not a test run)

- **`tick_log` grew forever and nothing pruned it.** One row per country per tick,
  each holding a full JSON snapshot. A simulated 3-month season (60 countries x
  2,160 ticks) = **129,600 rows / 25MB**.
- **The schema had no indexes at all.** The dashboard reads
  `... FROM tick_log WHERE country_id = ? ORDER BY tick_number DESC LIMIT 20`
  on every load — a full table scan that grows linearly forever, on a
  single-threaded server. Measured on that season: **14.6ms per load without an
  index vs 0.05ms with one — 291x.**
  Fixed: 15 indexes on the hot paths, plus retention that keeps the last 300
  ticks (the UI only ever reads 20). Verified: after 400 ticks the log holds 301
  rows, not 400, and the fetch takes 1.6ms.
- Checked and fine: JS number precision has a **1,258x margin** at the observed
  space-age economy (7.16e12 vs MAX_SAFE_INTEGER 9.01e15).

## Ads: I had this wrong — see ADS-SETUP.md

I told you for several sessions to use **AdMob**. AdMob is a **native mobile app**
product; this is a **browser game**. The correct product is **AdSense H5 Games
Ads** (the Ad Placement API). My "use SSV" advice was wrong for the same reason —
SSV is AdMob/native only.

The integration is now built (`frontend/src/ads.ts`): it ducks the music for the
ad (an H5 policy requirement — game audio may not play over an ad), credits points
**only** on a genuine `viewed`, and fails soft against adblockers/no-fill. You
need an AdSense account, H5 Games Ads allowlisting, and one Netlify variable:

```
VITE_ADSENSE_CLIENT=ca-pub-XXXXXXXXXXXXXXXX
```

Full detail, including the honest read on cheating and earnings, in ADS-SETUP.md.

## Scaling note

Run **one** backend instance. Two things depend on it:
- the scheduler (two instances = double ticks)
- `buyFromOrder` uses check-then-act, which is only safe because single-threaded
  Node runs each purchase atomically. Multiple replicas against the same SQLite
  file would make resource duplication genuinely possible.

If you ever need to scale out, move to Postgres and wrap those paths in
transactions first.
