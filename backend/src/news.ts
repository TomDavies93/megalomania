// news.ts
// Implements the M.I.N. (Megalomania Interactive News) system from GDD §4.
// Player/group posts require approval before appearing; system-generated
// posts (age transitions, etc.) are auto-approved. This slice has no real
// auth/admin-role system, so the moderation endpoints are open — wire them
// behind real admin auth before any public deployment.

import { db } from "./db.js";

// Item 20: instead of a staffed approval queue (which had nowhere to go),
// player posts are auto-published if they pass a content filter that blocks
// URLs, email addresses, obvious spam, and profanity.

const URL_PATTERN = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|gg|xyz|ru|info|biz)\b)/i;
const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
// Deliberately conservative and matched as WHOLE words (see containsProfanity).
// Note: bare "dick" is intentionally absent — it's mild, and it wrongly blocks
// "Moby Dick", "Dickens", and anyone actually named Dick. "dickhead" is listed
// explicitly instead.
const PROFANITY = [
  "fuck", "shit", "bitch", "cunt", "asshole", "bastard", "dickhead", "piss",
  "slut", "whore", "nigger", "faggot", "retard",
];

function containsProfanity(text: string): boolean {
  const lower = text.toLowerCase();
  // Whole-word matching with common suffixes only. A leading \b alone was
  // matching "Dickens" and "Moby Dick" as profanity; a trailing \b alone would
  // let "dickhead" through. This does both: the word, optionally one of the
  // usual suffixes, then a boundary.
  return PROFANITY.some((word) =>
    new RegExp(`\\b${word}(?:s|es|ed|ing|er|ers|y|ies|head|heads|bag|bags)?\\b`, "i").test(lower)
  );
}

function isSpam(text: string): boolean {
  // Repeated-character spam ("aaaaaaaa"), or the same short token repeated a lot.
  if (/(.)\1{9,}/.test(text)) return true;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 8) {
    const unique = new Set(words);
    if (unique.size / words.length < 0.3) return true; // <30% unique = spammy
  }
  return false;
}

/** Screen post content; returns an error string if it should be blocked. */
export function screenContent(title: string, body: string): string | null {
  const combined = `${title} ${body}`;
  if (URL_PATTERN.test(combined)) return "Links aren't allowed in posts.";
  if (EMAIL_PATTERN.test(combined)) return "Email addresses aren't allowed in posts.";
  if (containsProfanity(combined)) return "Please keep posts free of profanity.";
  if (isSpam(combined)) return "That looks like spam — try a real message.";
  return null;
}

export function submitPost(authorCountryId: number, title: string, body: string): { ok: boolean; error?: string } {
  if (!title.trim() || !body.trim()) return { ok: false, error: "title and body are required" };
  if (title.length > 120) return { ok: false, error: "title is too long (max 120 characters)" };
  if (body.length > 2000) return { ok: false, error: "post is too long (max 2000 characters)" };

  const rejection = screenContent(title, body);
  if (rejection) return { ok: false, error: rejection };

  // Passes the filter -> published immediately.
  db.prepare(
    "INSERT INTO news_posts (author_country_id, title, body, status) VALUES (?, ?, ?, 'approved')"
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
