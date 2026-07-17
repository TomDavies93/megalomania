// api.ts
export interface Country {
  id: number;
  /** Item 1: which world this country lives on. */
  world_id?: number | null;
  country_name: string;
  capital_city_name: string;
  current_age: string;
  money: number;
  land: number;
  gold_reserve: number;
  wood_reserve: number;
  food_reserve: number;
  population: number;
  approval_rating: number;
  tax_rate_pct: number;
  farmland_ratio_pct: number;
  health_spend_pct: number;
  education_spend_pct: number;
  origin: string;
  community_points: number;
}

export interface TickLogEntry {
  tick_number: number;
  deltas: Record<string, number>;
  events: string[];
  created_at: string;
}

export interface ResearchEntry {
  key: string;
  display_name: string;
  category: string;
  age_tier: string;
  cost_research_points: number;
  status: "locked" | "available" | "in_progress" | "completed";
  progress_points: number;
  prerequisite_keys: string[];
  effect_json: Record<string, number>;
}

export interface UnitRosterEntry {
  key: string;
  display_name: string;
  role: string;
  attack_stat: number;
  defence_stat: number;
  health_stat: number;
  speed_stat: number;
  cost_money: number;
  unlocked: boolean;
  owned_count: number;
}

export interface AttackTarget {
  id: number;
  country_name: string;
  power_score: number;
  origin: string;
}

export interface BattleResult {
  ok: boolean;
  error?: string;
  combatRatio?: number;
  landCaptured?: number;
  reportText?: string;
}

export interface RelationEntry {
  relation_type: "ally" | "enemy";
  id: number;
  country_name: string;
}

export interface MessageEntry {
  id: number;
  body: string;
  sent_at: string;
  read_at: string | null;
  from_id: number;
  from_name: string;
}

export interface GroupSummary {
  id: number;
  group_type: "trade" | "bank" | "military" | "space";
  name: string;
  leader_country_id: number;
  leader_name: string;
  member_count: number;
}

export interface MarketOrder {
  id: number;
  resource: string;
  quantity_remaining: number;
  price_per_unit: number;
  created_at: string;
  seller_id: number;
  seller_name: string;
}

export interface TransactionEntry {
  id: number;
  transaction_type: string;
  resource_or_currency: string;
  amount: number;
  occurred_at: string;
  notes: string | null;
  counterparty_name: string | null;
}

export interface MineSummary {
  resource: string;
  tier: number;
  capacity_per_tick: number;
  deposit_remaining: number;
  deposit_max: number;
  upgrade_cost: number;
}

export interface JobBreakdown {
  key: string;
  display_name: string;
  base_income: number;
  unlocked: boolean;
  workers: number;
  share_pct: number;
  wage: number;
}

export interface LoanEntry {
  id: number;
  principal: number;
  interest_rate_pct: number;
  remaining_balance: number;
  status: string;
  issued_at: string;
  group_name: string;
}

export interface SpyReportEntry {
  id: number;
  target_country_id: number;
  target_name: string;
  revealed_data_json: string;
  created_at: string;
}

export interface ShipEntry {
  id: number;
  name: string;
  ship_class: string;
  propulsion: string;
  fuel_current: number;
  fuel_capacity: number;
  cargo_capacity: number;
  galaxy_x: number | null;
  galaxy_y: number | null;
  status: string;
}

export interface CelestialBody {
  id: number;
  body_type: string;
  galaxy_x: number;
  galaxy_y: number;
  discovered_by_country_id: number | null;
  is_public: number;
}

const BASE = (import.meta.env.VITE_API_BASE ?? "") + "/api";

// --- Auth token storage ---
// Kept simple: the token lives in localStorage so it survives a page
// refresh, and every API call goes through authFetch below, which attaches
// it automatically. There's no token refresh/rotation in this build — see
// REVIEW.md.
let authToken: string | null = localStorage.getItem("megalomania_token");

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) localStorage.setItem("megalomania_token", token);
  else localStorage.removeItem("megalomania_token");
}

export function getAuthToken(): string | null {
  return authToken;
}

async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  return fetch(url, { ...options, headers });
}

