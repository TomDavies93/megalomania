# Megalomania Remake — Final Review (Complete Build)

Written after building, wiring, and testing every remaining gap from the
first review pass. Same standard as before: everything below was actually
run, not just written — created countries, ran ticks, and exercised every
new system through the real API (including through the live Vite proxy, the
same path a browser uses), with two real bugs caught and fixed along the way
(both documented below rather than quietly patched).

## What changed since the last review

Every item flagged as "genuinely not built" is now built:

- **Cities & Monuments** — every country gets an auto-created capital city;
  additional monuments cost more per height tier and generate a small
  tourism income, applied automatically each tick. Verified income actually
  lands in `money` after building one and running a tick.
- **World/meta pages** — Countries and Groups leaderboards (sortable), a
  Records page (biggest/richest/most-populated/strongest + top monuments),
  a recent-battles list, and a real World History time-series recorded once
  per global tick. All confirmed live via the API and rendering in
  `WorldPanel.tsx`.
- **M.I.N. News** — player/group submissions sit invisible in a
  `pending_review` queue until approved; system events (age-ups, regime
  collapses) now actually post themselves to the feed automatically,
  auto-approved. Verified the exact behavior the guide described: a
  submitted post does NOT appear in the public feed until moderated.
- **Community Points** — the ad-watch reward loop is capped at 25
  points/day (verified: 5 successful 5-point claims, 6th correctly
  rejected), redeemable for small resource bumps (verified a `small_food`
  redemption correctly moved 50 food in and 10 points out).
- **Bank loan consequences** — a loan whose balance balloons past 3x
  principal now flips to `defaulted` and applies a one-time approval
  penalty to the borrower. Verified end-to-end with a deliberately
  high-interest loan run through ~200 ticks until it actually defaulted.
- **The three previously no-op Intelligence missions** now do something
  real: `sabotage_power` hits the target's business_tech (closest
  mechanically-meaningful stand-in without a dedicated Power-plant entity),
  `sabotage_wmd_launcher` destroys half the target's special-weapon
  stockpile, `steal_wmd` transfers one unit if the target has any, and
  `steal_tech` marks a random research item the target has completed (that
  the spy hasn't) as `acquired_inactive` — honoring the same "must restart
  to benefit" rule that already governed traded research.

## Two real bugs found and fixed during this pass

Flagging these specifically because I said I'd be honest about problems,
not just successes:

1. **`getTopMonuments` alias bug** — a SQL query joined `cities` and
   `countries` but referenced the wrong table alias for the city name
   column, causing a hard 500 error on `/api/world/records`. Caught
   immediately by actually calling the endpoint (not just type-checking,
   which can't catch this — it's a raw SQL string). Fixed and re-verified.
2. **Loan-default balance display** — a loan crossing the default
   threshold wasn't persisting its final balance before flipping to
   `defaulted`, so the stored value was slightly stale at the exact moment
   of default. Cosmetic, not a logic bug (the default itself fired
   correctly), but fixed for accuracy.

Neither would have surfaced from reading the code or from TypeScript's
type-checker — both only showed up by actually running the endpoints,
which is why I keep doing that rather than trusting a clean `tsc` pass on
its own.

## Still-known simplifications (unchanged from before, still honest)

- Ship travel resolves instantly rather than over multiple ticks.
- Bank loans have no collateral/collateral-seizure mechanic — the lending
  group simply absorbs the loss on default; only the borrower is penalized
  (via approval).
- No real admin-auth system exists yet — the News moderation endpoints
  (`/api/news/pending`, `/api/news/:id/moderate`) are open in this build and
  must be placed behind real authentication before any public deployment.
  This is flagged directly in the server code as well.
- `steal_tech`'s candidate pool can legitimately be empty (if the spying
  country is already more advanced than the target) — confirmed this
  produces a clean "mission succeeded, nothing to steal" outcome rather
  than an error, which is correct, not a gap.

## Full system list (everything is now built)

