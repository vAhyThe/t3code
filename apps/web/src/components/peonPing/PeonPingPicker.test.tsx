import type { PeonPingPack, PeonPingPreview, PeonPingStatus } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildPeonPackList,
  filterPeonPacks,
  formatPeonPackSize,
  nextPeonPingDraftOnToggle,
} from "./peonPingPicker.logic";
import {
  createPeonPreviewPlayer,
  type PeonPreviewAudio,
  type PeonPreviewLoader,
} from "./usePeonPreview";

const STATUS: PeonPingStatus = {
  available: true,
  globalPack: "glados",
  globalEnabled: true,
};

const pack = (overrides: Partial<PeonPingPack> & { name: string }): PeonPingPack => ({
  displayName: overrides.name,
  language: "en",
  tags: [],
  installed: false,
  sizeBytes: null,
  previewUrl: null,
  ...overrides,
});

const GLADOS = pack({ name: "glados", displayName: "GLaDOS (Portal)", installed: true });
const PEASANT_CZ = pack({
  name: "peasant_cz",
  displayName: "Lidský rolník (CZ)",
  language: "cs",
  tags: ["warcraft"],
  installed: true,
});
const RON = pack({
  name: "ron_burgundy",
  displayName: "Ron Burgundy",
  sizeBytes: 600_000,
  previewUrl: "https://raw.githubusercontent.com/x/y/main/sounds/hi.mp3",
});
const PACKS = [GLADOS, PEASANT_CZ, RON];

describe("nextPeonPingDraftOnToggle", () => {
  it("prefills the global pack when turned on without one", () => {
    expect(nextPeonPingDraftOnToggle(true, { enabled: false, pack: null }, STATUS)).toEqual({
      enabled: true,
      pack: "glados",
    });
  });

  it("keeps a chosen pack and keeps it when turned off", () => {
    expect(nextPeonPingDraftOnToggle(true, { enabled: false, pack: "peon" }, STATUS)).toEqual({
      enabled: true,
      pack: "peon",
    });
    expect(nextPeonPingDraftOnToggle(false, { enabled: true, pack: "peon" }, STATUS)).toEqual({
      enabled: false,
      pack: "peon",
    });
  });
});

describe("filterPeonPacks", () => {
  it("ignores diacritics and case", () => {
    expect(filterPeonPacks(PACKS, "rolnik").map((p) => p.name)).toEqual(["peasant_cz"]);
    expect(filterPeonPacks(PACKS, "ROLNÍK").map((p) => p.name)).toEqual(["peasant_cz"]);
  });

  it("searches name, tags and language", () => {
    expect(filterPeonPacks(PACKS, "ron_b").map((p) => p.name)).toEqual(["ron_burgundy"]);
    expect(filterPeonPacks(PACKS, "warcraft").map((p) => p.name)).toEqual(["peasant_cz"]);
    expect(filterPeonPacks(PACKS, "cs").map((p) => p.name)).toEqual(["peasant_cz"]);
    expect(filterPeonPacks(PACKS, "  ")).toHaveLength(3);
  });
});

describe("buildPeonPackList", () => {
  it("keeps installed packs selectable and reports the catalog error", () => {
    const list = buildPeonPackList({
      result: { packs: [GLADOS, PEASANT_CZ], catalogError: "fetch failed" },
      queryError: null,
      tab: "installed",
      query: "",
    });
    expect(list.notice).toBe("catalogError");
    expect(list.items.map((p) => p.name)).toEqual(["glados", "peasant_cz"]);
    expect(list.installedCount).toBe(2);
    expect(list.allCount).toBe(2);
  });

  it("splits installed and all and caps the rendered rows", () => {
    const many = Array.from({ length: 250 }, (_, index) => pack({ name: `p${index}` }));
    const all = buildPeonPackList({
      result: { packs: [GLADOS, ...many], catalogError: null },
      queryError: null,
      tab: "all",
      query: "",
    });
    expect(all.notice).toBeNull();
    expect(all.installedCount).toBe(1);
    expect(all.allCount).toBe(251);
    expect(all.items).toHaveLength(100);

    const installed = buildPeonPackList({
      result: { packs: [GLADOS, ...many], catalogError: null },
      queryError: null,
      tab: "installed",
      query: "",
    });
    expect(installed.items.map((p) => p.name)).toEqual(["glados"]);
  });

  it("reports loading before the first result", () => {
    const list = buildPeonPackList({
      result: null,
      queryError: null,
      tab: "all",
      query: "",
    });
    expect(list.notice).toBe("loading");
    expect(list.items).toEqual([]);
  });
});

