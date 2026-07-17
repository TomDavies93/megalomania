// NewsPanel.tsx
// GDD §4 (M.I.N. — Megalomania Interactive News). Player submissions sit
// pending until approved; only the approved feed is shown here since the
// moderation queue itself is an admin concern outside this player-facing
// panel (see REVIEW.md re: no real admin-auth in this build yet).

import { useEffect, useState } from "react";
import type { Country } from "./api";
import { getNews, submitNews } from "./api";

export function NewsPanel({ country, refreshKey }: { country: Country; refreshKey: number }) {
  const [news, setNews] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    setNews(await getNews());
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function handleSubmit() {
    if (!title.trim() || !body.trim()) return;
    const r = await submitNews(country.id, title, body);
    setNotice(r.ok ? "Posted!" : r.error ?? "Failed");
    setTitle("");
    setBody("");
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-4">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">
        M.I.N. — Megalomania Interactive News
      </h2>

      <ul className="space-y-2 max-h-48 overflow-y-auto">
        {news.map((n) => (
          <li key={n.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
            <div className="font-medium">{n.title}</div>
            <div className="text-[var(--text-muted)]">{n.body}</div>
            {n.author_name && <div className="text-[var(--accent-primary)] mt-1">— {n.author_name}</div>}
          </li>
        ))}
        {news.length === 0 && <li className="text-xs text-[var(--text-muted)]">No news yet.</li>}
      </ul>

      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Post a Message
        </h3>
        <p className="text-[11px] text-[var(--text-muted)] mb-2">
          Posts appear instantly. No links, emails, spam or profanity, please.
        </p>
        <div className="space-y-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            className="w-full bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Body"
            rows={2}
            className="w-full bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <button
            onClick={handleSubmit}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Submit
          </button>
        </div>
        {notice && <p className="text-xs text-[var(--text-muted)] mt-2">{notice}</p>}
      </div>
    </section>
  );
}
