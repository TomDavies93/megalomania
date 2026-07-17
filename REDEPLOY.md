# Redeploy + Ads — the practical walkthrough

Two separate jobs. **Part 1 gets the game live and working (~10 minutes). Part 2
turns ads on, and finishes in weeks** because it depends on Google approving you.
Don't try to do both at once.

(The blow-by-blow of what every bug sweep found is in
`REDEPLOY-technical-detail.md` if you ever want it.)

---

# PART 1 — Redeploy (do this now)

## Step 1: Set two variables on Railway

Railway → your **backend** service → **Variables** → add:

| Variable | Value |
|---|---|
| `ADMIN_SECRET` | any long random string, e.g. `k7Fp2xQ9wLmB4nZaR8tYvC3jH6sD` |
| `NODE_ENV` | `production` |

**Why this matters:** without `ADMIN_SECRET`, the manual tick endpoint stays wide
open and *any stranger on the internet* can fast-forward your entire game — I got
Stone Age to Space Age in 3.8 seconds. With `NODE_ENV=production` and
`ADMIN_SECRET` set, only you can trigger a manual tick.

Railway usually sets `NODE_ENV=production` already — check rather than assume.

**Do NOT add `TICK_INTERVAL_MS`.** It defaults to 1 hour. Creating it and leaving
it blank used to mean "tick 12 times a second". That's guarded now, but there's
no reason to touch it.

Existing variables stay exactly as they are: `DATABASE_PATH=/data/megalomania.db`,
`JWT_SECRET`, `FRONTEND_ORIGIN`.

## Step 2: Push the code

Upload this zip's contents to `TomDavies93/megalomania` as you have been. Railway
rebuilds the backend, Netlify rebuilds the frontend. No Netlify changes needed —
`VITE_API_BASE` is already set.

## Step 3: Wipe the database (recommended)

You don't *have* to — old countries get adopted onto world 1 and survive. But
your existing country would start at ~19,800 population and slowly climb while
new players start at 1,000,000, and the galaxy clock is meant to start at day 1
of a season.

To wipe: Railway → the **volume** → delete `megalomania.db` (or delete the volume
and re-add it mounted at `/data`). It rebuilds on boot.

## Step 4: Confirm the world is actually turning

This is the important check. In the Railway **logs**, look for:

```
[scheduler] running: 1 tick every 3600s (checking every 60s)
```

**If that line isn't there, your game is frozen.** Until this build there was no
scheduler at all — your world only moved when a human clicked the button.

Then open the game. The header should show a live countdown — **"NEXT TURN
59:36"** — ticking down. That's how you know it's alive.

---

# PART 2 — Ads

## The honest expectation, first

At soft-launch scale **ads are pocket money**. With an 8-hour cooldown a
dedicated player watches 3/day, so 100 active players ≈ 300 impressions/day.
Whatever the rate, that's coffee money. Ads pay at thousands of daily players,
not dozens.

**One £4.99 gold purchase is worth more than a thousand ad impressions.** If you
only have time for one revenue job, do **Stripe**, not ads.

Also, plainly: **I spent several sessions telling you to use AdMob. That was
wrong.** AdMob is for native mobile apps; this is a browser game. The right
product is **AdSense H5 Games Ads**. The code is already written for it — you
just need the account.

## Step 1: Get an AdSense account

<https://adsense.google.com> → sign up. You'll need:

- **The site URL.** `megalomania.netlify.app` works, but **a custom domain looks
  much better in review** — a `.netlify.app` subdomain is a common rejection
  reason. If you own a domain, point it at Netlify first.
- Your address (they verify it with a PIN)
- Tax info and bank details for payout

You'll get a **publisher ID** like `ca-pub-1234567890123456`. Keep it.

## Step 2: Get through AdSense review

Google reviews the site before approving. This is the slow part — days to weeks —
and **new sites with little traffic get rejected**. A rejection is usually "thin
content" or "low traffic", not something broken. Get real players first, then
reapply.

