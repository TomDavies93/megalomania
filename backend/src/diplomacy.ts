// diplomacy.ts
// Implements the Diplomacy section of the recovered guide: Allies/Enemies
// lists, messaging, and the four Group types. Per your decisions: a country
// may LEAD only one group of each type (enforced by a UNIQUE constraint in
// the schema), but can be a MEMBER of any number of groups.

import { db } from "./db.js";
import { sameWorld } from "./worlds.js";

export type GroupType = "trade" | "bank" | "military" | "space";

// GDD §6 FAQ note: Bank Groups unlock in Iron Age, Space Groups in Space Age.
const GROUP_TYPE_MIN_AGE: Record<GroupType, string | null> = {
  trade: null,
  military: null,
  bank: "iron",
  space: "space",
};

const AGE_ORDER = ["stone", "bronze", "iron", "medieval", "renaissance", "industrial", "modern", "space"];

function ageIndex(age: string) {
  return AGE_ORDER.indexOf(age);
}

// --- Relations (Allies/Enemies) ---

export function setRelation(
  countryId: number,
  relatedCountryId: number,
  relationType: "ally" | "enemy"
): { ok: boolean; error?: string } {
  if (countryId === relatedCountryId) return { ok: false, error: "cannot set a relation with yourself" };

  const target = db.prepare("SELECT id FROM countries WHERE id = ?").get(relatedCountryId);
  if (!target) return { ok: false, error: "country not found" };

  // Item 1: diplomacy is per-world.
  if (!sameWorld(countryId, relatedCountryId)) {
    return { ok: false, error: "that country is on another world" };
  }

  db.prepare(
    `INSERT INTO country_relations (country_id, related_country_id, relation_type)
     VALUES (?, ?, ?)
     ON CONFLICT(country_id, related_country_id) DO UPDATE SET relation_type = excluded.relation_type`
  ).run(countryId, relatedCountryId, relationType);
  return { ok: true };
}

export function removeRelation(countryId: number, relatedCountryId: number) {
  db.prepare(
    "DELETE FROM country_relations WHERE country_id = ? AND related_country_id = ?"
  ).run(countryId, relatedCountryId);
}

export function getRelations(countryId: number) {
  return db
    .prepare(
      `SELECT cr.relation_type, c.id, c.country_name
       FROM country_relations cr JOIN countries c ON c.id = cr.related_country_id
       WHERE cr.country_id = ?`
    )
    .all(countryId) as unknown as { relation_type: string; id: number; country_name: string }[];
}

// --- Messaging ---

export function sendMessage(fromCountryId: number, toCountryId: number, body: string) {
  if (!body || body.trim().length === 0) return { ok: false, error: "message body is required" };
  db.prepare(
    "INSERT INTO messages (from_country_id, to_country_id, body) VALUES (?, ?, ?)"
  ).run(fromCountryId, toCountryId, body.trim());
  return { ok: true };
}

export function getInbox(countryId: number) {
  return db
    .prepare(
      `SELECT m.id, m.body, m.sent_at, m.read_at, c.id as from_id, c.country_name as from_name
       FROM messages m JOIN countries c ON c.id = m.from_country_id
       WHERE m.to_country_id = ?
       ORDER BY m.sent_at DESC`
    )
    .all(countryId);
}

export function markMessageRead(messageId: number) {
  db.prepare("UPDATE messages SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL").run(
    messageId
  );
}

// --- Groups ---

export interface GroupSummary {
  id: number;
  group_type: GroupType;
  name: string;
  leader_country_id: number;
  leader_name: string;
  member_count: number;
}

export function createGroup(
  leaderCountryId: number,
  groupType: GroupType,
  name: string
): { ok: boolean; error?: string; groupId?: number } {
  if (!name || name.trim().length === 0) return { ok: false, error: "group name is required" };

  const minAge = GROUP_TYPE_MIN_AGE[groupType];
  if (minAge) {
    const country = db
      .prepare("SELECT current_age FROM countries WHERE id = ?")
      .get(leaderCountryId) as { current_age: string } | undefined;
    if (!country || ageIndex(country.current_age) < ageIndex(minAge)) {
      return { ok: false, error: `${groupType} groups unlock in the ${minAge} age` };
    }
  }

  const existing = db
    .prepare("SELECT id FROM groups WHERE leader_country_id = ? AND group_type = ?")
    .get(leaderCountryId, groupType);
  if (existing) return { ok: false, error: `you already lead a ${groupType} group` };

  const result = db
    .prepare("INSERT INTO groups (group_type, name, leader_country_id) VALUES (?, ?, ?)")
    .run(groupType, name.trim(), leaderCountryId);

  // leader is automatically a member
  db.prepare("INSERT INTO group_members (group_id, country_id) VALUES (?, ?)").run(
    result.lastInsertRowid,
    leaderCountryId
  );

  return { ok: true, groupId: Number(result.lastInsertRowid) };
}

