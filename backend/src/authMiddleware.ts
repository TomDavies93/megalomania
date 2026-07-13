// authMiddleware.ts
// Two pieces:
//  1. `attachUser` runs on every request. If a valid Bearer token is
//     present, it attaches `req.userId`; if not, it just moves on (so
//     public/read-only routes still work without login). It does NOT
//     reject unauthenticated requests by itself — that's the job of...
//  2. `requireAuth`, used on routes that need a logged-in user at all
//     (e.g. founding a country), and `assertOwnsCountry`, used on routes
//     that mutate a *specific* country, checking the token's user actually
//     owns it before allowing the action.

import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "./auth.js";
import { db } from "./db.js";

// Augment Express's Request type so `req.userId` is recognized by TypeScript.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

export function attachUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    const token = header.slice("Bearer ".length);
    const decoded = verifyToken(token);
    if (decoded) req.userId = decoded.userId;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.userId) {
    return res.status(401).json({ error: "you must be logged in to do this" });
  }
  next();
}

/**
 * Checks that the logged-in user owns the given country. Returns the
 * numeric country id on success, or null after sending an error response
 * (401 if not logged in at all, 404 if the country doesn't exist, 403 if
 * it belongs to someone else). Callers should `return` immediately when
 * this returns null.
 */
export function assertOwnsCountry(req: Request, res: Response, countryIdParam: string): number | null {
  return assertOwnsCountryId(req, res, Number(countryIdParam));
}

/** Same check as assertOwnsCountry, but for cases where the acting country's id comes from the request body rather than the URL (e.g. joining a group). */
export function assertOwnsCountryId(req: Request, res: Response, countryId: number): number | null {
  if (!req.userId) {
    res.status(401).json({ error: "you must be logged in to do this" });
    return null;
  }
  const country = db.prepare("SELECT owner_user_id FROM countries WHERE id = ?").get(countryId) as
    | { owner_user_id: number | null }
    | undefined;
  if (!country) {
    res.status(404).json({ error: "country not found" });
    return null;
  }
  if (country.owner_user_id !== req.userId) {
    res.status(403).json({ error: "you do not own this country" });
    return null;
  }
  return countryId;
}
