export const PROJECT_THEME_OVERRIDES_STORAGE_KEY = "t3code:project-themes:v1";

export type ProjectThemeOverrides = Readonly<Record<string, string>>;

/** Project ids are environment-local, so the environment is part of the key. */
export function projectThemeKey(environmentId: string, projectId: string): string {
  return `${environmentId}:${projectId}`;
}

export function parseProjectThemeOverrides(raw: string | null): ProjectThemeOverrides {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    const overrides: Record<string, string> = {};
    for (const [key, themeId] of Object.entries(value)) {
      if (typeof themeId === "string" && themeId.length > 0) overrides[key] = themeId;
    }
    return overrides;
  } catch {
    return {};
  }
}

/** `null` clears the override; an empty map serializes to `null` so storage drops the key. */
export function withProjectThemeOverride(
  overrides: ProjectThemeOverrides,
  keys: ReadonlyArray<string>,
  themeId: string | null,
): ProjectThemeOverrides {
  const next: Record<string, string> = { ...overrides };
  for (const key of keys) {
    if (themeId === null) delete next[key];
    else next[key] = themeId;
  }
  return next;
}

export function serializeProjectThemeOverrides(overrides: ProjectThemeOverrides): string | null {
  return Object.keys(overrides).length === 0 ? null : JSON.stringify(overrides);
}

/** Published themes can disappear, so an override that no longer resolves yields to the app theme. */
export function resolveProjectThemeOverride(
  overrides: ProjectThemeOverrides,
  activeKey: string | null,
  resolveThemeId: (themeId: string) => string | null,
): string | null {
  if (activeKey === null) return null;
  const themeId = overrides[activeKey];
  return themeId === undefined ? null : resolveThemeId(themeId);
}
