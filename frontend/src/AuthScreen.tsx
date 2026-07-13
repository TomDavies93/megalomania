// AuthScreen.tsx
// Shown when there's no logged-in user yet. Deliberately minimal: email,
// password, and (for signup) a display name. On success, stores the token
// via setAuthToken and calls onAuthenticated with the user object.

import { useState } from "react";
import { signup, login, setAuthToken, type AuthUser } from "./api";

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    const result = mode === "signup" ? await signup(email, password, displayName) : await login(email, password);

    if (!result.ok || !result.token || !result.user) {
      setError(result.error ?? "Something went wrong");
      setBusy(false);
      return;
    }

    setAuthToken(result.token);
    onAuthenticated(result.user);
  }

  return (
    <div className="max-w-sm mx-auto p-10">
      <h1 className="text-2xl font-semibold mb-1">Megalomania</h1>
      <p className="text-[var(--text-muted)] text-sm mb-1">
        Lead a country from the Stone Age to the Space Age using Military, Diplomacy, Trade, and
        Research.
      </p>
      <p className="text-[var(--text-muted)] text-sm mb-6">
        {mode === "login" ? "Log in to command your empire." : "Create a free account to found your empire."}
      </p>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "signup" && (
          <div>
            <label className="text-sm block mb-1">Display name</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-2"
              placeholder="Tom"
            />
          </div>
        )}
        <div>
          <label className="text-sm block mb-1">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-2"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label className="text-sm block mb-1">Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-2"
            placeholder={mode === "signup" ? "At least 8 characters" : ""}
          />
        </div>

        {error && <p className="text-sm text-[var(--accent-secondary)]">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-full px-5 py-2 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium disabled:opacity-50"
        >
          {busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
        </button>
      </form>

      <button
        onClick={() => {
          setMode(mode === "login" ? "signup" : "login");
          setError(null);
        }}
        className="mt-4 text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]"
      >
        {mode === "login" ? "Need an account? Sign up" : "Already have an account? Log in"}
      </button>
    </div>
  );
}
