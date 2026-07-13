// SpacePanel.tsx
// GDD §10 + formulas §7. Only rendered once the country has reached the
// Space age (checked by the parent Dashboard) — ships/search/colonization
// are otherwise meaningless. Kept as one panel since the sub-systems
// (ships, search, colonies) are all small and tightly related.

import { useEffect, useState } from "react";
import type { Country, ShipEntry, CelestialBody } from "./api";
import {
  getPropulsionData,
  buildShip,
  getShips,
  loadShipFuel,
  moveShip,
  searchGalaxy,
  getKnownBodies,
  foundColony,
  getColonies,
} from "./api";

const PROPULSION_TYPES = ["jump_hole", "ion", "hyperspace", "solar", "sub_light"];
const SEARCH_RADII = [1, 3, 5, 7, 9, 11];

export function SpacePanel({ country, refreshKey }: { country: Country; refreshKey: number }) {
  const [propulsionData, setPropulsionData] = useState<Record<string, any>>({});
  const [ships, setShips] = useState<ShipEntry[]>([]);
  const [bodies, setBodies] = useState<CelestialBody[]>([]);
  const [colonies, setColonies] = useState<any[]>([]);

  const [shipName, setShipName] = useState("");
  const [shipClass, setShipClass] = useState<"colony" | "trade" | "battleship">("trade");
  const [propulsion, setPropulsion] = useState(PROPULSION_TYPES[1]);

  const [searchX, setSearchX] = useState(0);
  const [searchY, setSearchY] = useState(0);
  const [searchRadius, setSearchRadius] = useState(1);

  const [selectedShip, setSelectedShip] = useState<number | null>(null);
  const [fuelAmount, setFuelAmount] = useState(10);
  const [destX, setDestX] = useState(0);
  const [destY, setDestY] = useState(0);

  const [colonyShip, setColonyShip] = useState<number | null>(null);
  const [colonyBody, setColonyBody] = useState<number | null>(null);
  const [colonyName, setColonyName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const [pd, s, b, c] = await Promise.all([
      getPropulsionData(),
      getShips(country.id),
      getKnownBodies(country.id),
      getColonies(country.id),
    ]);
    setPropulsionData(pd);
    setShips(s);
    setBodies(b);
    setColonies(c);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country.id, refreshKey]);

  async function handleBuildShip() {
    if (!shipName.trim()) return;
    const r = await buildShip(country.id, shipName, shipClass, propulsion);
    setNotice(r.ok ? "Ship built." : r.error ?? "Failed");
    setShipName("");
    await refresh();
  }

  async function handleSearch() {
    const r = await searchGalaxy(country.id, searchX, searchY, searchRadius);
    setNotice(r.ok ? `Found ${r.discovered?.length ?? 0} new bodies.` : r.error ?? "Failed");
    await refresh();
  }

  async function handleFuel() {
    if (!selectedShip) return;
    const r = await loadShipFuel(selectedShip, country.id, fuelAmount);
    setNotice(r.ok ? "Fuel loaded." : r.error ?? "Failed");
    await refresh();
  }

  async function handleMove() {
    if (!selectedShip) return;
    const r = await moveShip(selectedShip, country.id, destX, destY);
    setNotice(r.ok ? "Ship moved." : r.error ?? "Failed");
    await refresh();
  }

  async function handleFoundColony() {
    if (!colonyShip || !colonyBody || !colonyName.trim()) return;
    const r = await foundColony(country.id, colonyShip, colonyBody, colonyName, []);
    setNotice(r.ok ? `Colony "${colonyName}" founded!` : r.error ?? "Failed");
    setColonyName("");
    await refresh();
  }

  return (
    <section className="bg-[var(--bg-panel)]/60 rounded-2xl p-6 border border-white/5 space-y-6">
      <h2 className="text-sm uppercase tracking-wide text-[var(--text-muted)]">Space</h2>

      {/* Build ship */}
      <div>
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Build a Ship (requires Space Dock research)
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={shipName}
            onChange={(e) => setShipName(e.target.value)}
            placeholder="Ship name"
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <select
            value={shipClass}
            onChange={(e) => setShipClass(e.target.value as any)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="trade">Trade</option>
            <option value="colony">Colony</option>
            <option value="battleship">Battleship</option>
          </select>
          <select
            value={propulsion}
            onChange={(e) => setPropulsion(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            {PROPULSION_TYPES.map((p) => (
              <option key={p} value={p}>
                {p.replace(/_/g, " ")} {propulsionData[p] ? `(${propulsionData[p].base_cost}💰)` : ""}
              </option>
            ))}
          </select>
          <button
            onClick={handleBuildShip}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Build
          </button>
        </div>
      </div>

      {/* Ships & fuel/movement */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">Your Ships</h3>
        <ul className="space-y-1 mb-3">
          {ships.map((s) => (
            <li key={s.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
              {s.name} ({s.propulsion}, {s.ship_class}) — fuel {s.fuel_current.toFixed(0)}/{s.fuel_capacity}, pos{" "}
              {s.galaxy_x ?? "—"},{s.galaxy_y ?? "—"}
            </li>
          ))}
          {ships.length === 0 && <li className="text-xs text-[var(--text-muted)]">No ships yet.</li>}
        </ul>

        {ships.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedShip ?? ""}
              onChange={(e) => setSelectedShip(Number(e.target.value))}
              className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
            >
              <option value="">Select ship…</option>
              {ships.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={fuelAmount}
              onChange={(e) => setFuelAmount(Number(e.target.value))}
              className="w-20 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
              placeholder="Fuel"
            />
            <button onClick={handleFuel} className="text-xs rounded-full px-3 py-1 bg-black/20 hover:bg-black/30">
              Load Fuel (uranium)
            </button>
            <input
              type="number"
              value={destX}
              onChange={(e) => setDestX(Number(e.target.value))}
              className="w-16 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
              placeholder="X"
            />
            <input
              type="number"
              value={destY}
              onChange={(e) => setDestY(Number(e.target.value))}
              className="w-16 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
              placeholder="Y"
            />
            <button onClick={handleMove} className="text-xs rounded-full px-3 py-1 bg-black/20 hover:bg-black/30">
              Move
            </button>
          </div>
        )}
      </div>

      {/* Search */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Search the Galaxy (100,000 × 100,000 — requires Telescope, wider radii need Radio Telescope)
        </h3>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <input
            type="number"
            value={searchX}
            onChange={(e) => setSearchX(Number(e.target.value))}
            className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
            placeholder="Center X"
          />
          <input
            type="number"
            value={searchY}
            onChange={(e) => setSearchY(Number(e.target.value))}
            className="w-24 bg-black/20 border border-white/10 rounded px-2 py-1 text-xs"
            placeholder="Center Y"
          />
          <select
            value={searchRadius}
            onChange={(e) => setSearchRadius(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            {SEARCH_RADII.map((r) => (
              <option key={r} value={r}>
                {r}×{r}
              </option>
            ))}
          </select>
          <button
            onClick={handleSearch}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Search
          </button>
        </div>
        <ul className="space-y-1 max-h-32 overflow-y-auto">
          {bodies.map((b) => (
            <li key={b.id} className="text-xs bg-black/10 rounded-lg px-3 py-2 capitalize">
              {b.body_type} at ({b.galaxy_x}, {b.galaxy_y}) {b.is_public ? "· public" : "· private"}
            </li>
          ))}
          {bodies.length === 0 && <li className="text-xs text-[var(--text-muted)]">Nothing discovered yet.</li>}
        </ul>
      </div>

      {/* Colonization */}
      <div className="pt-4 border-t border-white/5">
        <h3 className="text-xs uppercase tracking-wide text-[var(--text-muted)] mb-2">
          Colonize — max 3 colonies, up to 5 completed research items brought with each
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={colonyShip ?? ""}
            onChange={(e) => setColonyShip(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">Colony ship…</option>
            {ships.filter((s) => s.ship_class === "colony").map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={colonyBody ?? ""}
            onChange={(e) => setColonyBody(Number(e.target.value))}
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          >
            <option value="">Body…</option>
            {bodies.map((b) => (
              <option key={b.id} value={b.id}>
                {b.body_type} ({b.galaxy_x},{b.galaxy_y})
              </option>
            ))}
          </select>
          <input
            value={colonyName}
            onChange={(e) => setColonyName(e.target.value)}
            placeholder="Colony name"
            className="bg-black/20 border border-white/10 rounded-lg px-2 py-1 text-xs"
          />
          <button
            onClick={handleFoundColony}
            className="text-xs rounded-full px-3 py-1 bg-[var(--accent-primary)] text-[var(--bg-deep)] font-medium"
          >
            Found Colony
          </button>
        </div>
        <p className="text-xs text-[var(--text-muted)] mt-2">
          Note: the colony ship must already be positioned at the target body's coordinates (use Move above).
        </p>
        <ul className="space-y-1 mt-2">
          {colonies.map((c) => (
            <li key={c.id} className="text-xs bg-black/10 rounded-lg px-3 py-2">
              {c.colony_name} — founded {c.founded_at}
            </li>
          ))}
        </ul>
      </div>

      {notice && <p className="text-xs text-[var(--text-muted)]">{notice}</p>}
    </section>
  );
}
