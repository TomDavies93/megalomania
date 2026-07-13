# Megalomania — Gameplay & Design Review

This is different from REVIEW.md (which covers *bugs*). This document asks the
softer but just-as-important questions: **does it play right, is it fun, is it
logical, is it fair?** Everything below is working as coded — these are design
observations and tuning suggestions, not defects. All are your call.

Findings are graded: 🟢 works well · 🟡 worth tuning · 🔴 recommend changing.

---

## 🟢 Pacing is well-tuned

Playing with good settings and always researching, a country reaches the Space
Age in ~897 ticks ≈ 37 days of continuous play. The design target was ~30 days,
and real players won't research every single hour, so there's healthy margin.

Better still, the ages *escalate* nicely: Bronze at tick 44, Iron at 108,
Medieval 192, Renaissance 316, Industrial 468, Modern 660, Space 897. Each age
takes longer than the last — a satisfying difficulty curve rather than a flat
grind.

## 🟢 Combat is fair

- **No spawn-camping.** Land drains gradually (~2% per attack), so a defender
  always has time to react and rebuild. You can't one-shot someone off the map.
- **Attacking has a real cost.** In an even fight the attacker lost ~14% of
  units and the defender ~10% — the attacker often bleeds *more*, which
  discourages reckless attack-spam. Good, self-limiting design.
- **The matchmaking band protects the weak.** You can't be farmed by someone
  far stronger; the band only widens over time when you have no targets.

## 🟢 The economy has purpose

Money has at least four meaningful sinks — military units, mines, monuments,
and gold trading (plus cities and colonies later). The economy isn't a
pointless number that only goes up.

## ✅ The tax slider — now a proper Laffer curve (TUNED)

**This was the biggest gameplay issue, and it has now been fixed.**

Previously the sustainable tax ceiling was ~22–25% even with services maxed,
so the top ~75% of the slider was an instant-death trap and the service sliders
barely mattered. The approval curve in `backend/src/formulas.ts` has been
retuned (tax penalty `0.15 → 0.10`, health payoff `0.05 → 0.09`, education
`0.03 → 0.07`) to create a real Laffer curve:

**Measured result — best *healthy* income rate by strategy:**

| Government style | Optimal tax | Income/tick | Stays healthy? |
|------------------|-------------|-------------|----------------|
| Lean (10/10 services) | ~25% | 3.05 | yes to 25% |
| Big gov (60/60 services) | ~35% | 5.76 | yes to 35% |

What this delivers:
- **The revenue peak shifts right when you fund services** (25% → 35%) — two
  genuinely different viable strategies instead of one safe band.
- **Big government earns ~2× the income** — but you pay for it with heavy
  service spending, so it's a real trade-off, not a free win.
- **Over-taxing still has consequences** (as intended): every setup declines
  past its peak, and because low approval drives emigration, an over-taxed
  country bleeds population over the following turns — the "few turns later"
  pain you wanted.
- **The downslope is gradual, not a cliff** — approval eases down (e.g.
  74 → 44 → 14) rather than snapping to zero, so players get warning signs and
  can course-correct.

The starting defaults (20% tax) remain healthy for a passive new player —
verified after the change.

## 🟡 Surplus food — usable, but low demand

Once above subsistence, food piles up (1,500+ in 30 ticks). The good news:
**food is already fully tradeable on the market**, so a farm-heavy country can
sell its surplus to others for money — it's a legitimate strategic asset, not a
truly dead stat (verified end-to-end: list food → another country buys it).

The softer issue is *demand*: not much in the game creates pressure to buy
food, so the market for it is thin. If you want farmland to stay a live
decision late-game, consider a light demand source — e.g. a small
population-growth bonus above a food threshold, or occasional AI famine events
that spike food demand. Optional polish, not a fix.

## 🟡 WMDs are hard to actually use (noted in REVIEW.md too)

Building a Fire Bomb spikes your power score so much that the matchmaking band
excludes the weaker countries you'd most want to hit. Either intended (WMDs as
deterrent/prestige) or worth exempting WMDs from the range check so they can be
the "punch up" tool they are in most games. Design call.

## 🟡 The defaults do a lot of quiet work

The starting settings (20% tax, 80% farmland, 10/10 services) are genuinely
well-chosen — a passive new player *thrives*. Because the tax curve is steep,
though, these defaults are load-bearing: they're what stops a newcomer from
accidentally spiralling. Keep them prominent, and the existing "higher tax =
lower approval" hint is doing important work — don't remove it.

---

## Bottom line

The game is fundamentally sound and now well-balanced: pacing, combat, and the
core economy are fun and fair. The one significant issue found — the tax curve
being a narrow safe band surrounded by traps — **has been fixed** into a proper
Laffer curve where funding services lets you sustain higher tax, giving two
distinct viable playstyles while still punishing genuine over-taxation.

Remaining items (surplus-food demand, WMD range-gating) are minor polish
opportunities, documented above, that you can take or leave. None block
launching.
