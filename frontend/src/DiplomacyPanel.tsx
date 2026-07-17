// DiplomacyPanel.tsx
// GDD diplomacy section: allies/enemies, messaging, and the four group
// types. Kept in one panel with three sub-sections since together they're
// still lighter than Military/Research individually.

import { useEffect, useState } from "react";
import type { Country, RelationEntry, MessageEntry, GroupSummary } from "./api";
import {
  getRelations,
  setRelation,
  removeRelation,
  getInbox,
  sendCountryMessage,
  getAllGroups,
  getCountryGroups,
  getGroupBenefits,
  createGroup,
  joinGroup,
  listCountries,
} from "./api";

const GROUP_TYPES = ["trade", "bank", "military", "space"] as const;

export function DiplomacyPanel({ country, refreshKey }: { country: Country; refreshKey: number }) {
  const [relations, setRelations] = useState<RelationEntry[]>([]);
  const [inbox, setInbox] = useState<MessageEntry[]>([]);
  const [allCountries, setAllCountries] = useState<{ id: number; country_name: string }[]>([]);
  const [myGroups, setMyGroups] = useState<GroupSummary[]>([]);
  const [browseGroups, setBrowseGroups] = useState<GroupSummary[]>([]);
  const [browseType, setBrowseType] = useState<(typeof GROUP_TYPES)[number]>("trade");
  const [groupBenefits, setGroupBenefits] = useState<any>(null);

  const [messageTarget, setMessageTarget] = useState<number | null>(null);
  const [messageBody, setMessageBody] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupType, setNewGroupType] = useState<(typeof GROUP_TYPES)[number]>("trade");
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [rel, msgs, countries, mine, browse] = await Promise.all([
      getRelations(country.id),
      getInbox(country.id),
      listCountries(),
      getCountryGroups(country.id),
      getAllGroups(browseType),
    ]);
    setRelations(rel);
    setInbox(msgs);
    setAllCountries(countries.filter((c) => c.id !== country.id));
    setMyGroups(mine);
    setBrowseGroups(browse);
    getGroupBenefits(country.id).then(setGroupBenefits).catch(() => {});
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, browseType, refreshKey]);

  async function handleSendMessage() {
    if (!messageTarget || !messageBody.trim()) return;
    await sendCountryMessage(country.id, messageTarget, messageBody);
    setMessageBody("");
    await refresh();
  }

  async function handleSetRelation(relatedId: number, type: "ally" | "enemy") {
    await setRelation(country.id, relatedId, type);
    await refresh();
  }

  async function handleRemoveRelation(relatedId: number) {
    await removeRelation(country.id, relatedId);
    await refresh();
  }

  async function handleCreateGroup() {
    if (!newGroupName.trim()) return;
    const result = await createGroup(country.id, newGroupType, newGroupName);
    setNotice(result.ok ? `Founded "${newGroupName}"!` : result.error ?? "Something went wrong");
    setNewGroupName("");
    await refresh();
  }

  async function handleJoinGroup(groupId: number) {
    const result = await joinGroup(groupId, country.id);
    setNotice(result.ok ? "Joined!" : result.error ?? "Something went wrong");
    await refresh();
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Diplomacy</h2>

      {/* Allies / Enemies */}
      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Allies &amp; Enemies
        </h3>
        <div className="flex flex-wrap gap-2 mb-3">
          {relations.map((r) => (
            <span
              key={r.id}
              className={`text-xs px-3 py-1 rounded-full flex items-center gap-2 ${
                r.relation_type === "ally"
                  ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                  : "bg-[var(--accent-secondary)]/20 text-[var(--accent-secondary)]"
              }`}
            >
              {r.country_name} ({r.relation_type})
              <button onClick={() => handleRemoveRelation(r.id)} className="opacity-60 hover:opacity-100">
                ×
              </button>
            </span>
          ))}
          {relations.length === 0 && (
            <span className="text-xs text-[var(--text-muted)]">No relations set yet.</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center text-xs">
          {allCountries.map((c) => (
            <div key={c.id} className="flex items-center gap-1 bg-black/10 rounded-full px-2 py-1">
              <span>{c.country_name}</span>
              <button
                onClick={() => handleSetRelation(c.id, "ally")}
                className="text-[var(--accent-primary)] hover:underline"
              >
                Ally
              </button>
              <button
                onClick={() => handleSetRelation(c.id, "enemy")}
                className="text-[var(--accent-secondary)] hover:underline"
              >
                Enemy
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Messages</h3>
        <div className="flex gap-2 mb-3">
          <select
            value={messageTarget ?? ""}
            onChange={(e) => setMessageTarget(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">Send to…</option>
            {allCountries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.country_name}
              </option>
            ))}
          </select>
          <input
            value={messageBody}
            onChange={(e) => setMessageBody(e.target.value)}
            placeholder="Message body"
            className="flex-1 bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <button
            onClick={handleSendMessage}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Send
          </button>
        </div>
        <ul className="space-y-1 max-h-40 overflow-y-auto">
          {inbox.map((m) => (
            <li key={m.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
              <span className="text-[var(--accent-primary)]">{m.from_name}:</span> {m.body}
            </li>
          ))}
          {inbox.length === 0 && (
            <li className="text-xs text-[var(--text-muted)]">No messages yet.</li>
          )}
        </ul>
      </div>

      {/* Groups */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Groups — you may lead one of each type, join any number
        </h3>

        {myGroups.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {myGroups.map((g) => (
              <span key={g.id} className="text-xs px-3 py-1 rounded-full bg-black/20 capitalize">
                {g.name} ({g.group_type}
                {g.leader_country_id === country.id ? ", leading" : ""}) — {g.member_count} members
              </span>
            ))}
          </div>
        )}

        {groupBenefits && groupBenefits.descriptions.length > 0 && (
          <div className="mb-3 rounded-xl bg-[var(--accent-secondary)]/10 border border-[var(--accent-secondary)]/20 px-3 py-2">
            <div className="text-[11px] uppercase tracking-wide text-[var(--text-muted)] mb-1">
              Active group benefits
            </div>
            <ul className="space-y-0.5">
              {groupBenefits.descriptions.map((d: string, i: number) => (
                <li key={i} className="text-xs text-[var(--text-primary)]">
                  • {d}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-2 mb-3">
          <select
            value={newGroupType}
            onChange={(e) => setNewGroupType(e.target.value as (typeof GROUP_TYPES)[number])}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs capitalize"
          >
            {GROUP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Found a new group…"
            className="flex-1 bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <button
            onClick={handleCreateGroup}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Found
          </button>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] mb-3">
          {newGroupType === "trade" && "Trade groups reduce market fees for all members."}
          {newGroupType === "bank" && "Bank groups let members borrow money via loans (iron age+)."}
          {newGroupType === "military" && "Military groups boost every member's defensive strength."}
          {newGroupType === "space" && "Space coalitions boost every member's research output (space age)."}
        </p>
        <div className="flex gap-2 mb-2 text-xs">
          <span className="text-[var(--text-muted)]">Browse:</span>
          {GROUP_TYPES.map((t) => (
            <button
              key={t}
              onClick={() => setBrowseType(t)}
              className={`capitalize ${browseType === t ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"}`}
            >
              {t}
            </button>
          ))}
        </div>
        <ul className="space-y-1">
          {browseGroups.map((g) => (
            <li key={g.id} className="text-xs flex justify-between items-center bg-black/10 rounded-lg px-3 py-2">
              <span>
                {g.name} — led by {g.leader_name} · {g.member_count} members
              </span>
              <button
                onClick={() => handleJoinGroup(g.id)}
                className="text-[var(--accent-primary)] hover:underline"
              >
                Join
              </button>
            </li>
          ))}
          {browseGroups.length === 0 && (
            <li className="text-xs text-[var(--text-muted)]">No {browseType} groups yet.</li>
          )}
        </ul>

        {notice && <p className="text-xs text-[var(--text-muted)] mt-2">{notice}</p>}
      </div>
    </section>
  );
}
