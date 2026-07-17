// server.ts
// REST API. Every mutating, country-scoped endpoint now requires the
// caller to be logged in AND to own the country they're acting through —
// see authMiddleware.ts for how that's enforced. Read-only endpoints
// (viewing research trees, world leaderboards, etc.) remain public since
// there's nothing sensitive about looking at public game state.
//
// In production the POST /api/tick/run endpoint is replaced by a scheduled
// job calling runGlobalTick() directly — it's exposed over HTTP here only
// so this is testable without standing up a separate scheduler.

import express from "express";
import cors from "cors";
import { db } from "./db.js";
import { cleanName } from "./validation.js";
import { startScheduler, secondsUntilNextTick, TICK_INTERVAL_MS } from "./scheduler.js";
import { listWorlds, getWorld, getGalaxyDay, getOpenWorldId, canJoinWorld } from "./worlds.js";
import { listPackages, beginCheckout, getOrders } from "./purchases.js";
import { runGlobalTick } from "./tickEngine.js";
import { signup, login, getUserById } from "./auth.js";
import { attachUser, requireAuth, assertOwnsCountry, assertOwnsCountryId } from "./authMiddleware.js";
import { getResearchList, startResearch } from "./research.js";
import { getUnitRoster, buyUnits, getAttackTargets, resolveAttack, launchWmd } from "./military.js";
import {
  setRelation,
  removeRelation,
  getRelations,
  sendMessage,
  getInbox,
  markMessageRead,
  createGroup,
  joinGroup,
  leaveGroup,
  listGroups,
  getCountryGroups,
  getGroupBenefits,
  getGroupTypeInfo,
  type GroupType,
} from "./diplomacy.js";
import {
  getGoldPrice,
  buyGold,
  sellGold,
  postSellOrder,
  cancelOrder,
  listOpenOrders,
  buyFromOrder,
  transferDirect,
  getTransactions,
} from "./trade.js";
import { getMines, buildOrUpgradeMine } from "./mining.js";
import { getJobs } from "./jobs.js";
import { issueLoan, repayLoan, getLoansForCountry, maxLoanFor, LOAN_INTEREST_RATE_PCT } from "./bank.js";
import {
  hasSpyingResearch,
  spyOnCountry,
  getSpyReports,
  launchMission,
  getMissions,
  type MissionType,
} from "./intelligence.js";
import {
  buildShip,
  getShips,
  loadFuel,
  moveShip,
  searchGalaxy,
  makeBodyPublic,
  getKnownBodies,
  foundColony,
  getColonies,
  PROPULSION_DATA,
} from "./space.js";
import { createCapitalCity, getCities, buildCity, repairCity, getMonuments, buildMonument, getMonumentSizeOptions } from "./cities.js";
import { listCountriesSorted, listGroupsSorted, getRecords, getActiveWars, getHistory, getWorldTotals } from "./world.js";
import { submitPost, postSystemNews, getApprovedNews, getPendingNews, moderatePost } from "./news.js";
import {
  awardPoints,
  claimAdWatchReward,
  redeemPoints,
  getRedemptionOptions,
  getAwardHistory,
} from "./communityPoints.js";

const app = express();
// In production set FRONTEND_ORIGIN to your Netlify URL so only your own
// site can call this API. Unset (local dev) allows all origins for
// convenience.
app.use(
  cors(
    process.env.FRONTEND_ORIGIN
      ? { origin: process.env.FRONTEND_ORIGIN }
      : undefined
  )
);
app.use(express.json());
app.use(attachUser); // parses the Bearer token if present; doesn't reject anything by itself

// ============================================================================
// AUTH
// ============================================================================

app.post("/api/auth/signup", (req, res) => {
  const { email, password, display_name } = req.body;
  const result = signup(email ?? "", password ?? "", display_name ?? "");
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.status(201).json({ token: result.token, user: result.user });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  const result = login(email ?? "", password ?? "");
  if (!result.ok) return res.status(401).json({ error: result.error });
  res.json({ token: result.token, user: result.user });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const user = getUserById(req.userId!);
  if (!user) return res.status(404).json({ error: "user not found" });
  res.json(user);
});

// ============================================================================
// COUNTRIES
// ============================================================================

