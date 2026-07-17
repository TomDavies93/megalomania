// scripts/gen-ads-txt.mjs
//
// AdSense will not pay out unless an `ads.txt` file is served from the ROOT of
// the domain showing the ads (https://your-site/ads.txt). It's the industry's
// anti-fraud declaration: "these sellers are authorised to sell my inventory".
// A missing ads.txt shows up in AdSense as an earnings-at-risk warning and
// suppresses bidding.
//
// Rather than making that a manual step that's easy to forget or typo, we
// generate it at build time from the SAME publisher ID the app already needs
// (VITE_ADSENSE_CLIENT). If that variable isn't set we write nothing at all —
// an ads.txt containing a placeholder would be worse than none.

import { writeFileSync, unlinkSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "public");
const target = join(publicDir, "ads.txt");

const client = (process.env.VITE_ADSENSE_CLIENT ?? "").trim();

if (!client) {
  // No publisher ID (local dev, or ads not live yet) -> make sure we don't ship
  // a stale file from a previous configured build.
  if (existsSync(target)) unlinkSync(target);
  console.log("[ads.txt] VITE_ADSENSE_CLIENT not set — skipping (this is fine pre-launch)");
  process.exit(0);
}

if (!/^ca-pub-\d{10,}$/.test(client)) {
  console.error(
    `[ads.txt] VITE_ADSENSE_CLIENT="${client}" doesn't look like a publisher ID ` +
      `(expected ca-pub-1234567890123456). Not writing ads.txt.`
  );
  process.exit(1); // fail the build rather than deploy a broken declaration
}

// ads.txt wants the bare publisher number, i.e. "pub-123...", not "ca-pub-123...".
const pub = client.replace(/^ca-/, "");
// f08c47fec0942fa0 is Google's certification authority ID — the same for every
// AdSense publisher.
const body = `google.com, ${pub}, DIRECT, f08c47fec0942fa0\n`;

mkdirSync(publicDir, { recursive: true });
writeFileSync(target, body, "utf8");
console.log(`[ads.txt] wrote public/ads.txt for ${pub}`);
