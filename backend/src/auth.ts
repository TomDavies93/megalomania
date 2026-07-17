// auth.ts
// Signup/login with bcrypt-hashed passwords and JWT session tokens.
// This is deliberately simple — no email verification, password reset, or
// refresh-token rotation — but the core is real: passwords are never
// stored in plain text, and tokens are cryptographically signed so they
// can't be forged.
//
// JWT_SECRET should be set as a real environment variable in production
// (Railway lets you set this in the project's Variables tab). The fallback
// here is fine for local dev only — flagged clearly so it's never
// mistaken for a production-ready default.

import bcrypt from "bcryptjs";
import { cleanName } from "./validation.js";
import jwt from "jsonwebtoken";
import { db } from "./db.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev-only-insecure-secret-change-in-production";
const TOKEN_EXPIRY = "30d";

export interface AuthUser {
  id: number;
  email: string;
  display_name: string;
}

export function signup(
  email: string,
  password: string,
  displayName: string
): { ok: boolean; error?: string; token?: string; user?: AuthUser } {
  if (!email.includes("@")) return { ok: false, error: "a valid email is required" };
  if (password.length < 8) return { ok: false, error: "password must be at least 8 characters" };
  const nameCheck = cleanName(displayName, "display name");
  if (!nameCheck.ok) return { ok: false, error: nameCheck.error };

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase());
  if (existing) return { ok: false, error: "an account with this email already exists" };

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)")
    .run(email.toLowerCase(), passwordHash, nameCheck.value);

  const user: AuthUser = {
    id: Number(result.lastInsertRowid),
    email: email.toLowerCase(),
    display_name: nameCheck.value,
  };
  const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

  return { ok: true, token, user };
}

export function login(
  email: string,
  password: string
): { ok: boolean; error?: string; token?: string; user?: AuthUser } {
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as
    | { id: number; email: string; password_hash: string; display_name: string }
    | undefined;
  if (!row) return { ok: false, error: "invalid email or password" };

  const valid = bcrypt.compareSync(password, row.password_hash);
  if (!valid) return { ok: false, error: "invalid email or password" };

  const user: AuthUser = { id: row.id, email: row.email, display_name: row.display_name };
  const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

  return { ok: true, token, user };
}

export function verifyToken(token: string): { userId: number } | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: number };
    return decoded;
  } catch {
    return null;
  }
}

export function getUserById(userId: number): AuthUser | null {
  const row = db.prepare("SELECT id, email, display_name FROM users WHERE id = ?").get(userId) as
    | AuthUser
    | undefined;
  return row ?? null;
}
