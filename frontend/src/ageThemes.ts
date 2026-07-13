// ageThemes.ts
// Implements megalomania-ui-art-direction.md §3: each age shifts the
// ambient background gradient, glow color, and accent palette, while the
// dashboard layout itself stays the same. Stone Age is deliberately warm
// and earthy; Space Age is the payoff moment — deep indigo/black with
// cyan/violet glow, the "space style" look.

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
    bgDeep: "#201a16",
    bgPanel: "#2b241f",
    accentPrimary: "#c98a4b",
    accentSecondary: "#a8563b",
    textPrimary: "#f2e9df",
    textMuted: "#b8a996",
    glow: "#e0a15c",
  },
  bronze: {
    bgDeep: "#1f1a14",
    bgPanel: "#2d251c",
    accentPrimary: "#cd9a4e",
    accentSecondary: "#9c6b3a",
    textPrimary: "#f3ecdf",
    textMuted: "#bcac93",
    glow: "#e6b45f",
  },
  iron: {
    bgDeep: "#191614",
    bgPanel: "#282320",
    accentPrimary: "#b98a5a",
    accentSecondary: "#7a5648",
    textPrimary: "#f0e9e0",
    textMuted: "#ab9d8f",
    glow: "#d19c66",
  },
  medieval: {
    bgDeep: "#14161f",
    bgPanel: "#1f2333",
    accentPrimary: "#c9a24a",
    accentSecondary: "#7a2f3a",
    textPrimary: "#eee9f2",
    textMuted: "#9a97ac",
    glow: "#d4b463",
  },
  renaissance: {
    bgDeep: "#12141d",
    bgPanel: "#1c2030",
    accentPrimary: "#d4b062",
    accentSecondary: "#6d3547",
    textPrimary: "#f0edf5",
    textMuted: "#9997ad",
    glow: "#e0c078",
  },
  industrial: {
    bgDeep: "#14171a",
    bgPanel: "#20262b",
    accentPrimary: "#c08a52",
    accentSecondary: "#4a5560",
    textPrimary: "#eceef0",
    textMuted: "#93a0aa",
    glow: "#d9a565",
  },
  modern: {
    bgDeep: "#101418",
    bgPanel: "#1a2126",
    accentPrimary: "#e0a856",
    accentSecondary: "#3f5c68",
    textPrimary: "#e9eef1",
    textMuted: "#8ba0aa",
    glow: "#f0bd6e",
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