/**
 * For list endpoints: always resolves to an array. If the response isn't
 * OK or isn't an array (e.g. an {error} object after a token expiry or a
 * 500), returns [] so the caller's `.map` can never crash the UI. This is
 * the safety net that keeps a transient API failure from white-screening
 * the whole dashboard.
 */
async function fetchJsonArray<T>(url: string, options: RequestInit = {}): Promise<T[]> {
  try {
    const res = await authFetch(url, options);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// --- Auth ---
export interface AuthUser {
  id: number;
  email: string;
  display_name: string;
}

export async function signup(
  email: string,
  password: string,
  displayName: string
): Promise<{ ok: boolean; error?: string; token?: string; user?: AuthUser }> {
  const res = await fetch(`${BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, display_name: displayName }),
  });
  const data = await res.json();
  return res.ok ? { ok: true, ...data } : { ok: false, error: data.error };
}

export async function login(
  email: string,
  password: string
): Promise<{ ok: boolean; error?: string; token?: string; user?: AuthUser }> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  return res.ok ? { ok: true, ...data } : { ok: false, error: data.error };
}

export async function getMe(): Promise<AuthUser | null> {
  const res = await authFetch(`${BASE}/auth/me`);
  if (!res.ok) return null;
  return res.json();
}

export async function getMyCountries(): Promise<
  Pick<Country, "id" | "country_name" | "capital_city_name" | "origin">[]
> {
  return fetchJsonArray<Pick<Country, "id" | "country_name" | "capital_city_name" | "origin">>(
    `${BASE}/me/countries`
  );
}

export async function listCountries(): Promise<Pick<Country, "id" | "country_name" | "capital_city_name" | "origin">[]> {
  return fetchJsonArray<Pick<Country, "id" | "country_name" | "capital_city_name" | "origin">>(`${BASE}/countries`);
}

export async function createCountry(
  countryName: string,
  capitalCityName: string,
  worldId?: number
): Promise<any> {
  const res = await authFetch(`${BASE}/countries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      country_name: countryName,
      capital_city_name: capitalCityName,
      world_id: worldId,
    }),
  });
  return res.json();
}

export async function getCountry(id: number): Promise<Country> {
  const res = await authFetch(`${BASE}/countries/${id}`);
  return res.json();
}

export async function updateSettings(
  id: number,
  settings: Partial<Pick<Country, "tax_rate_pct" | "farmland_ratio_pct" | "health_spend_pct" | "education_spend_pct">>
): Promise<Country> {
  const res = await authFetch(`${BASE}/countries/${id}/settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  });
  return res.json();
}

export async function getTicks(id: number): Promise<TickLogEntry[]> {
  return fetchJsonArray<TickLogEntry>(`${BASE}/countries/${id}/ticks`);
}

export async function runTick(): Promise<{ tickNumber: number }> {
  const res = await authFetch(`${BASE}/tick/run`, { method: "POST" });
  return res.json();
}

export async function getResearch(countryId: number): Promise<ResearchEntry[]> {
  return fetchJsonArray<ResearchEntry>(`${BASE}/countries/${countryId}/research`);
}

export async function startResearch(countryId: number, key: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/research/${key}/start`, { method: "POST" });
  return res.json();
}

export async function getUnits(countryId: number): Promise<UnitRosterEntry[]> {
  return fetchJsonArray<UnitRosterEntry>(`${BASE}/countries/${countryId}/units`);
}

export async function buyUnits(countryId: number, key: string, quantity: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/units/${key}/buy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  return res.json();
}

export async function getAttackTargets(countryId: number): Promise<AttackTarget[]> {
  return fetchJsonArray<AttackTarget>(`${BASE}/countries/${countryId}/targets`);
}

export async function launchAttack(countryId: number, targetId: number): Promise<BattleResult> {
  const res = await authFetch(`${BASE}/countries/${countryId}/attack/${targetId}`, { method: "POST" });
  return res.json();
}