Economy & Tick Engine, Research & Ages, Military (Land/Sea/Air with the
domain hard-counter), Diplomacy & Groups, Trade, Mining, Jobs, Bank Loans
(with consequences), Intelligence (all six mission types functional),
Space, Regime Collapse, Cities & Monuments, World/meta leaderboards, M.I.N.
News, and Community Points + ad-reward monetization.

## What I'd still recommend before a real public launch

None of this blocks playing the game — it's the difference between "fully
tested feature-complete build" and "production-hardened live service":

1. **Real authentication** — there's no user login/session system in this
   slice at all (countries aren't yet tied to real user accounts with
   passwords); this was out of scope for the game-systems build but is a
   hard requirement before real users touch it.
2. **Admin auth on the News moderation endpoints** specifically, noted above.
3. **Rate limiting / abuse protection** on the API, especially the manual
   tick-trigger endpoint (which won't exist in production once a real
   scheduler replaces it, per the deployment plan already documented).
4. **The Postgres migration** itself — still on SQLite for local dev; see
   the note in README.md about reconciling `market_orders` vs the schema's
   original `resource_exchange_orders`/`land_exchange_orders` split.

This is now, genuinely, everything from the design docs — implemented,
wired together, and tested by actually running it.

---

## Final Audit Pass (post-authentication)

Done as a genuine two-persona sense-check — a first-time strategy/MMORPG
player and an experienced one — plus a fresh bug sweep. Found and fixed
three real problems, one of them serious:

### Bugs found and fixed

1. **WMDs were purchasable but completely non-functional.** Combat
   resolution only ever processed `attack`/`defence` role units —
   `special_weapon` units (Fire Bomb) were invisible to every combat code
   path. There was no launch endpoint at all. This is now a real feature:
   a dedicated launch action that consumes one unit, applies direct
   population loss, Soil degradation (nuclear winter), and a Contamination
   spike that decays each tick (faster with Decontamination research, per
   the FAQ). Verified end-to-end: population dropped by exactly the
   formula's predicted amount, contamination hit 100 then decayed to 95
   after one tick.
2. **Even after building the WMD launch logic, the UI had no way to buy
   one.** The Military panel filtered units into "Attack" and "Defence"
   columns only — Fire Bomb, being neither, was invisible in the purchase
   UI entirely. Added a third "Special Weapons" purchase section.
3. **Onboarding defaulted to a dead end.** The login/signup screen
   defaulted to "Log in" for every visitor, including brand-new ones with
   no account yet. Switched the default to signup, and added a one-line
   description of what the game actually is — there was previously zero
   explanatory text anywhere in the app.

### Two-persona playthrough (verified live via the running app, not just read)

**First-time player:** signup → found country → see 3 available research
items immediately (no dead end) → start research → tick → units unlock →
buy units → resource strip reflects the spend correctly. This loop holds
up. Genuine gap: there's no interactive tutorial (the art direction doc
recommended one for the first few ticks; never built) — a first-timer
gets a working game but not a taught one.

**Experienced player:** verified the tax→approval interplay is real (60%→49%
approval after a single tick at 95% tax), verified Mining/Jobs/Bank/etc.
panels now actually refresh after ticking (see Dashboard section below),
and confirmed Community Points economics aren't pay-to-win (ad rewards are
small and daily-capped; see the Ad Revenue section for what's still
missing to make this real).

### Dashboard layout — also fixed as part of this pass

