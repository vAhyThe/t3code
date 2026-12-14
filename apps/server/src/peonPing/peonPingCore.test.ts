import { describe, expect, it } from "@effect/vitest";

import {
  buildProjectConfig,
  catalogPreviewUrl,
  mergePacks,
  parseCatalog,
  parseInstalledPack,
  parseProjectState,
  withExcludeLine,
} from "./peonPingCore.ts";

describe("parseProjectState", () => {
  it("maps raw project config to a state", () => {
    expect(parseProjectState(null)).toEqual({ kind: "off" });
    expect(parseProjectState('{"enabled":false,"active_pack":"glados"}')).toEqual({
      kind: "off",
      managed: false,
    });
    expect(parseProjectState('{"enabled":false,"t3_managed":true}')).toEqual({ kind: "off" });
    expect(parseProjectState('{"active_pack":"peon","t3_managed":true}')).toEqual({
      kind: "on",
      pack: "peon",
      managed: true,
    });
    expect(parseProjectState('{"active_pack":"peon"}')).toEqual({
      kind: "on",
      pack: "peon",
      managed: false,
    });
    expect(parseProjectState("{nope")).toEqual({ kind: "unreadable" });
    expect(parseProjectState('{"enabled":true}')).toEqual({ kind: "unreadable" });
  });
});

describe("buildProjectConfig", () => {
  it("copies the global config and pins a fixed managed pack", () => {
    expect(
      buildProjectConfig(
        {
          volume: 0.3,
          enabled: false,
          pack_rotation: ["a"],
          pack_rotation_mode: "agentskill",
          categories: { x: true },
        },
        "peon",
      ),
    ).toStrictEqual({
      volume: 0.3,
      enabled: true,
      pack_rotation: [],
      pack_rotation_mode: "random",
      categories: { x: true },
      active_pack: "peon",
      t3_managed: true,
    });
  });
});

describe("catalogPreviewUrl", () => {
  it("builds a raw GitHub URL for the first preview sound", () => {
    expect(
      catalogPreviewUrl({
        source_repo: "a/b",
        source_ref: "v1",
        source_path: "p",
        preview_sounds: ["x.wav"],
      }),
    ).toBe("https://raw.githubusercontent.com/a/b/v1/p/sounds/x.wav");
    expect(
      catalogPreviewUrl({ source_repo: "a/b", source_ref: "v1", preview_sounds: ["x.wav"] }),
    ).toBe("https://raw.githubusercontent.com/a/b/v1/sounds/x.wav");
    expect(
      catalogPreviewUrl({ source_repo: "a/b", source_ref: "v1", preview_sounds: [] }),
    ).toBeNull();
  });
});

describe("parseCatalog", () => {
  it("drops entries without a name and returns [] for non-objects", () => {
    const packs = parseCatalog({
      packs: [
        {
          name: "peon",
          display_name: "Peon",
          language: "en",
          tags: ["warcraft"],
          total_size_bytes: 1234,
          source_repo: "a/b",
          source_ref: "v1",
          preview_sounds: ["x.wav"],
        },
        { display_name: "Nameless" },
      ],
    });
    expect(packs).toEqual([
      {
        name: "peon",
        displayName: "Peon",
        language: "en",
        tags: ["warcraft"],
        installed: false,
        sizeBytes: 1234,
        previewUrl: "https://raw.githubusercontent.com/a/b/v1/sounds/x.wav",
      },
    ]);
    expect(parseCatalog("nope")).toEqual([]);
    expect(parseCatalog(null)).toEqual([]);
  });
});

describe("parseInstalledPack", () => {
  it("names the pack by its directory, as peon.sh resolves it, and rejects invalid JSON", () => {
    expect(
      parseInstalledPack("glados", '{"name":"glados-v2","display_name":"GLaDOS","language":"en"}'),
    ).toEqual({
      name: "glados",
      displayName: "GLaDOS",
      language: "en",
      tags: [],
      installed: true,
      sizeBytes: null,
      previewUrl: null,
    });
    expect(parseInstalledPack("glados", "{nope")).toBeNull();
  });
});

describe("mergePacks", () => {
  it("marks catalog packs installed and keeps catalog size and preview", () => {
    const installed = [parseInstalledPack("peon", '{"display_name":"Peon"}')!];
    const catalog = parseCatalog({
      packs: [
        {
          name: "peon",
          display_name: "Peon",
          total_size_bytes: 99,
          source_repo: "a/b",
          source_ref: "v1",
          preview_sounds: ["x.wav"],
        },
        { name: "axe", display_name: "Axe" },
      ],
    });
    expect(mergePacks(installed, catalog)).toEqual([
      {
        name: "axe",
        displayName: "Axe",
        language: null,
        tags: [],
        installed: false,
        sizeBytes: null,
        previewUrl: null,
      },
      {
        name: "peon",
        displayName: "Peon",
        language: null,
        tags: [],
        installed: true,
        sizeBytes: 99,
        previewUrl: "https://raw.githubusercontent.com/a/b/v1/sounds/x.wav",
      },
    ]);
  });
});

describe("withExcludeLine", () => {
  it("appends the exclude line once", () => {
    expect(withExcludeLine("a\n")).toBe("a\n.claude/hooks/peon-ping/\n");
    expect(withExcludeLine("a")).toBe("a\n.claude/hooks/peon-ping/\n");
    expect(withExcludeLine("a\n.claude/hooks/peon-ping/\n")).toBeNull();
  });
});