export async function launchWmd(countryId: number, targetId: number, unitKey: string): Promise<BattleResult> {
  const res = await authFetch(`${BASE}/countries/${countryId}/wmd/${targetId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unit_key: unitKey }),
  });
  return res.json();
}

export async function getRelations(countryId: number): Promise<RelationEntry[]> {
  return fetchJsonArray<RelationEntry>(`${BASE}/countries/${countryId}/relations`);
}

export async function setRelation(
  countryId: number,
  relatedCountryId: number,
  relationType: "ally" | "enemy"
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/relations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ related_country_id: relatedCountryId, relation_type: relationType }),
  });
  return res.json();
}

export async function removeRelation(countryId: number, relatedCountryId: number): Promise<{ ok: boolean }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/relations/${relatedCountryId}`, {
    method: "DELETE",
  });
  return res.json();
}

export async function getInbox(countryId: number): Promise<MessageEntry[]> {
  return fetchJsonArray<MessageEntry>(`${BASE}/countries/${countryId}/messages`);
}

export async function sendCountryMessage(
  countryId: number,
  toCountryId: number,
  body: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to_country_id: toCountryId, body }),
  });
  return res.json();
}

export async function getAllGroups(groupType?: string): Promise<GroupSummary[]> {
  const url = groupType ? `${BASE}/groups?type=${groupType}` : `${BASE}/groups`;
  return fetchJsonArray<GroupSummary>(url);
}

export async function getCountryGroups(countryId: number): Promise<GroupSummary[]> {
  return fetchJsonArray<GroupSummary>(`${BASE}/countries/${countryId}/groups`);
}

export async function getGroupBenefits(countryId: number): Promise<{ trade_fee_discount_pct: number; military_defence_bonus_pct: number; research_bonus_pct: number; in_bank_group: boolean; descriptions: string[] }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/group-benefits`);
  return res.json();
}

export async function createGroup(
  leaderCountryId: number,
  groupType: string,
  name: string
): Promise<{ ok: boolean; error?: string; groupId?: number }> {
  const res = await authFetch(`${BASE}/groups`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ leader_country_id: leaderCountryId, group_type: groupType, name }),
  });
  return res.json();
}

export async function joinGroup(groupId: number, countryId: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/groups/${groupId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId }),
  });
  return res.json();
}

export async function getGoldPrice(): Promise<{ price: number }> {
  try {
    const res = await authFetch(`${BASE}/market/gold-price`);
    if (!res.ok) return { price: 0 };
    return await res.json();
  } catch {
    return { price: 0 };
  }
}

export async function buyGold(countryId: number, quantity: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/gold/buy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  return res.json();
}

export async function sellGold(countryId: number, quantity: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/gold/sell`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  return res.json();
}

export async function getMarketOrders(resource?: string): Promise<MarketOrder[]> {
  const url = resource ? `${BASE}/market/orders?resource=${resource}` : `${BASE}/market/orders`;
  return fetchJsonArray<MarketOrder>(url);
}

export async function postSellOrder(
  countryId: number,
  resource: string,
  quantity: number,
  pricePerUnit: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/market/sell`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resource, quantity, price_per_unit: pricePerUnit }),
  });
  return res.json();
}

export async function buyFromOrder(
  orderId: number,
  buyerCountryId: number,
  quantity: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/market/orders/${orderId}/buy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ buyer_country_id: buyerCountryId, quantity }),
  });
  return res.json();
}

export async function cancelOrder(
  orderId: number,
  countryId: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/market/orders/${orderId}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId }),
  });
  return res.json();
}

export async function transferResource(
  countryId: number,
  toCountryId: number,
  resource: string,
  amount: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to_country_id: toCountryId, resource, amount }),
  });
  return res.json();
}

export async function getTransactions(countryId: number): Promise<TransactionEntry[]> {
  return fetchJsonArray<TransactionEntry>(`${BASE}/countries/${countryId}/transactions`);
}

// --- Mining ---
export async function getMines(countryId: number): Promise<MineSummary[]> {
  return fetchJsonArray<MineSummary>(`${BASE}/countries/${countryId}/mines`);
}

export async function buildMine(countryId: number, resource: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/mines/${resource}/build`, { method: "POST" });
  return res.json();
}

// --- Jobs ---
export async function getJobs(countryId: number): Promise<JobBreakdown[]> {
  return fetchJsonArray<JobBreakdown>(`${BASE}/countries/${countryId}/jobs`);
}

// --- Bank loans ---
export async function getLoans(countryId: number): Promise<LoanEntry[]> {
  return fetchJsonArray<LoanEntry>(`${BASE}/countries/${countryId}/loans`);
}

