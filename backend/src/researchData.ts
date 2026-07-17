// researchData.ts
// Seed data for the research tree + the age-requirement table from
// megalomania-balance-formulas.md §1. Kept as data (not hardcoded SQL) so
// it's easy to extend as we flesh out later ages.

export const AGE_ORDER = [
  "stone",
  "bronze",
  "iron",
  "medieval",
  "renaissance",
  "industrial",
  "modern",
  "space",
] as const;

export type AgeTier = (typeof AGE_ORDER)[number];

// balance doc §1 table — research points required to unlock the NEXT age.
// 'space' has no next age (it doesn't "end"), so it's excluded as a key.
export const AGE_RESEARCH_REQUIRED: Record<Exclude<AgeTier, "space">, number> = {
  stone: 100,
  bronze: 150,
  iron: 200,
  medieval: 300,
  renaissance: 400,
  industrial: 550,
  modern: 700,
};

export function nextAge(current: AgeTier): AgeTier | null {
  const idx = AGE_ORDER.indexOf(current);
  if (idx === -1 || idx === AGE_ORDER.length - 1) return null;
  return AGE_ORDER[idx + 1];
}

export interface ResearchSeed {
  key: string;
  display_name: string;
  category: "military" | "farming" | "business" | "space";
  age_tier: AgeTier;
  cost_research_points: number;
  prerequisite_keys: string[];
  effect_json: Record<string, number>;
}

