# Megalomania — 20-Item Rework (COMPLETE)

All 20 playtest items are implemented and tested. Full regression: 31/31 passing.
Browser-verified at desktop (1440px) and mobile (390px) with zero console errors.

## What changed, item by item

1. **Starker age colours + celebration.** Every age now has its own palette —
   stone (earthy brown) → bronze (copper) → iron (cold steel) → medieval (royal
   blue/crimson) → renaissance (gold/purple) → industrial (smoky teal) → modern
   (electric blue) → space (cyan/violet). Advancing fires a celebration in Latest
   Tick Events: "A NEW AGE DAWNS! ..."

2. **Home page + tabs.** "MEGALOMANIA" brand header. Tabbed navigation: a dropdown
   on mobile, a visible tab row on desktop. Resource strip and the Advance Tick
   button stay pinned above the tabs.

3. **Grand, exponential numbers.** Population starts at 1,000,000. Money, wages,
   resources, mine yields and monument costs all scale by age (bronze 3x, iron 9x,
   medieval 27x, renaissance 80x, industrial 240x, modern 720x, space 2160x).

4. **Oil resource gating.** Oil unlocks in the industrial age, uranium in the
   modern age. Your missing oil tab was correct behaviour — it appears when you
   reach industrial. Locked resources are now clearly labelled with their age.

5. **Doom loop fixed.** Population grows toward a food-supported capacity rather
   than outrunning food. Verified: a default country grows 1M -> 1.32M and settles
   at its ceiling, approval climbing to 90. No more "100% farmland and starving".

6. **Food logic fixed.** Hunger only triggers when the food RESERVE is empty, not
   when a single tick dips negative. A low-reserve warning appears first so you
   can react.

7. **Interplay diagram** rebuilt. Moved into the Overview tab so it no longer
   dominates the top. Layout is now a clear two-part story rather than a
   scattered graph: the four levers you control across the top, feeding the live
   Approval -> Population -> Food -> Approval loop below. Every connection is a
   directional arrow, coloured green when it's helping and red when it's
   hurting, thickness = strength, with a short label saying what it's doing
   ("eats", "grows", "high tax", "starving!"). Signs are computed from the same
   rules the tick engine uses, so the picture can't disagree with the sim.
   Legend included.

8. **Mining rework.** Deposits ~100x larger, and their CEILING now steps up with
   every age (metal: 500k at stone -> 1.5M bronze -> ... -> 1.08B at space), so
   advancing an age visibly opens up new reserves — with a tick event to match
   ("Prospectors report vastly larger metal reserves now within reach").
   Deposits regenerate toward that ceiling proportionally to how depleted they
   are, so each mine finds a natural equilibrium: a tier-1 mine settles ~90%
   full, tier-5 ~50%, tier-10 exhausts the vein. Mine harder and you watch the
   number fall; ease off and it recovers. Extraction and costs scale with age.
   Oil unlocks at industrial, uranium at modern (and start full when they do).
   The Economy tab now shows "deposit X of Y" so the figure is meaningful.

9. **Auto-jobs.** The workforce (90% of population) allocates itself every tick,
   driven by your policy sliders: farmland -> farmers, education -> skilled/
   higher-paid jobs. No manual assignment. New professions unlock by age.

10. **Education raises wages.** Education spending lifts wages across every
    profession (up to +80% at max), which flows straight into tax income.

11. **Tax connected.** Tax income = population x average wage x tax rate.
    Verified: 0% tax -> 0 income; 30% tax -> ~131k/tick on a 1M population.

12. **Monument sizes.** Choose Small / Grand / Great Wonder. Bigger costs more but
    gives a larger one-off approval boost and more tourism per tick. The "/tick"
    figure now reads "earns X gold/tick in tourism".
    (Small 100/+1 approval, Grand 400/+3, Wonder 1200/+6 — all age-scaled.)

13. **Ads fixed.** Watch-ad grants 8 community points on an 8-hour cooldown
    (was a daily cap). Clear message tells you when you can watch again.
    NOTE: the reward mechanic is wired; the actual video needs an ad-network
    SDK (AdMob/Unity) hooked into the button — see "Remaining integration" below.