export async function requestLoan(
  lenderGroupId: number,
  borrowerCountryId: number,
  principal: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/loans`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      lender_group_id: lenderGroupId,
      borrower_country_id: borrowerCountryId,
      principal,
    }),
  });
  return res.json();
}

export async function getCreditLimit(countryId: number): Promise<{ max_loan: number; interest_rate_pct: number }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/credit-limit`);
  return res.json();
}

export async function repayLoan(loanId: number, amount: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/loans/${loanId}/repay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount }),
  });
  return res.json();
}

// --- Intelligence ---
export async function getIntelligenceUnlocked(countryId: number): Promise<{ unlocked: boolean }> {
  try {
    const res = await authFetch(`${BASE}/countries/${countryId}/intelligence/unlocked`);
    if (!res.ok) return { unlocked: false };
    return await res.json();
  } catch {
    return { unlocked: false };
  }
}

export async function spyOnCountry(countryId: number, targetId: number): Promise<{ ok: boolean; error?: string; report?: any }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/intelligence/spy/${targetId}`, { method: "POST" });
  return res.json();
}

export async function getSpyReports(countryId: number): Promise<SpyReportEntry[]> {
  return fetchJsonArray<SpyReportEntry>(`${BASE}/countries/${countryId}/intelligence/reports`);
}

export async function launchMission(countryId: number, targetId: number, missionType: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/intelligence/missions/${targetId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mission_type: missionType }),
  });
  return res.json();
}

// --- Space ---
export async function getPropulsionData(): Promise<Record<string, { speed: number; fuel_efficiency: number; cargo: number; base_cost: number }>> {
  const res = await authFetch(`${BASE}/space/propulsion`);
  return res.json();
}

export async function buildShip(countryId: number, name: string, shipClass: string, propulsion: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/ships`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, ship_class: shipClass, propulsion }),
  });
  return res.json();
}

export async function getShips(countryId: number): Promise<ShipEntry[]> {
  return fetchJsonArray<ShipEntry>(`${BASE}/countries/${countryId}/ships`);
}

export async function loadShipFuel(shipId: number, countryId: number, amount: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/ships/${shipId}/fuel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId, amount }),
  });
  return res.json();
}

export async function moveShip(shipId: number, countryId: number, destX: number, destY: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/ships/${shipId}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId, dest_x: destX, dest_y: destY }),
  });
  return res.json();
}

export async function searchGalaxy(countryId: number, centerX: number, centerY: number, radius: number): Promise<{ ok: boolean; error?: string; discovered?: any[] }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ center_x: centerX, center_y: centerY, radius }),
  });
  return res.json();
}

export async function getKnownBodies(countryId: number): Promise<CelestialBody[]> {
  return fetchJsonArray<CelestialBody>(`${BASE}/countries/${countryId}/known-bodies`);
}

export async function foundColony(
  countryId: number,
  shipId: number,
  bodyId: number,
  colonyName: string,
  seedResearchKeys: string[]
): Promise<{ ok: boolean; error?: string; colonyCountryId?: number }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/colonies`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ship_id: shipId, body_id: bodyId, colony_name: colonyName, seed_research_keys: seedResearchKeys }),
  });
  return res.json();
}

export async function getColonies(countryId: number): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/countries/${countryId}/colonies`);
}

// --- Cities & Monuments ---
export async function getCities(countryId: number): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/countries/${countryId}/cities`);
}

export async function buildCity(countryId: number, name: string, hasHarbourPort: boolean): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/cities`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, has_harbour_port: hasHarbourPort }),
  });
  return res.json();
}

export async function repairCity(cityId: number, countryId: number, amount: number): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/cities/${cityId}/repair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId, amount }),
  });
  return res.json();
}

export async function getMonuments(countryId: number): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/countries/${countryId}/monuments`);
}

export async function getMonumentSizes(countryId: number, cityId?: number): Promise<any[]> {
  const q = cityId ? `?city_id=${cityId}` : "";
  return fetchJsonArray<any>(`${BASE}/countries/${countryId}/monument-sizes${q}`);
}

export async function buildMonument(cityId: number, countryId: number, name: string, size = "small"): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/cities/${cityId}/monuments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId, name, size }),
  });
  return res.json();
}

// --- World / Meta ---
export async function getWorldCountries(sort = "land", worldId?: number): Promise<any[]> {
  const w = worldId !== undefined ? `&world_id=${worldId}` : "";
  return fetchJsonArray<any>(`${BASE}/world/countries?sort=${sort}${w}`);
}

export async function getWorldGroups(): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/world/groups`);
}

