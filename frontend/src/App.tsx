// App.tsx
// Entry shell: gate on authentication (AuthScreen), then let the logged
// -in user found/select from their own countries, then hand off to the
// Dashboard. On mount, tries to restore a session from a stored token via
// getMe() so a page refresh doesn't force a re-login.

import { useEffect, useState } from "react";
import { getMyCountries, createCountry, getMe, setAuthToken, type Country, type AuthUser, type WorldSummary } from "./api";
import { WorldPicker } from "./WorldPicker";
import { MusicPlayer } from "./MusicPlayer";
import { AuthScreen } from "./AuthScreen";
import { Dashboard } from "./Dashboard";

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [countries, setCountries] = useState<Pick<Country, "id" | "country_name" | "capital_city_name" | "origin">[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [capitalInput, setCapitalInput] = useState("");
  // Item 1: the world is chosen on a start page before the naming step.
  const [pickedWorld, setPickedWorld] = useState<WorldSummary | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const restoredUser = await getMe();
      if (restoredUser) setUser(restoredUser);
      setCheckingSession(false);
    })();
  }, []);

  async function refreshCountries() {
    const list = await getMyCountries();
    setCountries(list);
    if (!selectedId && list.length > 0) setSelectedId(list[0].id);
  }

  useEffect(() => {
    if (user) refreshCountries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setCountries([]);
    setSelectedId(null);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!nameInput || !capitalInput) return;
    const created = await createCountry(nameInput, capitalInput, pickedWorld?.id);
    if (!created || created.error) {
      // e.g. the world filled up while they were typing — send them back to pick again.
      setCreateError(created?.error ?? "Could not found your country.");
      setPickedWorld(null);
      return;
    }
    setCreateError(null);
    setNameInput("");
    setCapitalInput("");
    setPickedWorld(null);
    await refreshCountries();
    setSelectedId(created.id);
  }

  if (checkingSession) {
    return <div className="p-10 text-[var(--text-muted)]">Loading…</div>;
  }

  if (!user) {
    return <AuthScreen onAuthenticated={setUser} />;
  }

  if (selectedId) {
    return (
      <div>
        <MusicPlayer />
        <div className="max-w-5xl mx-auto px-6 md:px-10 pt-6 flex gap-3 items-center text-sm">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(Number(e.target.value))}
            className="bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-1"
          >
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.country_name}
              </option>
            ))}
          </select>
          <button
            onClick={() => setSelectedId(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            + New country
          </button>
          <span className="ml-auto text-[var(--text-muted)]">{user.display_name}</span>
          <button onClick={handleLogout} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            Log out
          </button>
        </div>
        <Dashboard countryId={selectedId} />
      </div>
    );
  }

  // Item 1: no world chosen yet -> show the world select start page first.
  if (!pickedWorld) {
    return (
      <>
        <MusicPlayer />
        {createError && (
          <p className="max-w-4xl mx-auto pt-6 px-4 text-center text-sm text-[var(--accent-secondary)]">
            {createError}
          </p>
        )}
        <WorldPicker onPick={setPickedWorld} />
        <div className="text-center pb-8">
          <button
            onClick={handleLogout}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Log out
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="max-w-md mx-auto p-10">
      <MusicPlayer />
      <button
        onClick={() => setPickedWorld(null)}
        className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] mb-3"
      >
        ← Choose a different world
      </button>
      <div className="flex justify-between items-baseline mb-2">
        <h1 className="text-2xl font-semibold">Found a country</h1>
        <button onClick={handleLogout} className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">
          Log out
        </button>
      </div>
      <p className="text-[var(--text-muted)] text-sm mb-2">
        Settling on <span className="text-[var(--accent-primary)]">{pickedWorld.name}</span> (day{" "}
        {pickedWorld.world_day}) — {pickedWorld.effects.description}
      </p>
      <p className="text-[var(--text-muted)] text-sm mb-6">
        This is the Stone Age — the very start. You'll research your way through Bronze, Iron,
        Medieval, and onward, eventually reaching the Space Age. Choose your country's name and
        your capital city's.
      </p>
      <form onSubmit={handleCreate} className="space-y-4">
        <div>
          <label className="text-sm block mb-1">Country name</label>
          <input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-2"
            placeholder="Ashford"
          />
        </div>
        <div>
          <label className="text-sm block mb-1">Capital city</label>
          <input
            value={capitalInput}
            onChange={(e) => setCapitalInput(e.target.value)}
            className="w-full bg-[var(--bg-panel)] border border-white/10 rounded-lg px-3 py-2"
            placeholder="New Haven"
          />
        </div>
        <button
          type="submit"
          className="rounded-full px-5 py-2 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
        >
          Found country
        </button>
      </form>
      {countries.length > 0 && (
        <button
          onClick={() => setSelectedId(countries[0].id)}
          className="mt-6 text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          ← back to existing countries
        </button>
      )}
    </div>
  );
}