## Step 3: Apply for H5 Games Ads — a SEPARATE approval

This is the step people miss. **Rewarded video is not part of standard AdSense.**
It's a separate allowlist:

<https://adsense.google.com/start/h5-games-ads/>

Google reviews your account again for it. Read the **"Policy for ad units that
offer rewards"** before building any more of the reward economy on it.

## Step 4: Set ONE variable on Netlify

Netlify → your site → **Site configuration → Environment variables** → add:

```
VITE_ADSENSE_CLIENT = ca-pub-1234567890123456
```

Then **trigger a redeploy** (Netlify → Deploys → Trigger deploy). Environment
variables only take effect on a **new build** — this catches people out.

That's the entire integration on your side. One variable.

## Step 5: Check ads.txt appeared

Visit `https://your-site/ads.txt`. You should see exactly one line:

```
google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0
```

**AdSense won't pay out properly without this file.** It's the industry anti-fraud
declaration ("these sellers may sell my ad space"), and a missing one shows up in
AdSense as an *earnings at risk* warning.

You don't write it. The build generates it from the same `VITE_ADSENSE_CLIENT`
you just set:

- variable not set → **no file** (correct — a placeholder is worse than nothing)
- variable typo'd → **the build fails on purpose**, rather than deploying a
  broken declaration
- variable correct → file written automatically

## Step 6: Test it

Economy tab → **Watch Ad**:

| What you do | What should happen |
|---|---|
| Click Watch Ad | Music goes **silent**, ad plays |
| Watch it fully | Music returns, *"Earned 8 community points"* |
| Close it early | *"No reward — the ad wasn't watched to the end"* |
| Click again straight away | *"You can watch another ad in about 8 hours"* |
| Brand new account | *"No ad available right now"* — that's **no-fill, not a bug**. It settles as the account warms up. |

The music muting isn't a nicety: **H5 policy forbids game audio playing over an
ad.** Already handled in code.

## The one rule that gets web games banned

**Don't move the Watch Ad button next to other clickable things.** The commonest
cause of AdSense bans in web games is accidental clicks — someone spam-clicking
where the ad's close button appears. Google detects the pattern (very short click
durations) and disables your ad serving.

Ours sits alone in the Economy tab. Leave it there.

## If AdSense rejects you

- Reapply once you have a custom domain and real traffic.
- Game-focused networks (AdinPlay, Venatus, Playwire) will do the Google Ad
  Manager setup for you for a revenue share. Ask them one question: *what
  proportion of your demand is non-Google?* If they're just reselling AdSense
  with a margin on top, you gain nothing.

## Can players cheat the ad reward?

Yes, and it can't be fully fixed on the web. The "user watched it" signal is
client-side. Server-side verification (SSV) is an AdMob/native-app feature that
doesn't exist for browser H5 — the other half of my AdMob mistake.

The impact is small, and worth being precise about: **it's a revenue leak, not a
balance exploit.** A cheater gets the same 8 points an honest viewer gets — they
just skip your ad, so they gain nothing over an honest player. And the 8-hour
cooldown is enforced on the **server**, so it can't be farmed.

If it ever matters, the fix is an Android wrapper (WebView + Google Mobile Ads
SDK), which unlocks AdMob rewarded units *with* SSV. Not worth it at your scale.

---

# Still outstanding (needs you, not code)

| Item | What's needed |
|---|---|
| **Gold sales (item 3)** | A Stripe account → `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` on Railway, plus the signature-verification block marked `TODO(payments)` in `server.ts`. Packages, order ledger and idempotent fulfilment are already built. **Highest-value revenue job.** |
| **Ads (item 13)** | Part 2 above. |

# Scaling note

Run **one** backend instance. The scheduler would double-tick on two, and
`buyFromOrder` is only safe because single-threaded Node runs each purchase
atomically. If you ever scale out, move to Postgres and wrap those paths in
transactions first.