14. **Community points quantified.** Redemption buttons now read e.g. "50 Food
    (10 pts)" instead of "small food", and amounts scale with age.

15. **Research tree.** A proper visible tree: every age shown as a collapsible
    section, split into Farming / Military / Business branches. Each node states
    what it DOES (+10% food production, +12% combat strength, +10% wages & tax
    income) and what it needs first ("Needs: Fire"). All 14 military techs now
    have real effects and boost combat strength.

16. **Military totals.** Total Attack, Total Defence and Total Units summarised
    at the top of the Military tab.

17. **Diplomacy fleshed out.** Shows your active group benefits and explains what
    each group type does before you found one.

18. **Groups now do something.** Military groups: +defence for all members.
    Space coalitions: +research output. Bank groups: borrowing. Trade groups:
    market fee discount. Bonuses scale with group size and are capped.

19. **World stats fixed.** World population is now a LIVE sum from the countries
    table (the 2,152 figure was a stale snapshot). The leaderboard shows the
    actual comparison numbers per sort ("100 land · Stone"). Military power is
    hidden — kept secret as requested.

20. **M.I.N. posting.** The dead "staff approval" queue is gone. Posts publish
    instantly if they pass a content filter blocking URLs, email addresses,
    profanity and spam, with clear rejection messages.

## Two bugs found and fixed while finishing item 7

Rebuilding the diagram surfaced two real defects that my own economy rework had
introduced. Both are fixed and covered by tests:

- **The diagram was lying about food.** It normalised food as
  `food_reserve / (population * 2)` and population as `population / 5000` —
  fine at the old 1,000-person scale, but once population started at 1,000,000
  the Food node read as critically empty even when the country was fully fed,
  and Population was permanently pinned at maximum. Both now use scale-
  independent measures (ticks-of-reserve, and a log scale for population).

- **Setting farmland to 0% deleted your entire country in ONE tick.** The
  anti-doom-loop food ceiling did `if (population > hardCap) population = hardCap`
  — and at 0% farmland the capacity is 0, so a 1,000,000-person nation snapped
  straight to zero with no warning. Population now EASES toward the ceiling at
  most 3%/tick, so a bad slider setting is a survivable famine you can recover
  from (verified: 0% farmland loses 2.6% in a tick, and restoring farmland
  brings the country back).

## Developer + player audit (second pass)

A fresh adversarial pass over the finished build. Four more real defects found
and fixed — three of them created by this very rework:

- **The M.I.N. filter censored "Moby Dick" and "Dickens".** The profanity regex
  had a leading word boundary but no trailing one, so `dick` matched
  `Dick|ens`, `Dick|inson`, and anyone named Dick. Now matched as whole words
  with common suffixes; bare "dick" dropped from the list entirely (too mild to
  justify the false positives), "dickhead" listed explicitly instead. Verified:
  0 false positives across "Moby Dick", "Dickens", "Scunthorpe", "flame
  retardant", "bass fishing" — and 0 false negatives on slurs, URLs, emails,
  spam and profanity.

- **Three of six resource cards overflowed their box on mobile.** Making the
  numbers exponential (item 3) without adapting the display meant "12,316,377"
  needed 152px in an 80px card at 390px wide — and it only gets worse into the
  billions. Values are now abbreviated (16.8M, 185k, 1.7B) with the exact figure
  on hover, plus responsive sizing and a truncate guard. Verified: all six cards
  fit at 390px and 1440px.

- **Mine deposits never depleted — the number on screen was dead.** The
  replenish rate came out to exactly 2x tier-1 extraction at every age, so
  "deposit: 500,000" was frozen forever. (A first fix landed on exactly 1x by
  coincidence — equally frozen.) The flat-rate model was the wrong shape; regen
  is now proportional to the shortfall, giving each mine an equilibrium that
  responds to how hard you mine it. Verified live: 500,000 -> 472,541 at tier 1,
  falling to 332,337 after upgrading to tier 5.