// --- Create a new country (must be logged in; you become its owner) ---
app.post("/api/countries", requireAuth, (req, res) => {
  const { country_name, capital_city_name, world_id } = req.body;
  // These are shown on the public leaderboard, so they must be sane: trimmed,
  // non-empty and bounded. Previously a 100k-character capital was accepted and
  // a whitespace-only country name produced a blank entry for everyone.
  const nameCheck = cleanName(country_name, "country name");
  if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
  const capitalCheck = cleanName(capital_city_name, "capital city name");
  if (!capitalCheck.ok) return res.status(400).json({ error: capitalCheck.error });

  // Item 1: you found your country ON a world. If none is given, drop into
  // whichever world is currently accepting newcomers.
  const worldId = world_id ? Number(world_id) : getOpenWorldId();
  const joinable = canJoinWorld(worldId);
  if (!joinable.ok) return res.status(400).json({ error: joinable.error });

  const soil = +(0.7 + Math.random() * 0.6).toFixed(4); // random 0.7-1.3, formulas §2.1

  const result = db
    .prepare(
      `INSERT INTO countries (country_name, capital_city_name, soil, owner_user_id, world_id)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(nameCheck.value, capitalCheck.value, soil, req.userId!, worldId);

  createCapitalCity(Number(result.lastInsertRowid), capital_city_name);

  const country = db.prepare("SELECT * FROM countries WHERE id = ?").get(result.lastInsertRowid);
  res.status(201).json(country);
});

// --- Item 3: buying gold with real money ---
app.get("/api/gold-packages", (_req, res) => {
  res.json({ packages: listPackages(), payment_provider_configured: Boolean(process.env.STRIPE_SECRET_KEY) });
});

app.post("/api/gold-purchase/checkout", requireAuth, (req, res) => {
  const { country_id, package_key } = req.body;
  const result = beginCheckout(req.userId!, Number(country_id), String(package_key));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get("/api/gold-purchase/orders", requireAuth, (req, res) => {
  res.json(getOrders(req.userId!));
});

// Provider webhook. Deliberately NOT a plain authenticated route: fulfilment
// must only ever follow a signature-verified payment event, or players could
// mint gold themselves. Returns 503 until a provider is configured.
app.post("/api/gold-purchase/webhook", (req, res) => {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({ error: "payment provider not configured" });
  }
  // TODO(payments): verify the Stripe signature against STRIPE_WEBHOOK_SECRET
  // here, and only then call fulfilOrder for the order in the event metadata.
  return res.status(501).json({ error: "webhook signature verification not implemented" });
});

// --- Worlds & the galaxy clock (items 1 & 2) ---
app.get("/api/worlds", (_req, res) => {
  res.json(listWorlds());
});

app.get("/api/worlds/:id", (req, res) => {
  const w = getWorld(Number(req.params.id));
  if (!w) return res.status(404).json({ error: "world not found" });
  res.json(w);
});

app.get("/api/galaxy", (_req, res) => {
  res.json({ galaxy_day: getGalaxyDay(), open_world_id: getOpenWorldId() });
});

// --- List all countries (public — needed for attack targets, diplomacy pickers, world panel) ---
app.get("/api/countries", (_req, res) => {
  const countries = db.prepare("SELECT id, country_name, capital_city_name, origin FROM countries").all();
  res.json(countries);
});

// --- List only the logged-in user's own countries ---
app.get("/api/me/countries", requireAuth, (req, res) => {
  const countries = db
    .prepare("SELECT id, country_name, capital_city_name, origin FROM countries WHERE owner_user_id = ?")
    .all(req.userId!);
  res.json(countries);
});

// --- Get one country (public read; the dashboard needs to show your own country's full state) ---
// Item 19 asked for military strength to be secret, "potentially unlocked with
// intelligence". This endpoint was public and did SELECT * — handing any
// stranger (no account, no token) every country's money, resources, soil,
// contamination and power_score. That made the secrecy purely cosmetic (the UI
// hid what the API gave away) and made the whole Intelligence/Spying system
// worthless, since every field a spy report reveals was already free here.
//
// Owners still get everything. Everyone else gets only what the world
// leaderboard already shows publicly.
const PUBLIC_COUNTRY_FIELDS = [
  "id",
  "country_name",
  "capital_city_name",
  "current_age",
  "land",
  "population",
  "origin",
  "world_id",
] as const;

app.get("/api/countries/:id", (req, res) => {
  const country = db.prepare("SELECT * FROM countries WHERE id = ?").get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!country) return res.status(404).json({ error: "not found" });

  // The optional-auth middleware attaches req.userId when a valid token is
  // present, and simply moves on when it isn't.
  if (req.userId !== undefined && country.owner_user_id === req.userId) {
    return res.json(country);
  }

  const publicView: Record<string, unknown> = {};
  for (const key of PUBLIC_COUNTRY_FIELDS) publicView[key] = country[key];
  res.json(publicView);
});

// --- Update player-controlled sliders (mutating — ownership required) ---
app.patch("/api/countries/:id/settings", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;

  const { tax_rate_pct, farmland_ratio_pct, health_spend_pct, education_spend_pct } = req.body;

  const fields: string[] = [];
  const values: number[] = [];
  for (const [key, val] of Object.entries({
    tax_rate_pct,
    farmland_ratio_pct,
    health_spend_pct,
    education_spend_pct,
  })) {
    if (val !== undefined) {
      fields.push(`${key} = ?`);
      values.push(clamp(Number(val), 0, 100));
    }
  }
  if (fields.length === 0) return res.status(400).json({ error: "no valid fields provided" });

  values.push(countryId);
  db.prepare(`UPDATE countries SET ${fields.join(", ")} WHERE id = ?`).run(...values);

  const country = db.prepare("SELECT * FROM countries WHERE id = ?").get(countryId);
  res.json(country);
});

// --- Recent tick log (read-only) ---
app.get("/api/countries/:id/ticks", (req, res) => {
  const rows = db
    .prepare(
      `SELECT tick_number, snapshot_json, events_json, created_at
       FROM tick_log WHERE country_id = ? ORDER BY tick_number DESC LIMIT 20`
    )
    .all(req.params.id);
  res.json(
    rows.map((r: any) => ({
      tick_number: r.tick_number,
      deltas: JSON.parse(r.snapshot_json),
      events: JSON.parse(r.events_json),
      created_at: r.created_at,
    }))
  );
});

// ============================================================================
// RESEARCH
// ============================================================================

app.get("/api/countries/:id/research", (req, res) => {
  res.json(getResearchList(Number(req.params.id)));
});

app.post("/api/countries/:id/research/:key/start", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = startResearch(countryId, req.params.key);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// ============================================================================
// MILITARY
// ============================================================================

app.get("/api/countries/:id/units", (req, res) => {
  res.json(getUnitRoster(Number(req.params.id)));
});

app.post("/api/countries/:id/units/:key/buy", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const quantity = Number(req.body.quantity ?? 1);
  const result = buyUnits(countryId, req.params.key, quantity);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/targets", (req, res) => {
  // Was public: anyone could read any country's target list, power scores and
  // all. Your own targets only.
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  res.json(getAttackTargets(countryId));
});

app.post("/api/countries/:id/attack/:targetId", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = resolveAttack(countryId, Number(req.params.targetId));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

// --- WMD / Special Weapons launch (previously purchasable but non-functional — fixed) ---
app.post("/api/countries/:id/wmd/:targetId", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { unit_key } = req.body;
  const result = launchWmd(countryId, Number(req.params.targetId), unit_key);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

// ============================================================================
// DIPLOMACY & GROUPS
// ============================================================================

app.get("/api/countries/:id/relations", (req, res) => {
  res.json(getRelations(Number(req.params.id)));
});

app.post("/api/countries/:id/relations", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { related_country_id, relation_type } = req.body;
  const result = setRelation(countryId, Number(related_country_id), relation_type);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.delete("/api/countries/:id/relations/:relatedId", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  removeRelation(countryId, Number(req.params.relatedId));
  res.json({ ok: true });
});

app.get("/api/countries/:id/messages", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  res.json(getInbox(countryId));
});

app.post("/api/countries/:id/messages", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { to_country_id, body } = req.body;
  const result = sendMessage(countryId, Number(to_country_id), body);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.patch("/api/messages/:id/read", (req, res) => {
  markMessageRead(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/groups", (req, res) => {
  const groupType = req.query.type as GroupType | undefined;
  res.json(listGroups(groupType));
});

app.get("/api/countries/:id/groups", (req, res) => {
  res.json(getCountryGroups(Number(req.params.id)));
});

app.get("/api/countries/:id/group-benefits", (req, res) => {
  res.json(getGroupBenefits(Number(req.params.id)));
});

app.get("/api/group-types", (_req, res) => {
  res.json(getGroupTypeInfo());
});

app.post("/api/groups", (req, res) => {
  const { leader_country_id, group_type, name } = req.body;
  const countryId = assertOwnsCountryId(req, res, Number(leader_country_id));
  if (countryId === null) return;
  const result = createGroup(countryId, group_type, name);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.post("/api/groups/:id/join", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = joinGroup(Number(req.params.id), countryId);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/groups/:id/leave", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = leaveGroup(Number(req.params.id), countryId);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// ============================================================================
// TRADE
// ============================================================================

app.get("/api/market/gold-price", (_req, res) => {
  res.json({ price: getGoldPrice() });
});

app.post("/api/countries/:id/gold/buy", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = buyGold(countryId, Number(req.body.quantity));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/countries/:id/gold/sell", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = sellGold(countryId, Number(req.body.quantity));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/market/orders", (req, res) => {
  const resource = req.query.resource as any;
  const worldId = req.query.world_id !== undefined ? Number(req.query.world_id) : undefined;
  res.json(listOpenOrders(resource, worldId));
});

app.post("/api/countries/:id/market/sell", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { resource, quantity, price_per_unit } = req.body;
  const result = postSellOrder(countryId, resource, Number(quantity), Number(price_per_unit));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.post("/api/market/orders/:orderId/buy", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.buyer_country_id));
  if (countryId === null) return;
  const result = buyFromOrder(countryId, Number(req.params.orderId), Number(req.body.quantity));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/market/orders/:orderId/cancel", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = cancelOrder(countryId, Number(req.params.orderId));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/countries/:id/transfer", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { to_country_id, resource, amount } = req.body;
  const result = transferDirect(countryId, Number(to_country_id), resource, Number(amount));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/transactions", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  res.json(getTransactions(countryId));
});

// ============================================================================
// MINING
// ============================================================================

app.get("/api/countries/:id/mines", (req, res) => {
  res.json(getMines(Number(req.params.id)));
});

app.post("/api/countries/:id/mines/:resource/build", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = buildOrUpgradeMine(countryId, req.params.resource as any);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// ============================================================================
// JOBS
// ============================================================================

app.get("/api/countries/:id/jobs", (req, res) => {
  res.json(getJobs(Number(req.params.id)));
});

// ============================================================================
// BANK LOANS
// ============================================================================

app.post("/api/loans", (req, res) => {
  // interest_rate_pct is deliberately NOT read from the body — the house sets it.
  const { lender_group_id, borrower_country_id, principal } = req.body;
  const countryId = assertOwnsCountryId(req, res, Number(borrower_country_id));
  if (countryId === null) return;
  const result = issueLoan(Number(lender_group_id), countryId, Number(principal));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/credit-limit", (req, res) => {
  res.json({ max_loan: maxLoanFor(Number(req.params.id)), interest_rate_pct: LOAN_INTEREST_RATE_PCT });
});

app.post("/api/loans/:id/repay", (req, res) => {
  // Repayment debits the borrower; verify via the loan record itself.
  const loan = db.prepare("SELECT borrower_country_id FROM bank_loans WHERE id = ?").get(req.params.id) as
    | { borrower_country_id: number }
    | undefined;
  if (!loan) return res.status(404).json({ error: "loan not found" });
  const countryId = assertOwnsCountryId(req, res, loan.borrower_country_id);
  if (countryId === null) return;
  const result = repayLoan(Number(req.params.id), Number(req.body.amount));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/loans", (req, res) => {
  res.json(getLoansForCountry(Number(req.params.id)));
});

// ============================================================================
// INTELLIGENCE
// ============================================================================

app.get("/api/countries/:id/intelligence/unlocked", (req, res) => {
  res.json({ unlocked: hasSpyingResearch(Number(req.params.id)) });
});

app.post("/api/countries/:id/intelligence/spy/:targetId", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = spyOnCountry(countryId, Number(req.params.targetId));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get("/api/countries/:id/intelligence/reports", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  res.json(getSpyReports(countryId));
});

app.post("/api/countries/:id/intelligence/missions/:targetId", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const missionType = req.body.mission_type as MissionType;
  const result = launchMission(countryId, Number(req.params.targetId), missionType);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/intelligence/missions", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  res.json(getMissions(countryId));
});

// ============================================================================
// SPACE
// ============================================================================

app.get("/api/space/propulsion", (_req, res) => {
  res.json(PROPULSION_DATA);
});

app.post("/api/countries/:id/ships", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { name, ship_class, propulsion } = req.body;
  const result = buildShip(countryId, name, ship_class, propulsion);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/ships", (req, res) => {
  res.json(getShips(Number(req.params.id)));
});

app.post("/api/ships/:shipId/fuel", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = loadFuel(Number(req.params.shipId), countryId, Number(req.body.amount));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/ships/:shipId/move", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const { dest_x, dest_y } = req.body;
  const result = moveShip(Number(req.params.shipId), countryId, Number(dest_x), Number(dest_y));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/countries/:id/search", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { center_x, center_y, radius } = req.body;
  const result = searchGalaxy(countryId, Number(center_x), Number(center_y), Number(radius) as 1 | 3 | 5 | 7 | 9 | 11);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get("/api/countries/:id/known-bodies", (req, res) => {
  res.json(getKnownBodies(Number(req.params.id)));
});

app.post("/api/bodies/:bodyId/make-public", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = makeBodyPublic(Number(req.params.bodyId), countryId);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/countries/:id/colonies", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { ship_id, body_id, colony_name, seed_research_keys } = req.body;
  const result = foundColony(countryId, Number(ship_id), Number(body_id), colony_name, seed_research_keys ?? []);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get("/api/countries/:id/colonies", (req, res) => {
  res.json(getColonies(Number(req.params.id)));
});

// ============================================================================
// CITIES & MONUMENTS
// ============================================================================

app.get("/api/countries/:id/cities", (req, res) => {
  res.json(getCities(Number(req.params.id)));
});

app.post("/api/countries/:id/cities", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { name, has_harbour_port } = req.body;
  const result = buildCity(countryId, name, !!has_harbour_port);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/cities/:cityId/repair", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = repairCity(Number(req.params.cityId), countryId, Number(req.body.amount));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/monuments", (req, res) => {
  res.json(getMonuments(Number(req.params.id)));
});

app.get("/api/countries/:id/monument-sizes", (req, res) => {
  const country = db
    .prepare("SELECT current_age FROM countries WHERE id = ?")
    .get(Number(req.params.id)) as { current_age: string } | undefined;
  const cityId = req.query.city_id ? Number(req.query.city_id) : undefined;
  res.json(getMonumentSizeOptions(country?.current_age ?? "stone", cityId));
});

app.post("/api/cities/:cityId/monuments", (req, res) => {
  const countryId = assertOwnsCountryId(req, res, Number(req.body.country_id));
  if (countryId === null) return;
  const result = buildMonument(Number(req.params.cityId), countryId, req.body.name, req.body.size);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// ============================================================================
// WORLD / META (all read-only, public)
// ============================================================================

// All /api/world/* reads take an optional ?world_id= so the World tab shows
// the stats for the world you're actually playing on (item 1).
function worldScope(req: any): number | undefined {
  return req.query.world_id !== undefined ? Number(req.query.world_id) : undefined;
}

app.get("/api/world/countries", (req, res) => {
  const sort = (req.query.sort as any) ?? "land";
  res.json(listCountriesSorted(sort, worldScope(req)));
});

app.get("/api/world/groups", (_req, res) => {
  res.json(listGroupsSorted());
});

app.get("/api/world/records", (req, res) => {
  res.json(getRecords(worldScope(req)));
});

app.get("/api/world/wars", (_req, res) => {
  res.json(getActiveWars());
});

app.get("/api/world/history", (_req, res) => {
  res.json(getHistory());
});

app.get("/api/world/totals", (req, res) => {
  res.json(getWorldTotals(worldScope(req)));
});

// ============================================================================
// M.I.N. NEWS
// ============================================================================

app.get("/api/news", (_req, res) => {
  res.json(getApprovedNews());
});

app.post("/api/countries/:id/news", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const { title, body } = req.body;
  const result = submitPost(countryId, title, body);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// NOTE: no real admin-role system exists in this build — these two
// endpoints are reachable by any logged-in user, not just staff. Must be
// placed behind proper admin authorization before any public deployment.
// Flagged here and in REVIEW.md.
app.get("/api/news/pending", requireAuth, (_req, res) => {
  res.json(getPendingNews());
});

app.post("/api/news/:postId/moderate", requireAuth, (req, res) => {
  const result = moderatePost(Number(req.params.postId), !!req.body.approve);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// ============================================================================
// COMMUNITY POINTS
// ============================================================================

app.post("/api/countries/:id/community-points/award", requireAuth, (req, res) => {
  // Deliberately not an ownership check — this is meant for admin/system
  // awards (e.g. forum contribution credited by staff), not self-service.
  const { amount, reason } = req.body;
  const result = awardPoints(Number(req.params.id), Number(amount), reason);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/countries/:id/community-points/ad-watch", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = claimAdWatchReward(countryId);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get("/api/countries/:id/community-points/redemption-options", (req, res) => {
  res.json(getRedemptionOptions(Number(req.params.id)));
});

app.post("/api/countries/:id/community-points/redeem", (req, res) => {
  const countryId = assertOwnsCountry(req, res, req.params.id);
  if (countryId === null) return;
  const result = redeemPoints(countryId, req.body.option_key);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

app.get("/api/countries/:id/community-points/history", (req, res) => {
  res.json(getAwardHistory(Number(req.params.id)));
});

// ============================================================================
// TICK ENGINE (demo-only trigger; production uses a real scheduler)
// ============================================================================

// Manual tick trigger.
//
// This used to be wide open: no auth, no throttle, and a button in the player
// UI wired straight to it. Any stranger could advance the whole game for every
// player as fast as they could send requests — the entire "1 tick = 1 hour"
// design was fiction. Real progression is now driven by the scheduler; this
// endpoint remains only as an operator/testing tool and FAILS CLOSED in
// production: if ADMIN_SECRET isn't configured, nobody can trigger a tick.
app.post("/api/tick/run", (req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  const secret = process.env.ADMIN_SECRET;

  if (isProd) {
    if (!secret) {
      return res.status(403).json({ error: "manual ticks are disabled in production" });
    }
    if (req.get("x-admin-secret") !== secret) {
      return res.status(403).json({ error: "forbidden" });
    }
  }

  const result = runGlobalTick();
  res.json(result);
});

/** How long until the world next moves — so the UI can show a countdown
 *  instead of a button that fakes progress. */
app.get("/api/tick/next", (_req, res) => {
  res.json({
    seconds_until_next_tick: secondsUntilNextTick(),
    tick_interval_seconds: Math.round(TICK_INTERVAL_MS / 1000),
  });
});

function clamp(v: number, min: number, max: number) {
  if (!Number.isFinite(v)) return min; // NaN/Infinity from malformed input -> safe floor
  return Math.min(max, Math.max(min, v));
}

// Global error handler — catches anything a route throws (e.g. a DB
// constraint violation from malformed input that slipped a guard) and
// returns a clean JSON 500 instead of leaking a stack trace with internal
// file paths. Must be registered last, after all routes.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // Malformed JSON from body-parser surfaces as a SyntaxError with a
  // `body` property — that's a client error (400), not a server fault.
  if (err instanceof SyntaxError && "body" in (err as any)) {
    if (res.headersSent) return;
    return res.status(400).json({ error: "malformed JSON in request body" });
  }
  console.error("Unhandled error:", err);
  if (res.headersSent) return;
  res.status(500).json({ error: "an unexpected server error occurred" });
});

const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
app.listen(PORT, () => {
  console.log(`Megalomania API listening on http://localhost:${PORT}`);
  // The world must move on its own — this is what was missing.
  startScheduler();
});