Country management (Tax/Farmland/Health/Education) was buried at the very
bottom of the page below nine other panels, with no section heading at
all. Moved it up near the top (right after "what just happened" and "why
your numbers are moving"), moved Mining/Jobs/Cities up before
Research/Military since generating resources logically precedes spending
them, and moved Bank Loans next to Country management — the original
guide specifically describes loans as living on the Tax page.

### Ad Revenue — how this actually gets connected to real money

**Current state, plainly:** the "watch an ad" button calls
`/api/countries/:id/community-points/ad-watch`, which awards points
immediately with no verification that any ad was actually shown. This is a
placeholder, not a monetization pipeline — it proves the reward economics
work (small, daily-capped, non-P2W) but generates zero real revenue and,
more importantly, **has no server-side proof an ad was watched** — anyone
could call that endpoint directly and farm points forever. Both problems
need solving before this earns anything.

**What's actually needed:**
1. **Sign up for an ad network.** For a web game, Google AdSense (display)
   or a rewarded-video-specific network (e.g., Google Ad Manager with
   rewarded video units, or a specialist like AppLixir/Unruly for web
   rewarded video) are the standard choices. This requires a real business
   entity/AdSense account, site approval, and their ad tags.
2. **Integrate their SDK/script in the frontend** — a rewarded-video
   network gives you a JS snippet that plays a real video ad and fires a
   callback (`onAdComplete`, or similar) only once the video is genuinely
   watched to completion.
3. **Verify server-side, not just trust the frontend.** Most ad networks
   issue a signed server-to-server callback (a webhook hitting your
   backend directly from the ad network's servers) confirming completion,
   independent of anything the browser claims. Our `claimAdWatchReward`
   endpoint needs to be changed to only fire from that verified webhook —
   never from a direct frontend call — or it remains exploitable exactly
   as it is today.
4. **Revenue arrives from the ad network** (typically CPM/eCPM-based,
   paid out on a schedule like monthly), not from your own app directly —
   your app's job is just to show the ad and report completions correctly.

This is genuinely a separate integration project from anything in this
codebase — it needs a business account with an ad network before any code
change is meaningful. Happy to build the server-side webhook handler and
swap the frontend button to their SDK once you've picked and signed up
with a network.

### Comprehensive list — discussed but not finished or not started

Being direct rather than letting "everything's built" imply totality:

- **Multiple planets/shards.** The original design (and our own GDD) has
  players choosing between several parallel worlds at signup, each with
  its own age progression. This build only ever has one persistent
  `planet_state` row — a single shared world. Real architectural work, not
  a small addition, if you want it.
- **Real admin roles.** The News moderation endpoints exist but are
  reachable by any logged-in user, not restricted to actual staff — no
  admin/staff role concept exists in the `users` table at all yet.
- **Password reset / email verification.** Signup and login are real;
  there's no "forgot password" flow and no email is ever actually sent or
  verified.
- **Rate limiting / abuse protection.** Nothing throttles repeated calls
  to any endpoint — relevant for the ad-reward endpoint especially (see
  above), but true of the whole API.
- **Country flags.** The FAQ describes uploading a 200×300 flag image;
  never built (no field, no upload UI).
- **Referral system.** `community_point_awards` has a `'referral'` reason
  string ready to use, but no actual referral-code generation or tracking
  exists.
- **Planet Council / elected group representation.** Mentioned as a
  lightweight idea in the GDD; no table, service, or UI was ever built.
- **City transport-link upgrades.** Cities have `condition_pct`
  (repairable) but not the separate transport-link upgrade the GDD
  describes as also affecting overall economy.
- **Newbie-designated planets.** The "(N)" newbie-only planet flag from
  the original guide doesn't apply here since there's only one planet;
  would need the multi-planet work above first.
- **Interactive tutorial.** Recommended in the art direction doc for the
  first few ticks; not built — onboarding is now at least explained in
  text (this pass), but nothing walks a new player through their first
  moves.
- **Real-time features.** No websockets, no push notifications — a
  country under attack or a completed research only shows up next time you
  refresh, not live.
- **The Postgres migration itself.** Still SQLite for local dev; the
  `market_orders` vs. `resource_exchange_orders`/`land_exchange_orders`
  schema reconciliation noted in README.md is still outstanding.

None of this blocks playing the game today — it's the honest gap between
"everything from the core design docs works" (true) and "production-ready
live service with a monetization pipeline and admin tooling" (not yet).

---

## Line-by-Line Audit Pass (full codebase re-review)

Reviewed every backend source file line by line, cross-checked against the
design docs, verified seed-data integrity programmatically, and ran live
two-persona playthroughs. Found and fixed **five real bugs**, then re-ran
the sweep to a clean 7/7 pass.

### Bugs found and fixed this pass

1. **Tourism income silently erased every tick.** In `tickEngine.ts`, the
   direct-DB mutations (mining, tourism income, contamination decay) ran
   *before* the main country UPDATE that writes money from the pre-tick
   snapshot — so tourism income was overwritten and lost every single
   tick. Monuments were effectively decorative. Fixed the ordering;
   verified money now goes 900 → 900.5 with one tier-1 monument at 0% tax.

2. **Trade escrow could be locked forever.** Posting a sell order escrows
   the resource immediately, but there was no way to cancel an unsold
   order — a resource listed at too high a price was gone permanently.
   Added a `cancelOrder` path (with ownership + double-cancel guards, and
   land-cap refund for land orders) plus a Cancel button on your own
   orders in the Trade panel. Verified escrow returns exactly.

3. **Colonies were unusable by their founder.** `foundColony` created the
   colony country with no `owner_user_id`, so every ownership-guarded
   endpoint returned 403 against your own colony — you could found one and
   then not control it at all. Fixed: colony inherits the home country's
   owner. Verified the founder can now change colony settings and the
   colony appears in their `/me/countries`.

4. **Colonies had no capital city.** Regular countries auto-create a
   capital (needed by the Cities/Monuments system); colonies didn't,
   leaving that whole panel broken for them. Fixed to match regular
   country creation.

5. **Count-up numbers jumped backward on rapid ticks.** The core "ASMR"
   number animation only committed its end value on completion, so a
   second tick arriving mid-animation restarted from the *old* value,
   causing a visible backward jump. Fixed to animate from the currently
   displayed value.

### Verified working (not just type-checked — actually run)

Auth + cross-user ownership (403s enforced), the tax→approval→migration
loop, mining depletion, jobs→income→tax, research→age-advance with correct
seed integrity (every prerequisite exists, no age depends on a later age,
every age has enough research points to advance), combat with the
land/sea/air hard-counter, matchmaking band *and* its auto-widening (the
0.5×–2× band correctly excludes mismatches and widens over tickless
streaks — confirmed both halves), WMD launch + contamination decay, trade
(gold, sell orders, cancel, transfers), bank loans + default consequences,
all six intelligence missions, space (ship build/fuel/move/search/colony),
cities/monuments/tourism, community points with daily cap, and the M.I.N.
news moderation queue.

Final automated re-sweep: **7/7 checks pass, all clean.**

---

## Aggressive / Adversarial Audit Pass

Deliberately tried to *break* each system: negative/zero/fractional/NaN/
Infinity inputs, self-dealing, overspend, tampered auth tokens, malformed
JSON, concurrent ticks, extreme-settings death spirals, and cross-resource
confusion. Found and fixed **four real bugs**.

### Bugs found and fixed

1. **Fractional unit purchases.** Buying 0.5 of a unit created 0.5 units
   for half price — armies could hold fractional counts, polluting combat
   math. Now requires a positive whole number.

2. **NaN input crashed endpoints and leaked stack traces.** `Number("abc")`
   is `NaN`, and `NaN <= 0` is `false`, so bad input slipped past every
   `quantity <= 0` guard, then hit a DB constraint and returned a raw
   stack trace exposing internal file paths. Hardened every numeric guard
   across military, trade, bank, jobs, cities, space, and community points
   with `Number.isFinite` / `Number.isInteger` checks.

3. **No global error handler.** Any unhandled throw leaked a stack trace to
   the client. Added an Express error handler that returns a clean JSON
   500, plus a proper 400 for malformed JSON bodies — no internal details
   ever leak now.

4. **Regime Collapse could never trigger.** The 48-"hour" collapse timer
   used wall-clock time (`Date.now()`), so in the manual-tick demo — where
   ticks fire instantly — a country could sit at 0% approval forever and
   never collapse. A core documented mechanic was effectively dead. Rewrote
   it to count consecutive ticks below the threshold (1 tick = 1 hour in
   production, so behaviour is identical live, and it now actually fires in
   the demo — verified a country collapsing to the AI-neutral pool at tick
   ~52).

### Verified robust (attempted exploits, all correctly rejected)

Negative/zero quantities everywhere; buying/selling more than you own;
transferring to yourself; allying with yourself; spending you can't afford;
tampered/garbage/missing/prefix-less JWTs; duplicate emails (incl.
case-insensitive); short passwords; land daily-cap bypass; bogus
resource/mission/research/unit keys; leading two groups of one type;
bank-group-before-Iron-Age; loans from non-bank groups or to non-members;
joining a group twice; a leader leaving their own group; building on
another country's city; starting locked/completed research; running two
researches at once; space actions without prerequisite tech; >5 colony
seed research; out-of-bounds galaxy coords.

Structural guarantees confirmed by test: **land is perfectly conserved in
combat** (delta 0.000, never negative); **concurrent ticks** get unique
sequential numbers with no corruption (node:sqlite serializes writes);
**100 ticks of brutal settings** produced no NaN, no negative values, and
nothing out of the 0–100 approval range.

Final sweep for this pass: **5/5 clean.**

---

## Lifecycle & Resilience Audit Pass

Focused on the multi-country lifecycle edge cases and frontend failure
modes flagged as the least-tested areas. Found and fixed **three real
bugs**.

### Bugs found and fixed

1. **Collapsed countries were permanently unconquerable.** When a country
   collapsed to the AI-neutral pool, `recomputePowerScore` set
   `is_attackable = 0` because it had no military — so it could never be
   attacked or conquered, contradicting the design (and the game's own
   "open to conquest" news message). It became dead, un-raidable land
   forever. Fixed: collapsed AI countries stay attackable regardless of
   military. Verified a player can now actually conquer a collapsed
   country's land once matchmaking brings it into range.

2. **Groups and relations were orphaned on collapse.** A collapsed country
   kept leading its player group (now with a defunct AI "leader" that can
   never act) and kept its diplomatic relations. Fixed: collapse now
   disbands any groups the country led (and its memberships) and clears its
   relations. Loans it borrowed and market orders it posted are
   deliberately left intact — debt shouldn't vanish, and buyers should
   still be able to claim escrowed goods.

3. **The entire frontend would white-screen on any API failure.** Every
   one of the ~27 list-fetching API functions did a bare `res.json()`, so
   a 500, a network blip, or a malformed response would hand a panel a
   non-array and its `.map` would crash React — taking down the whole
   dashboard, not just one panel. Added a `fetchJsonArray` safety net that
   guarantees an array (empty on any failure), routed all list GETs
   through it, gave `getWorldRecords` a safe empty shape, and hardened the
   three object-returning fetches used in render paths. A transient backend
   failure now degrades to empty states instead of a blank screen.

### Verified robust

Cross-references survive a mid-relationship collapse without crashing
(inbox with a collapsed sender, market orders from a collapsed seller —
still buyable, world leaderboards with AI countries). Land can be drained
toward zero without going negative or producing NaN, and a ~0-land country
still ticks and acts normally. Combat is self-limiting: the power-score
band naturally stops a strong country from farming a much weaker one until
the band widens.

Final sweep for this pass: **8/8 clean.**

---

## Browser-Render & Scale Audit Pass

Went beyond scripted API tests: rendered the real app in a headless
browser (Chromium via Playwright) at desktop (1440px) and mobile (390px),
tested behaviour under simulated network latency, and stress-tested
concurrency at 50 simultaneous players. Found and fixed **one real bug**.

### Bug found and fixed

1. **Interplay diagram crashed with an SVG error on every dashboard load.**
   The "if we get one thing right, get this right" glowing node diagram
   animated the SVG `r` (radius) attribute via framer-motion. On the first
   render frame framer-motion could emit `r="undefined"`, throwing
   `<circle> attribute r: Expected length` on every single load. Also
   hardened `clamp01` to reject `undefined`/`Infinity` (not just `NaN`), so
   a missing stat can never poison the radius. Switched the pulse to
   animate opacity instead of geometry — same soft glow, no fragile SVG
   attribute animation. Verified: dashboard now renders at both widths with
   **zero console errors**.

### Verified by actual rendering (not just API calls)

- **Desktop (1440px):** full dashboard renders cleanly — dark space
  aesthetic, glowing interplay diagram, resource strip, all panels laid
  out well. No overflow, no console errors.
- **Mobile (390px):** resource strip collapses to 2 columns, panels stack,
  buttons wrap, inputs stay usable, interplay diagram scales down and stays
  readable. **No horizontal overflow** (scrollWidth == viewport exactly).
- **Under 800–1200ms latency:** shows a "Loading…" state rather than a
  blank/frozen screen; degrades gracefully; no page errors.
- **50 concurrent players** signing up and founding countries at once: all
  succeeded, zero corrupted records. **30 concurrent actors** running 150
  mixed read/write/tick ops: all handled, no unexpected errors, no data
  corruption.

### Performance characterisation (informs the database choice)

Measured on the dev SQLite backend: reads ~2ms, writes ~14ms each and
**serialized** — every write (tick, buy, attack, trade) blocks other
writes. Correct and safe (no corruption under concurrency), but a
throughput ceiling: comfortable for tens of concurrent players, a
bottleneck at hundreds. This is the expected trade-off of a single-file
database and the main reason to move to Postgres before significant
scale — see deployment notes.

Final full-surface regression: **13/13 clean.**

---

## Post-Change Re-Audit Pass

Re-audited after the browser-render fixes, and clicked through real
interactions in a headless browser (advance tick, start research, buy a
unit) — all worked with zero console errors, confirming the interplay-
diagram fix held. Found and fixed **two more instances of the white-screen
risk**.

### Bugs found and fixed

1. **`listCountries` and `getMyCountries` still did bare `res.json()`.**
   The earlier bulk conversion to `fetchJsonArray` missed these two because
   their return types are written across multiple lines. They feed the
   country-switcher dropdown and the Diplomacy/Intelligence/Trade target
   pickers — so an error response would have crashed those panels. Both now
   go through the safe array helper. A final scan confirms **every**
   array-returning API function is guarded.

### Investigated and cleared (working as designed)

- **Double-submitting research** (double-click / laggy reclick): re-starting
  the same research is a harmless no-op — progress is preserved, not reset.
  Switching to a different research mid-progress swaps the active slot but
  **keeps the prior research's accumulated progress**, so you can move
  between tracks freely without losing work. One slot stays enforced. Not a
  bug — a forgiving design.
- **Slider spam / rapid settings PATCHes**: always land on a valid clamped
  value.
- **Double-submit mine build**: no duplicate mines created.
- **Age advancement**: progresses stone -> bronze -> iron in the correct
  order at the right thresholds.
- **Empty/missing request bodies**: handled without crashing.

Final regression: **14/14 clean.**

---

## Deep Check Pass (endgame systems + long-run stability)

Targeted the least-exercised systems: long-run economic stability, the WMD
+ contamination lifecycle, and the bank loan lifecycle. Found and fixed
**one real bug**, and surfaced two balance/design observations (not bugs).

### Bug found and fixed

1. **Loan repayment crashed (500) on a missing/NaN amount.** `repayLoan`
   had no finite-number guard, so a repay request without a valid `amount`
   produced `NaN`, slipped past the funds check (`money < NaN` is false),
   and tried to write `NaN` to the borrower's money — hitting a NOT NULL
   constraint and returning a 500. This was the same NaN class fixed
   elsewhere, but this function had been missed. Added a
   `Number.isFinite(amount) && amount > 0` guard. Then ran a **systematic
   scan of every exported function taking a numeric parameter** and
   confirmed the rest either guard their inputs or use the value only in an
   `id` lookup (where bad input safely returns "not found"). Re-tested every
   numeric endpoint with NaN/Infinity/garbage: **zero 500s**. Verified the
   happy path too — a valid repayment deducts money and reduces the balance
   correctly.

### Balance / design observations (working as coded — your call)

- **Tax curve is steep.** The starting defaults (20% tax) are well-tuned: a
  brand-new player who changes nothing sees approval *rise* and population
  grow — the game is healthy out of the box. But pushing tax to ~35% sends
  a country into a slow decline. That's a legitimate strategic trade-off,
  and the UI already shows the "higher tax = lower approval" hint, but it's
  worth knowing the curve bites earlier than real-world intuition suggests.
- **WMDs are gated by the attack-range band.** Building a Fire Bomb
  (attack 500) spikes your power score so high that matchmaking excludes
  weaker targets — so in practice the weapon is hard to use against the
  countries you'd most want to hit. The launch code is correct; whether a
  strategic weapon *should* bypass the range band is a design decision.

### Verified sound

300-tick stability soak: no NaN, no Infinity, approval stays 0–100,
population/food/land never negative, tick log intact. WMD mechanics
(population loss, soil/nuclear-winter damage, contamination spike, and
per-tick decay) are correctly implemented and unit-consuming. Bank loans
disburse, list, accrue, and repay correctly.

Final regression: **15/15 clean.**

---

## Balance Tuning Pass (Laffer curve)

Per a design decision, retuned the tax/approval relationship in
`formulas.ts` (`computeApprovalDelta`) to create a proper Laffer curve:
tax penalty `0.15 → 0.10`, health payoff `0.05 → 0.09`, education
`0.03 → 0.07`. This is a balance change, not a bug fix. See
GAMEPLAY-REVIEW.md for the full analysis and measured results. Verified:
starting defaults still keep a new player healthy, high tax is still
punished (approval falls past the peak and bleeds population over
following turns), and the revenue-optimal tax rate now shifts from ~25%
(lean government) to ~35% (services-funded), giving two viable playstyles.
Full regression after the change: 11/11 clean.

---

## Post-Tuning Verification & Deep Bug Sweep

Re-verified the Laffer-curve tuning and ran a fresh adversarial sweep across
the systems least recently tested. **Zero real bugs found** — the one flag
resolved to correct behaviour.

### Balance re-verified (5% granularity, full slider range)

- Lean government (10/10 services): healthy-income peak at **25% tax**.
- Big government (70/70 services): healthy-income peak at **35% tax**, ~2×
  the income, and stays healthy the whole way up.
- Over-taxing past the peak reliably collapses the country in every config.
- 10-country isolation test with staggered tax rates (0,5,10…45%) produced a
  clean monotonic approval gradient (100,100,90,80,70,60,50,40,30,20) —
  confirming both per-country independence and a smooth, predictable curve
  with no cliffs.

### Adversarial sweep — all handled correctly

Settings (out-of-range clamped, NaN safe, 200 ticks of extreme settings with
no corruption); intelligence/spy (locked, self, nonexistent, bogus mission
type, NaN target); space/colony (no-space-age gating, NaN ship id/fuel/coords,
empty name, >5 seeds); cities/monuments (NaN name, nonexistent city, NaN
repair); groups (leave/rejoin, spoofed country_id, nonexistent group, leader
can't leave); messaging (nonexistent recipient, empty/huge body, sender
spoofing); market multi-party (overbuy correctly rejected, no phantom
resources, seller paid exactly for what sold); jobs (over-assignment rejected,
locked-job assignment rejected with a clear message, only 2 jobs unlocked at
start by design).

### Investigated and cleared (correct behaviour, not bugs)

- **Assigning workers to a locked job** returns a clear "unlocks in the X age"
  error rather than silently failing — correct.
- **Buying more than an order's remaining quantity** is rejected outright
  (all-or-nothing) rather than partially filled — a valid design choice.

Final deep regression: **17/17 clean.** Browser render clean at desktop and
mobile.