- **Item 8's stepped jumps were never implemented.** Your item 8 asked for
  deposits to "jump as stepped amounts" as technologies unlock. I'd only scaled
  extraction, not the deposits. Ceilings now step up per age and the jump is
  granted immediately on age-up, with a tick event announcing it.

Also checked and found sound: slider clamping (-50 and 500 both clamp to
range), NaN/junk into settings (no crash), redemption value at every age
(space: 10 pts -> 108,000 food, about 11 ticks of food for a 1M-pop country —
useful, not decisive), monument payback (400 ticks at every age, so the scaling
is consistent), and the ad cooldown's date handling.

### Balance observations for you to judge (not bugs)

- **High tax with no services is a silent death spiral.** 40% tax and 0%
  health/education drives approval to 0 in ~30 ticks, then population bleeds
  ~2%/tick until the regime collapses. That's the intended Laffer-curve design
  and it's recoverable — 30% tax WITH health/education funded holds approval at
  ~61% and keeps population growing — but the player gets no explicit warning
  on the way down. Worth considering a nudge before approval craters.
- **Upgrading a mine past ~tier 10 gives nothing** at steady state, since regen
  caps sustained yield. That's a deliberate ceiling, but it isn't signposted.

## Master-developer sweep (third pass)

Targeted the surfaces the earlier passes hadn't: live-data migration, input
validation, concurrency, and economic exploits.

### Game-breaking exploit found and fixed (a regression I introduced)

**Monument spam let you buy approval and ignore the tax curve entirely.** When I
reworked monuments for sizes (item 12), I deleted the original
`MONUMENT_COST_MULTIPLIER = 1.6` as "unused" — it was the anti-spam mechanic.
With a flat 100-gold cost and no cap, +1 approval was purchasable indefinitely.
Proven: at 100% tax with zero health/education (which should pin approval at 0),
spamming monuments drove approval 0 -> 30 and climbing, while money grew to
19.4M. That defeats the entire Laffer-curve design.
Fixed: cost now escalates exponentially per monument in the same city
(100 -> 160 -> 256 -> 410 -> 655 -> 1,049 -> ... -> 17,592). Re-tested: approval
now stays crushed at 0 under 100% tax despite spam attempts, and legitimate
monument use is unaffected.

### Input validation hole fixed

`/api/countries/:id/mines/:resource/build` passed `req.params.resource as any`
with no runtime check. An unknown resource slipped past the unlock test (because
`ageIndex(undefined)` fell back to 0, making `resourceUnlocked` return true),
produced a `NaN` cost — which silently skipped the funds check, since every
comparison against NaN is false — and only stopped at a NOT NULL constraint,
surfacing as an opaque 500.
Contained in practice by two DB constraints that were already there (the
`CHECK (resource IN (...))` on `mines.resource`, and `money REAL NOT NULL`), so
there was no corruption, injection or DoS — but the validation was relying on
luck. Now guarded explicitly: unknown resources return a clean
`unknown resource: x`, and `resourceUnlocked` rejects unknown resources instead
of defaulting them to "unlocked".

### UI bug found and fixed

Monument prices are now per-city, but the fetch was keyed only on
`[country.id, refreshKey]` — so changing the selected city showed the *previous*
city's price. Given its own effect keyed on the city selection.

### Checked and found sound

- **Deploying onto your LIVE database.** New CREATE TABLE defaults only apply to
  new rows, so your existing country keeps its old values. Simulated your live
  country (pop 19,800, deposits 5,000) against the new code: it does NOT break or
  NaN — it organically grows to ~1.96M over ~150 ticks and the deposits
  regenerate toward the new ceiling. **But you will not start at 1,000,000.** If
  you'd rather everyone start level, wipe the DB before/after deploying — your
  call.
- **Concurrency**: two ticks fired simultaneously produced unique tick numbers
  (26, 27), no duplication.
- **Negative quantities**: negative unit purchases and negative market sells are
  both rejected; no money created.
- **Community points**: can't redeem without sufficient points; balance can't go
  negative.
