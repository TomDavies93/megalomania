// ageThemes.ts
// Each age has a DISTINCT colour identity so advancing feels like a real,
// exciting visual shift (item 1). Stone = earthy brown; Bronze = warm copper;
// Iron = cold steel; Medieval = royal blue/crimson; Renaissance = gold/purple;
// Industrial = smoky teal; Modern = electric blue; Space = the cyan/violet
// payoff. The layout stays constant; only the palette transforms.

export interface AgeTheme {
  bgDeep: string;
  bgPanel: string;
  accentPrimary: string;
  accentSecondary: string;
  textPrimary: string;
  textMuted: string;
  glow: string;
}

export const AGE_THEMES: Record<string, AgeTheme> = {
  stone: {
    bgDeep: "#241c15",
    bgPanel: "#332820",
    accentPrimary: "#d98f4a",
    accentSecondary: "#9c5a38",
    textPrimary: "#f4ebe0",
    textMuted: "#bcab97",
    glow: "#e8a75f",
  },
  bronze: {
    bgDeep: "#2a1a10",
    bgPanel: "#3d2818",
    accentPrimary: "#e0913c",
    accentSecondary: "#b5642a",
    textPrimary: "#faedd9",
    textMuted: "#c9a483",
    glow: "#ffb84d",
  },
  iron: {
    bgDeep: "#161a1d",
    bgPanel: "#232a30",
    accentPrimary: "#8fa9bd",
    accentSecondary: "#5a7082",
    textPrimary: "#e8eef2",
    textMuted: "#93a3ae",
    glow: "#a9c7db",
  },
  medieval: {
    bgDeep: "#101526",
    bgPanel: "#1a2340",
    accentPrimary: "#d4af4a",
    accentSecondary: "#9c2f3f",
    textPrimary: "#eef0f8",
    textMuted: "#98a0bc",
    glow: "#e8c85f",
  },
  renaissance: {
    bgDeep: "#1a1226",
    bgPanel: "#281b3d",
    accentPrimary: "#e6c15a",
    accentSecondary: "#8a4fa8",
    textPrimary: "#f4eef8",
    textMuted: "#a99bc0",
    glow: "#f0d078",
  },
  industrial: {
    bgDeep: "#0f1618",
    bgPanel: "#1a2629",
    accentPrimary: "#5ab5a0",
    accentSecondary: "#4a5560",
    textPrimary: "#e6eef0",
    textMuted: "#8ba0a5",
    glow: "#6fd4bb",
  },
  modern: {
    bgDeep: "#0a1018",
    bgPanel: "#131e2c",
    accentPrimary: "#4d9fff",
    accentSecondary: "#3f6c9c",
    textPrimary: "#e9f0f8",
    textMuted: "#8ba3bf",
    glow: "#5fb0ff",
  },
  space: {
    bgDeep: "#0a0a14",
    bgPanel: "#12142450",
    accentPrimary: "#7dd3e8",
    accentSecondary: "#a78bfa",
    textPrimary: "#eef0ff",
    textMuted: "#8a8fbf",
    glow: "#8ee6ff",
  },
};

export function applyAgeTheme(age: string) {
  const theme = AGE_THEMES[age] ?? AGE_THEMES.stone;
  const root = document.documentElement;
  root.style.setProperty("--bg-deep", theme.bgDeep);
  root.style.setProperty("--bg-panel", theme.bgPanel);
  root.style.setProperty("--accent-primary", theme.accentPrimary);
  root.style.setProperty("--accent-secondary", theme.accentSecondary);
  root.style.setProperty("--text-primary", theme.textPrimary);
  root.style.setProperty("--text-muted", theme.textMuted);
  root.style.setProperty("--glow", theme.glow);
}
