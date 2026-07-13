// unitData.ts
// Seed data for military units, GDD §6. Scoped down for this slice to
// LAND domain only (no sea/air yet — the hard-counter-by-domain rule from
// formulas.md §5.2 still applies conceptually and the schema supports it,
// but modeling sea/air properly needs the Space/Trade-adjacent naval and
// air research lines we haven't fleshed out yet). One attack + one defence
// unit per age tier that has a military research item to hang off of.

export type UnitDomain = "land" | "sea" | "air";
export type UnitRole = "attack" | "defence" | "special_weapon";

export interface UnitSeed {
  key: string;
  display_name: string;
  domain: UnitDomain;
  role: UnitRole;
  attack_stat: number;
  defence_stat: number;
  health_stat: number;
  speed_stat: number;
  cost_money: number;
  required_research_key: string | null; // null = available from the start
}

export const UNIT_SEED: UnitSeed[] = [
  // --- Stone Age ---
  { key: "clubmen", display_name: "Clubmen", domain: "land", role: "attack", attack_stat: 5, defence_stat: 2, health_stat: 10, speed_stat: 5, cost_money: 10, required_research_key: "stone_tools" },
  { key: "stone_militia", display_name: "Stone Militia", domain: "land", role: "defence", attack_stat: 1, defence_stat: 6, health_stat: 12, speed_stat: 2, cost_money: 10, required_research_key: "stone_tools" },

  // --- Bronze Age ---
  { key: "bronze_spearmen", display_name: "Bronze Spearmen", domain: "land", role: "attack", attack_stat: 9, defence_stat: 4, health_stat: 14, speed_stat: 5, cost_money: 18, required_research_key: "bronze_working" },
  { key: "bronze_shieldbearers", display_name: "Bronze Shieldbearers", domain: "land", role: "defence", attack_stat: 2, defence_stat: 11, health_stat: 16, speed_stat: 2, cost_money: 18, required_research_key: "bronze_working" },

  // --- Iron Age ---
  { key: "iron_legion", display_name: "Iron Legion", domain: "land", role: "attack", attack_stat: 15, defence_stat: 7, health_stat: 18, speed_stat: 6, cost_money: 28, required_research_key: "iron_working" },
  { key: "garrison_defenders", display_name: "Garrison Defenders", domain: "land", role: "defence", attack_stat: 3, defence_stat: 17, health_stat: 20, speed_stat: 2, cost_money: 28, required_research_key: "masonry" },

  // --- Medieval Age ---
  { key: "knights", display_name: "Knights", domain: "land", role: "attack", attack_stat: 24, defence_stat: 12, health_stat: 24, speed_stat: 8, cost_money: 45, required_research_key: "castles" },
  { key: "castle_guard", display_name: "Castle Guard", domain: "land", role: "defence", attack_stat: 5, defence_stat: 26, health_stat: 26, speed_stat: 2, cost_money: 45, required_research_key: "castles" },

  // --- Renaissance ---
  { key: "musketeers", display_name: "Musketeers", domain: "land", role: "attack", attack_stat: 35, defence_stat: 18, health_stat: 28, speed_stat: 7, cost_money: 65, required_research_key: "gunpowder" },
  { key: "fortified_riflemen", display_name: "Fortified Riflemen", domain: "land", role: "defence", attack_stat: 8, defence_stat: 38, health_stat: 30, speed_stat: 3, cost_money: 65, required_research_key: "gunpowder" },

  // --- Industrial ---
  { key: "rifle_corps", display_name: "Rifle Corps", domain: "land", role: "attack", attack_stat: 50, defence_stat: 26, health_stat: 34, speed_stat: 9, cost_money: 95, required_research_key: "rifling" },
  { key: "trench_defenders", display_name: "Trench Defenders", domain: "land", role: "defence", attack_stat: 12, defence_stat: 54, health_stat: 36, speed_stat: 3, cost_money: 95, required_research_key: "rifling" },

  // --- Modern ---
  { key: "armored_cavalry", display_name: "Armored Cavalry", domain: "land", role: "attack", attack_stat: 70, defence_stat: 36, health_stat: 42, speed_stat: 11, cost_money: 140, required_research_key: "combustion_engine" },
  { key: "bunker_garrison", display_name: "Bunker Garrison", domain: "land", role: "defence", attack_stat: 16, defence_stat: 75, health_stat: 45, speed_stat: 3, cost_money: 140, required_research_key: "combustion_engine" },

  // --- WMD, gated behind the Fire Bomb per GDD §6 ---
  { key: "fire_bomb", display_name: "Fire Bomb", domain: "land", role: "special_weapon", attack_stat: 500, defence_stat: 0, health_stat: 0, speed_stat: 0, cost_money: 800, required_research_key: "the_fire_bomb" },

  // --- Sea domain ---
  { key: "galleons_fleet", display_name: "Galleon Fleet", domain: "sea", role: "attack", attack_stat: 30, defence_stat: 15, health_stat: 22, speed_stat: 6, cost_money: 70, required_research_key: "galleons" },
  { key: "harbour_defence", display_name: "Harbour Defence", domain: "sea", role: "defence", attack_stat: 6, defence_stat: 32, health_stat: 24, speed_stat: 2, cost_money: 70, required_research_key: "galleons" },
  { key: "ironclad_fleet", display_name: "Ironclad Fleet", domain: "sea", role: "attack", attack_stat: 60, defence_stat: 32, health_stat: 36, speed_stat: 8, cost_money: 130, required_research_key: "ironclads" },
  { key: "coastal_batteries", display_name: "Coastal Batteries", domain: "sea", role: "defence", attack_stat: 14, defence_stat: 65, health_stat: 38, speed_stat: 2, cost_money: 130, required_research_key: "ironclads" },

  // --- Air domain ---
  { key: "biplane_squadron", display_name: "Biplane Squadron", domain: "air", role: "attack", attack_stat: 55, defence_stat: 20, health_stat: 20, speed_stat: 14, cost_money: 120, required_research_key: "early_flight" },
  { key: "anti_air_guns", display_name: "Anti-Air Guns", domain: "air", role: "defence", attack_stat: 10, defence_stat: 58, health_stat: 22, speed_stat: 2, cost_money: 120, required_research_key: "early_flight" },
];
