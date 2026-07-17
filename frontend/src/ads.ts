// ads.ts
// Rewarded video via Google's **AdSense H5 Games Ads / Ad Placement API**.
//
// IMPORTANT — this is deliberately NOT AdMob. AdMob is a *native mobile app*
// product (its SDK, and its server-side verification, are Android/iOS/Unity).
// Megalomania is a browser game served from Netlify, so the correct product is
// AdSense H5 Games Ads, which exposes `adBreak()` / `adConfig()` on the page.
// AdMob only enters the picture if you later wrap this game in a WebView inside
// an Android app you own — see ADS-SETUP.md.
//
// Reward integrity, honestly: on the web H5 path the "the user watched it"
// signal is a CLIENT-side callback (`placementInfo.breakStatus === 'viewed'`).
// There is no server-side verification callback for this path — SSV is an AdMob
// (native app) feature. So a determined user can always spoof the reward. Our
// defence is that the reward is small and the server enforces an 8-hour cooldown
// per country, which caps the damage at "someone skipped an ad", i.e. a revenue
// leak rather than a balance exploit.

import { duckAudio, unduckAudio } from "./audioBus";

/** Your AdSense publisher ID, e.g. "ca-pub-1234567890123456". */
const ADSENSE_CLIENT: string | undefined = import.meta.env.VITE_ADSENSE_CLIENT;

declare global {
  interface Window {
    adsbygoogle?: unknown[];
    adBreak?: (placement: Record<string, unknown>) => void;
    adConfig?: (config: Record<string, unknown>) => void;
  }
}

let sdkLoading: Promise<boolean> | null = null;

export function adsConfigured(): boolean {
  return typeof ADSENSE_CLIENT === "string" && ADSENSE_CLIENT.startsWith("ca-pub-");
}

/**
 * Inject the AdSense H5 tag. The Ad Placement API must live in the SAME document
 * as the game, and its script tag carries the publisher ID and the ad-frequency
 * hints as data- attributes.
 */
function loadSdk(): Promise<boolean> {
  if (!adsConfigured()) return Promise.resolve(false);
  if (sdkLoading) return sdkLoading;

  sdkLoading = new Promise<boolean>((resolve) => {
    if (window.adBreak) return resolve(true);
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
    s.crossOrigin = "anonymous";
    s.setAttribute("data-ad-frequency-hint", "30s");
    s.onload = () => {
      window.adsbygoogle = window.adsbygoogle || [];
      // adBreak/adConfig are installed by the tag; keep the documented shim.
      window.adBreak =
        window.adBreak ??
        ((o: Record<string, unknown>) => {
          (window.adsbygoogle as unknown[]).push(o);
        });
      window.adConfig =
        window.adConfig ??
        ((o: Record<string, unknown>) => {
          (window.adsbygoogle as unknown[]).push(o);
        });
      window.adConfig({ preloadAdBreaks: "on", sound: "on" });
      resolve(true);
    };
    s.onerror = () => resolve(false); // adblocker or network — fail soft
    document.head.appendChild(s);
  });
  return sdkLoading;
}

export type RewardOutcome = "viewed" | "dismissed" | "unavailable" | "not-configured";

/**
 * Show a rewarded ad. Resolves with the outcome; the caller should only credit
 * the player on "viewed".
 *
 * Policy notes baked in here:
 *  - game audio is ducked for the whole ad (H5 policy forbids game sound while
 *    an ad is on screen) and restored afterwards, including on failure paths;
 *  - the reward is granted ONLY on breakStatus === 'viewed', never on
 *    'dismissed', 'error', 'noAdPreloaded' etc.
 */
export function showRewardedAd(): Promise<RewardOutcome> {
  return new Promise(async (resolve) => {
    if (!adsConfigured()) return resolve("not-configured");
    const ready = await loadSdk();
    if (!ready || !window.adBreak) return resolve("unavailable");

    let settled = false;
    const finish = (outcome: RewardOutcome) => {
      if (settled) return;
      settled = true;
      unduckAudio();
      resolve(outcome);
    };

    // If the SDK never calls us back (blocked, no fill), don't hang the UI.
    const bail = setTimeout(() => finish("unavailable"), 45_000);

    try {
      window.adBreak({
        type: "reward",
        name: "community-points",
        beforeAd: () => duckAudio(),
        afterAd: () => unduckAudio(),
        beforeReward: (showAdFn: () => void) => showAdFn(),
        adViewed: () => {
          clearTimeout(bail);
          finish("viewed");
        },
        adDismissed: () => {
          clearTimeout(bail);
          finish("dismissed");
        },
        adBreakDone: (placementInfo: { breakStatus?: string }) => {
          clearTimeout(bail);
          // Fallback for paths where adViewed/adDismissed don't fire.
          finish(placementInfo?.breakStatus === "viewed" ? "viewed" : "unavailable");
        },
      });
    } catch {
      clearTimeout(bail);
      finish("unavailable");
    }
  });
}