describe("formatPeonPackSize", () => {
  it("uses the locale decimal separator", () => {
    expect(formatPeonPackSize(400_000, "cs")).toBe("0,4 MB");
    expect(formatPeonPackSize(600_000, "en")).toBe("0.6 MB");
    expect(formatPeonPackSize(null, "en")).toBeNull();
  });
});

class FakeAudio implements PeonPreviewAudio {
  src = "";
  paused = true;
  private endedListener: (() => void) | null = null;
  play = vi.fn(() => {
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  addEventListener(_type: "ended" | "error", listener: () => void) {
    this.endedListener = listener;
  }
  removeEventListener() {
    this.endedListener = null;
  }
  end() {
    this.endedListener?.();
  }
}

describe("createPeonPreviewPlayer", () => {
  const makePlayer = (
    loadInstalled: PeonPreviewLoader = vi.fn(async (): Promise<PeonPingPreview | null> => null),
  ) => {
    const audios: FakeAudio[] = [];
    const revoked: string[] = [];
    let nextUrl = 0;
    const inner = createPeonPreviewPlayer({
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
      createObjectUrl: () => `blob:${++nextUrl}`,
      revokeObjectUrl: (url) => revoked.push(url),
    });
    const player = { ...inner, play: (target: PeonPingPack) => inner.play(target, loadInstalled) };
    return { player, audios, revoked };
  };

  it("stops the first preview when a second one starts, on one audio element", async () => {
    const { player, audios } = makePlayer();
    await player.play(RON);
    await player.play({ ...RON, name: "other", previewUrl: "https://example.com/b.mp3" });

    expect(audios).toHaveLength(1);
    expect(audios[0]!.pause).toHaveBeenCalled();
    expect(audios[0]!.src).toBe("https://example.com/b.mp3");
    expect(audios[0]!.play).toHaveBeenCalledTimes(2);
    expect(player.getPlaying()).toBe("other");
  });

  it("plays an installed pack from the decoded rpc bytes and revokes the url on stop", async () => {
    const loadInstalled = vi.fn(async (): Promise<PeonPingPreview | null> => ({
      contentType: "audio/wav",
      base64: btoa("RIFF"),
    }));
    const { player, audios, revoked } = makePlayer(loadInstalled);
    await player.play(GLADOS);

    expect(loadInstalled).toHaveBeenCalledWith("glados");
    expect(audios[0]!.src).toBe("blob:1");
    expect(player.getPlaying()).toBe("glados");

    player.stop();
    expect(revoked).toEqual(["blob:1"]);
    expect(player.getPlaying()).toBeNull();
  });

  it("stays silent when the server has no preview", async () => {
    const { player, audios } = makePlayer();
    await player.play(GLADOS);
    expect(audios[0]?.play ?? vi.fn()).not.toHaveBeenCalled();
    expect(player.getPlaying()).toBeNull();
  });

  it("ignores a slow installed preview once another one started", async () => {
    let resolveSlow: (value: { contentType: string; base64: string }) => void = () => {};
    const loadInstalled = vi.fn(
      () =>
        new Promise<{ contentType: string; base64: string } | null>((resolve) => {
          resolveSlow = resolve;
        }),
    );
    const { player, audios, revoked } = makePlayer(loadInstalled);
    const slow = player.play(GLADOS);
    await player.play(RON);
    resolveSlow({ contentType: "audio/wav", base64: btoa("RIFF") });
    await slow;

    expect(audios[0]!.src).toBe(RON.previewUrl);
    expect(player.getPlaying()).toBe("ron_burgundy");
    expect(revoked).toEqual([]);
  });

  it("clears the playing pack when the sound ends", async () => {
    const { player, audios } = makePlayer();
    const listener = vi.fn();
    player.subscribe(listener);
    await player.play(RON);
    audios[0]!.end();
    expect(player.getPlaying()).toBeNull();
    expect(listener).toHaveBeenCalled();
  });
});