// Each age's item costs sum to that age's AGE_RESEARCH_REQUIRED value, so
// completing everything in an age is exactly enough to unlock the next one.
export const RESEARCH_SEED: ResearchSeed[] = [
  // --- Stone Age (100 total) ---
  { key: "fire", display_name: "Fire", category: "farming", age_tier: "stone", cost_research_points: 25, prerequisite_keys: [], effect_json: { farming_tech_bonus: 0.1 } },
  { key: "stone_tools", display_name: "Stone Tools", category: "military", age_tier: "stone", cost_research_points: 25, prerequisite_keys: [], effect_json: { military_tech_bonus: 0.12 } },
  { key: "tribal_council", display_name: "Tribal Council", category: "business", age_tier: "stone", cost_research_points: 25, prerequisite_keys: [], effect_json: { business_tech_bonus: 0.1 } },
  { key: "basket_weaving", display_name: "Basket Weaving", category: "farming", age_tier: "stone", cost_research_points: 25, prerequisite_keys: ["fire"], effect_json: { farming_tech_bonus: 0.1 } },

  // --- Bronze Age (150 total) ---
  { key: "bronze_working", display_name: "Bronze Working", category: "military", age_tier: "bronze", cost_research_points: 40, prerequisite_keys: [], effect_json: { military_tech_bonus: 0.12 } },
  { key: "the_plough", display_name: "The Plough", category: "farming", age_tier: "bronze", cost_research_points: 40, prerequisite_keys: [], effect_json: { farming_tech_bonus: 0.15 } },
  { key: "irrigation", display_name: "Irrigation", category: "farming", age_tier: "bronze", cost_research_points: 35, prerequisite_keys: ["the_plough"], effect_json: { farming_tech_bonus: 0.15 } },
  { key: "early_taxation", display_name: "Early Taxation", category: "business", age_tier: "bronze", cost_research_points: 35, prerequisite_keys: ["tribal_council"], effect_json: { business_tech_bonus: 0.15 } },

  // --- Iron Age (200 total) — Bank Groups unlock here per FAQ ---
  { key: "iron_working", display_name: "Iron Working", category: "military", age_tier: "iron", cost_research_points: 50, prerequisite_keys: ["bronze_working"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "cattle_breeding", display_name: "Cattle Breeding", category: "farming", age_tier: "iron", cost_research_points: 50, prerequisite_keys: ["irrigation"], effect_json: { farming_tech_bonus: 0.2 } },
  { key: "currency", display_name: "Currency", category: "business", age_tier: "iron", cost_research_points: 50, prerequisite_keys: ["early_taxation"], effect_json: { business_tech_bonus: 0.2 } },
  { key: "masonry", display_name: "Masonry", category: "military", age_tier: "iron", cost_research_points: 50, prerequisite_keys: [], effect_json: { military_tech_bonus: 0.12 } },

  // --- Medieval Age (300 total) ---
  { key: "feudalism", display_name: "Feudalism", category: "business", age_tier: "medieval", cost_research_points: 75, prerequisite_keys: ["currency"], effect_json: { business_tech_bonus: 0.2 } },
  { key: "crop_rotation", display_name: "Crop Rotation", category: "farming", age_tier: "medieval", cost_research_points: 75, prerequisite_keys: ["cattle_breeding"], effect_json: { farming_tech_bonus: 0.25 } },
  { key: "castles", display_name: "Castles", category: "military", age_tier: "medieval", cost_research_points: 75, prerequisite_keys: ["masonry"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "guilds", display_name: "Guilds", category: "business", age_tier: "medieval", cost_research_points: 75, prerequisite_keys: ["feudalism"], effect_json: { business_tech_bonus: 0.2 } },

  // --- Renaissance (400 total) ---
  { key: "printing_press", display_name: "Printing Press", category: "business", age_tier: "renaissance", cost_research_points: 100, prerequisite_keys: ["guilds"], effect_json: { business_tech_bonus: 0.25, research_output_bonus: 0.1 } },
  { key: "gunpowder", display_name: "Gunpowder", category: "military", age_tier: "renaissance", cost_research_points: 100, prerequisite_keys: ["castles"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "selective_breeding", display_name: "Selective Breeding", category: "farming", age_tier: "renaissance", cost_research_points: 100, prerequisite_keys: ["crop_rotation"], effect_json: { farming_tech_bonus: 0.25 } },
  { key: "banking", display_name: "Banking", category: "business", age_tier: "renaissance", cost_research_points: 100, prerequisite_keys: ["printing_press"], effect_json: { business_tech_bonus: 0.25 } },
  { key: "galleons", display_name: "Galleons", category: "military", age_tier: "renaissance", cost_research_points: 100, prerequisite_keys: ["gunpowder"], effect_json: { military_tech_bonus: 0.12 } },

  // --- Industrial (550 total) ---
  { key: "steam_engine", display_name: "Steam Engine", category: "business", age_tier: "industrial", cost_research_points: 140, prerequisite_keys: ["banking"], effect_json: { business_tech_bonus: 0.3, research_output_bonus: 0.15 } },
  { key: "rifling", display_name: "Rifling", category: "military", age_tier: "industrial", cost_research_points: 140, prerequisite_keys: ["gunpowder"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "fertilizer", display_name: "Fertilizer", category: "farming", age_tier: "industrial", cost_research_points: 135, prerequisite_keys: ["selective_breeding"], effect_json: { farming_tech_bonus: 0.3 } },
  { key: "factories", display_name: "Factories", category: "business", age_tier: "industrial", cost_research_points: 135, prerequisite_keys: ["steam_engine"], effect_json: { business_tech_bonus: 0.3 } },
  { key: "ironclads", display_name: "Ironclads", category: "military", age_tier: "industrial", cost_research_points: 100, prerequisite_keys: ["galleons", "rifling"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "early_flight", display_name: "Early Flight", category: "military", age_tier: "industrial", cost_research_points: 100, prerequisite_keys: ["rifling"], effect_json: { military_tech_bonus: 0.12 } },

  // --- Modern (700 total) ---
  { key: "electricity", display_name: "Electricity", category: "business", age_tier: "modern", cost_research_points: 175, prerequisite_keys: ["factories"], effect_json: { business_tech_bonus: 0.35, research_output_bonus: 0.2 } },
  { key: "combustion_engine", display_name: "Combustion Engine", category: "military", age_tier: "modern", cost_research_points: 175, prerequisite_keys: ["rifling"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "the_fire_bomb", display_name: "The Fire Bomb", category: "military", age_tier: "modern", cost_research_points: 175, prerequisite_keys: ["combustion_engine"], effect_json: { military_tech_bonus: 0.12 } },
  { key: "radio", display_name: "Radio", category: "business", age_tier: "modern", cost_research_points: 175, prerequisite_keys: ["electricity"], effect_json: { business_tech_bonus: 0.3 } },
  { key: "spying", display_name: "Espionage", category: "military", age_tier: "modern", cost_research_points: 175, prerequisite_keys: ["radio"], effect_json: { military_tech_bonus: 0.12 } },

  // --- Space Age (900, ongoing) ---
  { key: "telescope", display_name: "Telescope", category: "space", age_tier: "space", cost_research_points: 150, prerequisite_keys: ["radio"], effect_json: {} },
  { key: "space_dock", display_name: "Space Dock", category: "space", age_tier: "space", cost_research_points: 200, prerequisite_keys: ["telescope"], effect_json: {} },
  { key: "sensors", display_name: "Sensors", category: "space", age_tier: "space", cost_research_points: 200, prerequisite_keys: ["telescope"], effect_json: {} },
  { key: "radio_telescope", display_name: "Radio Telescope", category: "space", age_tier: "space", cost_research_points: 175, prerequisite_keys: ["telescope"], effect_json: {} },
  { key: "decontamination", display_name: "Decontamination", category: "military", age_tier: "space", cost_research_points: 175, prerequisite_keys: ["the_fire_bomb"], effect_json: { military_tech_bonus: 0.12 } },
];
