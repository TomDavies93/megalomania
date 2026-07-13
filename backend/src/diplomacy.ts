// diplomacy.ts
// Implements the Diplomacy section of the recovered guide: Allies/Enemies
// lists, messaging, and the four Group types. Per your decisions: a country
// may LEAD only one group of each type (enforced by a UNIQUE constraint in
// the schema), but can be a MEMBER of any number of groups.

import { db } from "./db.js";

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