export function joinGroup(groupId: number, countryId: number): { ok: boolean; error?: string } {
  // Item 1: groups are per-world — you can't ally with another world.
  const leader = db
    .prepare("SELECT leader_country_id FROM groups WHERE id = ?")
    .get(groupId) as { leader_country_id: number } | undefined;
  if (leader && !sameWorld(leader.leader_country_id, countryId)) {
    return { ok: false, error: "that group is on another world" };
  }
  const existing = db
    .prepare("SELECT id FROM group_members WHERE group_id = ? AND country_id = ?")
    .get(groupId, countryId);
  if (existing) return { ok: false, error: "already a member" };

  db.prepare("INSERT INTO group_members (group_id, country_id) VALUES (?, ?)").run(
    groupId,
    countryId
  );
  return { ok: true };
}

export function leaveGroup(groupId: number, countryId: number) {
  const group = db.prepare("SELECT leader_country_id FROM groups WHERE id = ?").get(groupId) as
    | { leader_country_id: number }
    | undefined;
  if (group?.leader_country_id === countryId) {
    return { ok: false, error: "the leader cannot leave their own group — disband instead" };
  }
  db.prepare("DELETE FROM group_members WHERE group_id = ? AND country_id = ?").run(
    groupId,
    countryId
  );
  return { ok: true };
}

export function listGroups(groupType?: GroupType): GroupSummary[] {
  const where = groupType ? "WHERE g.group_type = ?" : "";
  const params = groupType ? [groupType] : [];
  return db
    .prepare(
      `SELECT g.id, g.group_type, g.name, g.leader_country_id, c.country_name as leader_name,
              (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) as member_count
       FROM groups g JOIN countries c ON c.id = g.leader_country_id
       ${where}
       ORDER BY member_count DESC`
    )
    .all(...params) as unknown as GroupSummary[];
}

export function getCountryGroups(countryId: number): GroupSummary[] {
  return db
    .prepare(
      `SELECT g.id, g.group_type, g.name, g.leader_country_id, c.country_name as leader_name,
              (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id = g.id) as member_count
       FROM group_members gm JOIN groups g ON g.id = gm.group_id
       JOIN countries c ON c.id = g.leader_country_id
       WHERE gm.country_id = ?`
    )
    .all(countryId) as unknown as GroupSummary[];
}

// --- Group benefits (item 18) -------------------------------------------
// Group membership now confers a real, stacking-capped bonus so that
// founding/joining groups actually matters:
//   trade   -> reduced market trading fees
//   bank    -> ability to borrow (already gated elsewhere) + interest relief
//   military-> defensive strength bonus
//   space   -> research output bonus
// Bonuses scale slightly with group size (bigger alliances are stronger),
// capped so they never dominate.

export interface GroupBenefits {
  trade_fee_discount_pct: number; // % off market fees
  military_defence_bonus_pct: number; // % added to defensive strength
  research_bonus_pct: number; // % added to research output
  in_bank_group: boolean;
  descriptions: string[];
}

export function getGroupBenefits(countryId: number): GroupBenefits {
  // Scale by DISTINCT OWNERS, not raw member count. A player may run several
  // countries (a deliberate feature), and counting rows let one user pad their
  // own group with their own alts to reach the maximum bonus with no real
  // allies. Counting owners keeps "bigger alliances are stronger" honest.
  const groups = db
    .prepare(
      `SELECT g.group_type,
              (SELECT COUNT(DISTINCT c.owner_user_id)
                 FROM group_members gm2 JOIN countries c ON c.id = gm2.country_id
                WHERE gm2.group_id = g.id) as member_count
       FROM group_members gm JOIN groups g ON g.id = gm.group_id
       WHERE gm.country_id = ?`
    )
    .all(countryId) as unknown as { group_type: GroupType; member_count: number }[];

  const benefits: GroupBenefits = {
    trade_fee_discount_pct: 0,
    military_defence_bonus_pct: 0,
    research_bonus_pct: 0,
    in_bank_group: false,
    descriptions: [],
  };

  for (const g of groups) {
    // size factor: +1 per extra member beyond the leader, capped.
    const sizeFactor = Math.min(5, Math.max(1, g.member_count));
    switch (g.group_type) {
      case "trade": {
        const v = Math.min(15, 3 * sizeFactor);
        benefits.trade_fee_discount_pct = Math.max(benefits.trade_fee_discount_pct, v);
        benefits.descriptions.push(`Trade group: ${v}% off market fees`);
        break;
      }
      case "military": {
        const v = Math.min(20, 4 * sizeFactor);
        benefits.military_defence_bonus_pct = Math.max(benefits.military_defence_bonus_pct, v);
        benefits.descriptions.push(`Military group: +${v}% defensive strength`);
        break;
      }
      case "space": {
        const v = Math.min(20, 4 * sizeFactor);
        benefits.research_bonus_pct = Math.max(benefits.research_bonus_pct, v);
        benefits.descriptions.push(`Space coalition: +${v}% research output`);
        break;
      }
      case "bank": {
        benefits.in_bank_group = true;
        benefits.descriptions.push("Bank group: able to borrow from the group treasury");
        break;
      }
    }
  }

  return benefits;
}

/** Human-readable description of what each group type does, for the UI. */
export function getGroupTypeInfo() {
  return [
    { type: "trade", benefit: "Reduces market trading fees for all members (scales with size)." },
    { type: "bank", benefit: "Lets members borrow money via loans. Unlocks in the iron age." },
    { type: "military", benefit: "Boosts every member's defensive strength (scales with size)." },
    { type: "space", benefit: "Boosts every member's research output. Unlocks in the space age." },
  ];
}