export async function getWorldRecords(worldId?: number): Promise<any> {
  const w = worldId !== undefined ? `?world_id=${worldId}` : "";
  const res = await authFetch(`${BASE}/world/records${w}`);
  return res.json();
}

export async function getWorldWars(): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/world/wars`);
}

export async function getWorldHistory(): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/world/history`);
}

export async function getWorldTotals(worldId?: number): Promise<{ total_population: number; total_land: number; total_countries: number; total_military_power: number }> {
  const w = worldId !== undefined ? `?world_id=${worldId}` : "";
  const res = await authFetch(`${BASE}/world/totals${w}`);
  return res.json();
}

// --- M.I.N. News ---
export async function getNews(): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/news`);
}

export async function submitNews(countryId: number, title: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/news`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  });
  return res.json();
}

export async function getPendingNews(): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/news/pending`);
}

export async function moderateNews(postId: number, approve: boolean): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/news/${postId}/moderate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ approve }),
  });
  return res.json();
}

// --- Community Points ---
export async function claimAdWatchReward(countryId: number): Promise<{ ok: boolean; error?: string; awarded?: number }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/community-points/ad-watch`, { method: "POST" });
  return res.json();
}

export async function getRedemptionOptions(countryId: number): Promise<Record<string, { cost: number; resource: string; amount: number; label: string }>> {
  try {
    const res = await authFetch(`${BASE}/countries/${countryId}/community-points/redemption-options`);
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

export async function redeemCommunityPoints(countryId: number, optionKey: string): Promise<{ ok: boolean; error?: string }> {
  const res = await authFetch(`${BASE}/countries/${countryId}/community-points/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ option_key: optionKey }),
  });
  return res.json();
}

export async function getCommunityPointsHistory(countryId: number): Promise<any[]> {
  return fetchJsonArray<any>(`${BASE}/countries/${countryId}/community-points/history`);
}


// --- Worlds & galaxy (items 1 & 2) ---
export interface WorldEffects {
  food_mult: number;
  wood_mult: number;
  metal_mult: number;
  gold_mult: number;
  uranium_mult: number;
  oil_mult: number;
  research_mult: number;
  description: string;
}

export interface WorldSummary {
  id: number;
  name: string;
  world_type: "green" | "ocean" | "ice";
  status: string;
  created_at: string;
  country_count: number;
  world_day: number;
  effects: WorldEffects;
  is_open: boolean;
}

export async function getWorlds(): Promise<WorldSummary[]> {
  return fetchJsonArray<WorldSummary>(`${BASE}/worlds`);
}

export async function getWorld(id: number): Promise<WorldSummary | null> {
  try {
    const res = await authFetch(`${BASE}/worlds/${id}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function getGalaxy(): Promise<{ galaxy_day: number; open_world_id: number }> {
  const res = await authFetch(`${BASE}/galaxy`);
  return res.json();
}

// --- Item 3: gold packages ---
export interface GoldPackage {
  key: string;
  label: string;
  gold: number;
  bonus_gold: number;
  price_gbp: number;
  blurb: string;
}

export async function getGoldPackages(): Promise<{ packages: GoldPackage[]; payment_provider_configured: boolean }> {
  const res = await authFetch(`${BASE}/gold-packages`);
  return res.json();
}

export async function beginGoldCheckout(countryId: number, packageKey: string): Promise<{ ok?: boolean; error?: string; order_id?: number; checkout_url?: string | null; payment_provider_configured?: boolean }> {
  const res = await authFetch(`${BASE}/gold-purchase/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ country_id: countryId, package_key: packageKey }),
  });
  return res.json();
}


// --- Tick clock ---
export async function getNextTick(): Promise<{ seconds_until_next_tick: number; tick_interval_seconds: number }> {
  const res = await authFetch(`${BASE}/tick/next`);
  return res.json();
}
