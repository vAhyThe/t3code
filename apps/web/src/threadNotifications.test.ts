import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const SOUND_SECONDS = 0.6;

const audio = { currentTime: 0, started: 0, decodedBytes: [] as number[] };

class FakeAudioContext {
  state = "running";
  destination = {};
  get currentTime() {
    return audio.currentTime;
  }
  resume() {
    return Promise.resolve();
  }
  decodeAudioData(bytes: ArrayBuffer) {
    audio.decodedBytes.push(bytes.byteLength);
    return Promise.resolve({ duration: SOUND_SECONDS });
  }
  createBufferSource() {
    return {
      buffer: null,
      connect() {},
      start() {
        audio.started += 1;
      },
    };
  }
}

async function loadUnlocked() {
  const notifications = await import("./threadNotifications");
  notifications.unlockNotificationAudio();
  return notifications;
}

beforeEach(() => {
  vi.resetModules();
  audio.currentTime = 0;
  audio.started = 0;
  audio.decodedBytes = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("playNotificationSound", () => {
  it("preloads both sounds on unlock and reuses them for playback", async () => {
    const { unlockNotificationAudio, playNotificationSound } = await loadUnlocked();
    expect(fetch).toHaveBeenCalledTimes(2);
    unlockNotificationAudio();
    await playNotificationSound("completion", () => true);
    await playNotificationSound("input", () => true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(audio.started).toBe(2);
  });
});

it("replaces the standard alert with project audio and keeps different projects separate", async () => {
  const { playNotificationSound } = await loadUnlocked();
  const load = vi.fn(async () => ({ contentType: "audio/mpeg", base64: "SURBAA==" }));
  await playNotificationSound("completion", () => true, { key: "project-a", load });
  await playNotificationSound("completion", () => true, { key: "project-b", load });
  expect(audio.decodedBytes.filter((size) => size === 4)).toHaveLength(2);
  expect(audio.started).toBe(2);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("falls back to the standard alert when project audio cannot be loaded", async () => {
  const { playNotificationSound } = await loadUnlocked();
  await playNotificationSound("completion", () => true, {
    key: "project",
    load: async () => {
      throw new Error("offline");
    },
  });
  expect(audio.started).toBe(1);
});
it("does not play a delayed project alert after notifications have been muted", async () => {
  const { playNotificationSound } = await loadUnlocked();
  let enabled = true;
  await playNotificationSound("completion", () => enabled, {
    key: "project",
    load: async () => {
      enabled = false;
      return { contentType: "audio/mpeg", base64: "SURBAA==" };
    },
  });
  expect(audio.started).toBe(0);
});
