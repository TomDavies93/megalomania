# Setting up ads to actually make money

## First — a correction

I've told you across several sessions to use **AdMob** (and its server-side
verification). **That was wrong, and I should have checked sooner.**

AdMob is a **native mobile app** product. Its SDK is Android/iOS/Unity, and its
server-side verification (SSV) is documented only for those platforms.
Megalomania is a **browser game served from Netlify**. AdMob is not the product
for it.

The correct product is **Google AdSense H5 Games Ads**, which uses the
**Ad Placement API** (`adBreak()` / `adConfig()`) on the page itself. AdMob only
becomes relevant if you later wrap the game in a WebView inside an Android app
you own — and even then it's an *addition* to the same H5 tag, not a replacement.

## What I've already built

`frontend/src/ads.ts` implements the H5 rewarded flow properly. You don't need to
write ad code — you need an account and one environment variable.

It already handles the three things that get web games banned or under-paid:

- **Audio.** H5 policy forbids game sound while an ad is on screen. The music is
  ducked for the whole ad and restored afterwards, including on error paths.
  (`frontend/src/audioBus.ts`.)
- **Reward integrity.** Points are credited **only** on
  `placementInfo.breakStatus === 'viewed'` / the `adViewed` callback — never on
  `adDismissed`, no-fill, or error.
- **Failing soft.** Adblockers, no-fill and network errors resolve cleanly and
  the UI never hangs (45s bail-out).

## What you need to do

1. **Get an AdSense account** and verify the domain the game is served from
   (`megalomania.netlify.app`, or your own domain — a custom domain looks far
   better in review). You'll get a publisher ID like `ca-pub-1234567890123456`.

2. **Apply for H5 Games Ads.** It is not on by default: Google allowlists
   publishers for it, and reviews the account first. Apply at
   <https://adsense.google.com/start/h5-games-ads/>. Read the
   *Policy for ad units that offer rewards* before you build any more of the
   reward economy on it.

3. **Set one environment variable on Netlify:**

   ```
   VITE_ADSENSE_CLIENT=ca-pub-1234567890123456
   ```

   That's it. `adsConfigured()` flips to true, the tag loads, and the Watch Ad
   button starts showing real rewarded video. With it unset (today), the button
   still works for testing and the server still enforces the 8-hour cooldown.

4. **Don't move the Watch Ad button next to anything else clickable.** The most
   common cause of AdSense bans in web games is accidental clicks — a player
   spam-clicking a button where the ad's close button appears. Ours sits alone in
   the Economy tab, which is the right shape. Keep it that way.

## The honest bit about cheating

On the web H5 path, "the user watched it" is a **client-side** signal. There is
no server-side verification callback for it — **SSV is an AdMob/native feature**,
so my earlier advice to "use SSV" doesn't apply here either.

That means a determined player can spoof the reward. Two reasons not to lose
sleep:

- **It's a revenue leak, not a balance exploit.** A cheater gets the same 8
  points an honest viewer gets — they just skip your ad. They gain nothing over
  a player who watches.
- **The server caps it.** The 8-hour cooldown is enforced in the backend, per
  country, and can't be bypassed from the client.

If that ever matters enough, the real fix is shipping an Android wrapper (WebView
+ Google Mobile Ads SDK), which unlocks AdMob rewarded units **with** SSV. That's
a bigger project and almost certainly not worth it at soft-launch scale.

## What you'll actually earn

I'm not going to invent a number — rewarded eCPM swings enormously by country,
season and fill rate, and any figure I gave you would be a guess dressed up as
data. The mechanics are:

```
revenue ≈ (impressions ÷ 1000) × eCPM
impressions ≈ daily active players × ads watched per player per day
```

With an 8-hour cooldown, a dedicated player can watch **3/day**. So a hundred
genuinely active players is a few hundred impressions a day. Whatever the eCPM,
that arithmetic tells you the honest answer: **at soft-launch scale, ads are
pocket money.** They become real at thousands of DAU, not dozens.

Two implications worth taking seriously:

- **Don't tune the game economy around ad revenue.** Tune it around what makes
  the game good; the 8-hour/8-point reward is already the right shape (worth
  clicking, not worth building a strategy around).
- **Gold sales will likely out-earn ads at your scale**, because one £4.99
  purchase is worth more than a thousand impressions. That's the lever to get
  working first — and it needs Stripe keys (see REDEPLOY.md).

## If AdSense rejects you

It happens — thin content, new domain, low traffic. Options:

- Reapply once the game has real traffic and a custom domain.
- Game-focused ad networks (AdinPlay, Venatus, Playwire and similar) will do the
  Google Ad Manager setup for you and handle rewarded video, in exchange for a
  revenue share. Worth asking any of them: what proportion of your demand is
  non-Google, and what's the fee split? If they're just reselling AdSense with a
  margin on top, you gain nothing.
- Google Ad Manager H5 supports the same formats with higher CPM potential, but
  it's a heavier setup than AdSense.

## Verifying it works

After setting `VITE_ADSENSE_CLIENT` and redeploying:

1. Open the Economy tab, click **Watch Ad**.
2. The music should go silent for the duration of the ad and come back after.
3. Watch it through → "Earned 8 community points."
4. Close it early → "No reward — the ad wasn't watched to the end."
5. Click again immediately → the server's 8-hour cooldown message.

If you get "No ad available right now", that's usually no-fill on a brand-new
account, not a bug. It resolves as the account warms up.
