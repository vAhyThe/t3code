import { describe, expect, it } from "vite-plus/test";

import {
  parseProjectThemeOverrides,
  projectThemeKey,
  resolveProjectThemeOverride,
  serializeProjectThemeOverrides,
  withProjectThemeOverride,
} from "./projectTheme.logic";

const KEY = projectThemeKey("env-1", "project-1");
const knownThemes: Record<string, string> = { grove: "grove", "t3-iris": "iris" };
const resolveThemeId = (themeId: string) => knownThemes[themeId] ?? null;

describe("project theme overrides", () => {
  it("resolves the active project's override to its canonical id", () => {
    expect(resolveProjectThemeOverride({ [KEY]: "t3-iris" }, KEY, resolveThemeId)).toBe("iris");
  });

  it("yields to the app theme without an active project, an override, or a resolvable id", () => {
    expect(resolveProjectThemeOverride({ [KEY]: "grove" }, null, resolveThemeId)).toBeNull();
    expect(
      resolveProjectThemeOverride(
        { [projectThemeKey("env-2", "project-1")]: "grove" },
        KEY,
        resolveThemeId,
      ),
    ).toBeNull();
    expect(resolveProjectThemeOverride({ [KEY]: "vanished" }, KEY, resolveThemeId)).toBeNull();
  });

  it("round-trips through storage and drops the key once cleared", () => {
    const set = withProjectThemeOverride({}, [KEY, "env-2:project-1"], "grove");
    expect(parseProjectThemeOverrides(serializeProjectThemeOverrides(set))).toEqual(set);
    const cleared = withProjectThemeOverride(set, [KEY, "env-2:project-1"], null);
    expect(cleared).toEqual({});
    expect(serializeProjectThemeOverrides(cleared)).toBeNull();
  });

  it("reads malformed storage as no overrides", () => {
    for (const raw of [null, "", "not json", "[]", "42", "null"]) {
      expect(parseProjectThemeOverrides(raw)).toEqual({});
    }
    expect(parseProjectThemeOverrides(JSON.stringify({ [KEY]: 7, other: "grove" }))).toEqual({
      other: "grove",
    });
  });
});