- **Group stacking**: founding three military groups still yields one 4% bonus
  (Math.max, not additive) — no stacking exploit.
- **Self-attack**: rejected by range checks.
- **SQL interpolation** in mining/redemption: column names come from typed unions
  and fixed lookups, and the DB CHECK constraint backstops the mines table.

Regression after all fixes: 31/31. Browser clean at 390px and 1440px, zero
console errors.

## Sweep four: trade, loans, spying, alt accounts

### CRITICAL: infinite money via self-issued loans

`issueLoan` created money out of nothing with **no cap, no lender treasury, and
an interest rate supplied by the borrower in the request body**. Proven: found
your own bank group (you're its only member), POST one request, and money went
5,000 -> 1,000,000,005,000. Thirty ticks later the trillion was still there.
The module *intended* teeth — balance ballooning past 3x principal triggers a
default and an approval penalty — but passing `interest_rate_pct: 0` meant the
balance never grew, so that enforcement was dead code.
This predates the rework, but item 18 made bank groups reachable, so it was live.

Five holes, all closed:
- Interest is now set by the house (8%), never read from the request body.
- Principal is capped at a real credit limit (~10 ticks of the country's own tax
  revenue, age-scaled floor). Borrowing a trillion now returns
  "loan too large — your credit limit is 9,720,000".
- One active loan at a time.
- A defaulted borrower is barred from borrowing again.
- A bank group needs **two distinct players** before it can lend — you can't be
  your own counterparty.
Verified: the trillion is refused, a legitimate 50,000 loan works at the house
8%, stacking is refused, and the balance now actually accrues (50,000 -> 50,278
over 50 ticks) so the default mechanism finally functions.

### Alt accounts farmed the group bonus (a regression from item 18)

Multiple countries per user is a deliberate feature of yours, but I scaled group
bonuses by raw member count — so one player spun up six of their own countries,
joined them to their own military group, and took the defence bonus from 4% to
the 20% maximum with no real allies. The same trick defeated the new two-member
bank rule.
Fixed by scaling on **distinct owners** rather than member rows. Verified: six
alt countries owned by one user still yield 4%, while four genuine players
joining yield 20% — real alliances are still rewarded, alts are worthless. The
bank rule likewise now requires two different players (an alt is refused; a real
second player works).

### UI corrected

The Bank panel let the player type their own interest rate — now ignored by the
server, so the field was actively misleading. Removed, and replaced with the real
terms: credit limit, the house rate, one-loan-at-a-time, and the default warning.

### Checked and found sound

- **Trade conservation**: wood and money are exactly conserved across a completed
  trade (delta 0.00 on both).
- **Double-spend race**: two buyers racing the same 50-unit order delivered
  exactly 50 — one won, the other got "order not available". `trade.ts` contains
  no `await`, so on single-threaded Node each purchase runs atomically. Worth
  knowing: this safety depends on running **one** backend instance. If you ever
  scale Railway to multiple replicas against the same SQLite file, the
  check-then-act pattern in `buyFromOrder` becomes a genuine race — it reads
  `quantity_remaining` and later writes back a value computed from that stale
  snapshot rather than doing an atomic decrement.
- Escrow deducts the seller's goods on listing; selling what you don't own,
  buying your own order, overbuying, and cancelling someone else's order are all
  refused. Cancelling correctly refunds escrow.
- Spying endpoints reject unauthorised callers.
- Negative quantities, point underflow, and self-attack all refused.

Regression after all fixes: 31/31.

## Remaining integration (needs your input, not code)

- **Item 13's actual ad video.** The 8-hour reward mechanic is built and tested,
  but serving a real video needs an ad network account (AdMob, Unity Ads, etc.).
  Once you have a publisher ID, the "Watch Ad" button hooks into their SDK and
  calls the existing endpoint on completion.

## Deploying

Upload this to GitHub as before; Railway (backend) and Netlify (frontend) will
auto-redeploy. No config or environment variable changes are needed. The new
`military_tech` column is added automatically by a migration on startup.
