export const SCREEN_DISPLAY_NAME_MAP = {
  "Blue sky": "TA Zenith",
  "Multi-year breakouts": "TA Horizon",
} as const;

const CANONICAL_TO_DISPLAY_NAME: Readonly<Record<string, string>> = {
  ...SCREEN_DISPLAY_NAME_MAP,
  "blue sky": SCREEN_DISPLAY_NAME_MAP["Blue sky"],
  "Multi-year breakout": SCREEN_DISPLAY_NAME_MAP["Multi-year breakouts"],
  "multi-year": SCREEN_DISPLAY_NAME_MAP["Multi-year breakouts"],
};

const DISPLAY_NAME_TO_CANONICAL: Readonly<Record<string, string>> = {
  [SCREEN_DISPLAY_NAME_MAP["Blue sky"]]: "Blue sky",
  [SCREEN_DISPLAY_NAME_MAP["Multi-year breakouts"]]: "Multi-year breakouts",
};

export function displayScreenName(canonicalName: string): string {
  return CANONICAL_TO_DISPLAY_NAME[canonicalName] ?? canonicalName;
}

export function displayScreenText(text: string): string {
  return text
    .replace(/\bMulti-year(?: breakouts?)?\b/gi, CANONICAL_TO_DISPLAY_NAME["Multi-year breakouts"])
    .replace(/\bBlue sky\b/gi, CANONICAL_TO_DISPLAY_NAME["Blue sky"]);
}

export function canonicalizeScreenText(text: string): string {
  return text
    .replace(/\bTA Horizon\b/gi, DISPLAY_NAME_TO_CANONICAL["TA Horizon"])
    .replace(/\bTA Zenith\b/gi, DISPLAY_NAME_TO_CANONICAL["TA Zenith"]);
}
