# Megalomania Remake

A browser-based empire-building game inspired by the 2000s UK indie MMORPG
of the same name — Stone Age to Space Age, run on Military, Diplomacy,
Trade, and Research. Built from a recovered game guide and FAQ, a full
design/balance/UI doc set, and now a complete, tested full-stack
implementation.

**Start with `REVIEW.md`** — an honest, tested account of everything built,
including two real bugs found and fixed along the way, and the handful of
things still worth doing before a real public launch (authentication above
all — see below).

## What's implemented — every system from the design docs

- **Economy & Tick Engine** — hourly ticks, Agriculture, Tax, Approval/Migration
- **Research & Ages** — 37 items across 8 ages (Stone → Space)
- **Military** — Land/Sea/Air domains with a real hard-counter rule, attack
  matchmaking with a widening-band timer
- **Diplomacy & Groups** — allies/enemies, messaging, Trade/Bank/Military/Space
  groups
- **Trade** — Gold market, resource/land sell orders with a daily land cap,
  direct transfers, transaction ledger
- **Mining** — buildable/upgradeable mines extracting from finite deposits
- **Jobs** — real per-category, age-gated employment driving tax revenue
- **Bank Loans** — issuance, interest accrual, and now real consequences
  (defaults trigger an approval penalty)
- **Intelligence** — spying + all six mission types functional
- **Space** — ship building, propulsion, galaxy exploration, colonization
- **Regime Collapse** — sustained low approval converts a country to an
  AI-controlled, attackable neutral
- **Cities & Monuments** — auto-created capitals, buildable monuments with
  a small tourism income
- **World/meta pages** — Countries/Groups leaderboards, Records, recent
  battles, World History time-series
- **M.I.N. News** — player posts require approval; system events post
  automatically
- **Community Points** — ad-watch rewards (daily-capped) + redemption

## Project structure

```
backend/     Node.js + TypeScript + Express API, node:sqlite for local dev
frontend/    React + Vite + TypeScript + Tailwind + Framer Motion
REVIEW.md    Honest tested status of every system, including bugs found
*.md         Design docs (GDD, balance/formulas, UI/art direction)
*.sql        Full Postgres schema (production target)
```

## Running it locally

You'll need Node.js 22+ (for `node:sqlite`).

**Backend:**
```bash
cd backend
npm install
npm run dev
```
Runs on `http://localhost:4000`. A `megalomania.db` SQLite file appears in
`backend/` — safe to delete any time to reset the world.

**Frontend** (separate terminal):
```bash
cd frontend
npm install
npm run dev
```
Runs on `http://localhost:5173` and proxies `/api` to the backend.

### A reasonable first playthrough

1. Found two countries.
2. Research `stone_tools` on both, buy units, hit **Advance Tick** a few
   times — they'll appear in each other's Attack Targets once both have
   military.
3. Try Diplomacy (message, ally/enemy, found a group), Trade (Gold, land
   sale — try over-selling the daily cap), Mining/Jobs, and Community
   Points (watch an ad, redeem points).
4. Keep ticking — age advances automatically. Bank Groups need Iron Age;
   Intelligence needs the Espionage research (Modern Age); Space needs any
   space tech.
5. Check the World panel for leaderboards and the M.I.N. News feed —
   submit a post yourself and notice it won't appear until approved via
   `POST /api/news/:id/moderate` (no admin UI yet — see REVIEW.md).

In production, ticks run on a real hourly schedule automatically — the
button only exists here so this is testable without waiting an hour.

## Moving to production (Railway + Netlify)

1. **Authentication** — REVIEW.md flags this as the biggest real gap:
   there's no user login/session system yet. Needed before any public
   deployment, independent of the game systems themselves.
2. **Database** — swap `backend/src/db.ts` for a `pg`-backed version against
   Railway's managed Postgres, using `megalomania-schema.sql` as the base.
   One reconciliation needed: `db.ts` implements Trade as a single
   `market_orders` table, while the original schema splits it into
   `resource_exchange_orders`/`land_exchange_orders` — pick one (I'd keep
   the simpler single-table version, it's tested and working).
3. **Scheduler** — replace the manual `POST /api/tick/run` trigger with a
   Railway cron job calling `runGlobalTick()` directly, once an hour.
4. **Admin auth** on the News moderation endpoints specifically.
5. **Frontend** — `npm run build` in `frontend/` produces a static `dist/`
   folder — deploy to Netlify, pointed at the Railway backend's public URL.

We'll write the detailed step-by-step deployment runbook once you're ready
to actually host this.
