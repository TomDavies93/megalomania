# READ BEFORE YOUR NEXT DEPLOY

## Two environment variables you now MUST set on Railway

```
ADMIN_SECRET=<any long random string>
NODE_ENV=production          # Railway usually sets this already
```

Optional:
```
TICK_INTERVAL_MS=3600000     # default: 3600000 (1 hour per tick)
```

Why this matters is below.

---

## The tick engine was never actually running

The game is built around "1 tick = 1 hour". The code's own comments said
production would use "a real scheduler". **No scheduler was ever written.**

Three consequences, all live on your deployment right now:

1. **Your world only moved when someone pressed the button.** Nothing advanced on
   its own. Ever.
2. **`POST /api/tick/run` had no auth and no throttle** — it didn't even read the
   request. Any stranger, with no account, could advance the game for every
   player as fast as they could send HTTP requests. Proven: **a full run from
   Stone Age to Space Age in 3.8 seconds** — 115 game-hours, ending on £434
   billion and 69 million people.
3. **There was a button in the player UI wired straight to it.** Every player had
   a god button.

This also explains item 4. Industrial "taking so many turns" was partly that you
were *manually clicking* through ~192 ticks.

### What's fixed

- **A real scheduler** (`backend/src/scheduler.ts`) ticks every hour, on its own.
  Verified: population and money advance with zero clicks.
- **Catch-up across restarts.** A plain `setInterval` silently loses hours
  whenever the container restarts or Railway sleeps it. Instead the last tick's
  timestamp is persisted and any whole intervals missed are run on boot, capped
  at 12 per check so a long outage drains gradually instead of stampeding.
  Verified: after a simulated 5-hour outage, the 5 missed ticks ran on boot and
  players lost nothing.
- **The manual endpoint fails closed in production.** With `NODE_ENV=production`
  it requires `x-admin-secret` to match `ADMIN_SECRET` — and if `ADMIN_SECRET`
  isn't set at all, *nobody* can trigger a tick, including you. Verified: 0 out
  of 50 speedrun attempts succeed.
- **The god button is gone from the player UI**, replaced with an honest
  "Next turn 59:36" countdown. A manual tick button remains in dev builds only.

**If you set `NODE_ENV=production` but forget `ADMIN_SECRET`, that's fine and
safe** — the scheduler still runs the game; you just can't force a tick by hand.

---

## Also fixed in this sweep

- **White screen of death on the main game screen.** My item-2 change read
  `country.world_id` inside a hook (and its dependency array) that runs *before*
  the `if (!country)` guard — hooks can't be conditional. On a returning player's
  first render `country` is null, so the dashboard threw
  `Cannot read properties of null` and rendered a blank page. The `as any` cast
  is what hid it: `country` is typed `Country | null`, and TypeScript would have
  caught this if I hadn't cast the type away. `world_id` is now on the `Country`
  interface and the casts are gone.

- **Approval warnings arrived too late to act on.** The only notice fired at 25%
  approval — by which point the country is already spiralling. In an hourly-tick
  game, a player who sets a bad policy and checks back tomorrow has burned 24
  ticks. There are now escalating warnings at 50%, 35% and 25%, each naming the
  actual cause and the lever to pull:
  > *"Approval is slipping below 50%. Your 40% tax rate is unpopular and services
  > aren't offsetting it — fund health and education, or lower taxes."*
  Verified: fires at tick 7 instead of tick 24, and a well-run country gets
  **zero** false alarms.

- **The gold store advertised that it was broken.** It told players "payments
  aren't connected". It's now hidden until `STRIPE_SECRET_KEY` exists (always
  visible in dev so you can work on it).

## Checked and found sound

- **Regime collapse** works: 100% tax with no services collapses the country to
  AI control at tick 54, with no NaN or negative state.
- **The space age endgame** holds: 30 ticks at Space produced 313M people and
  £7.2 trillion with no NaN/Infinity, and the research tree stays usable.
- **A new player's first session** has real choices in minute one: 2 affordable
  mines, 3 researches, 3 monument sizes, an ad for points, and 4 policy sliders.

Final regression: 28/28. Browser clean at 390px and 1440px, zero console errors.
