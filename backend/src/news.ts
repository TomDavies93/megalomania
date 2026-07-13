// news.ts
// Implements the M.I.N. (Megalomania Interactive News) system from GDD §4.
// Player/group posts require approval before appearing; system-generated
// posts (age transitions, etc.) are auto-approved. This slice has no real
// auth/admin-role system, so the moderation endpoints are open — wire them
// behind real admin auth before any public deployment.

import { db } from "./db.js";

export function submitPost(authorCountryId: number, title: string, body: string): { ok: boolean; error?: string } {
  if (!title.trim() || !body.trim()) return { ok: false, error: "title and body are required" };
  db.prepare(
    "INSERT INTO news_posts (author_country_id, title, body, status) VALUES (?, ?, ?, 'pending_review')"
  ).run(authorCountryId, title.trim(), body.trim());
  return { ok: true };
}

/** System-generated posts (age-up, nuclear strikes, etc.) skip the moderation queue. */
export function postSystemNews(title: string, body: string) {
  db.prepare(
    "INSERT INTO news_posts (author_country_id, title, body, status) VALUES (NULL, ?, ?, 'approved')"
  ).run(title, body);
}

export function getApprovedNews(limit = 30) {
  return db
    .prepare(
      `SELECT np.id, np.title, np.body, np.created_at, c.country_name as author_name
       FROM news_posts np LEFT JOIN countries c ON c.id = np.author_country_id
       WHERE np.status = 'approved'
       ORDER BY np.created_at DESC LIMIT ?`
    )
    .all(limit);
}

export function getPendingNews() {
  return db
    .prepare(
      `SELECT np.id, np.title, np.body, np.created_at, c.country_name as author_name
       FROM news_posts np LEFT JOIN countries c ON c.id = np.author_country_id
       WHERE np.status = 'pending_review'
       ORDER BY np.created_at ASC`
    )
    .all();
}

export function moderatePost(postId: number, approve: boolean): { ok: boolean; error?: string } {
  const post = db.prepare("SELECT id FROM news_posts WHERE id = ?").get(postId);
  if (!post) return { ok: false, error: "post not found" };
  db.prepare("UPDATE news_posts SET status = ?, reviewed_at = datetime('now') WHERE id = ?").run(
    approve ? "approved" : "rejected",
    postId
  );
  return { ok: true };
}
