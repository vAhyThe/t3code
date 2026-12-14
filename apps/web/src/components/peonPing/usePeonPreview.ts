import type { EnvironmentId, PeonPingPack, PeonPingPreview } from "@t3tools/contracts";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useAtomCommand } from "../../state/use-atom-command";
import { serverEnvironment } from "../../state/server";

/** The slice of HTMLAudioElement the player uses, so tests can pass a fake. */
export interface PeonPreviewAudio {
  src: string;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: "ended" | "error", listener: () => void): void;
  removeEventListener(type: "ended" | "error", listener: () => void): void;
}

export interface PeonPreviewPlayerDeps {
  readonly createAudio: () => PeonPreviewAudio;
  readonly createObjectUrl: (blob: Blob) => string;
  readonly revokeObjectUrl: (url: string) => void;
}

/** Installed packs without a catalog URL; the bytes come over the authenticated RPC. */
export type PeonPreviewLoader = (pack: string) => Promise<PeonPingPreview | null>;

export interface PeonPreviewPlayer {
  play(pack: PeonPingPack, loadInstalled: PeonPreviewLoader): Promise<void>;
  stop(): void;
  dispose(): void;
  getPlaying(): string | null;
  subscribe(listener: () => void): () => void;
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** One audio element for the whole picker: a new preview always stops the previous one. */
export function createPeonPreviewPlayer(deps: PeonPreviewPlayerDeps): PeonPreviewPlayer {
  let audio: PeonPreviewAudio | null = null;
  let objectUrl: string | null = null;
  let playing: string | null = null;
  // Bumped by every play and stop, so a slow RPC answer cannot start a stale sound.
  let generation = 0;
  const listeners = new Set<() => void>();

  const setPlaying = (next: string | null) => {
    if (playing === next) return;
    playing = next;
    for (const listener of listeners) listener();
  };
  const onFinished = () => setPlaying(null);

  const ensureAudio = () => {
    if (audio === null) {
      audio = deps.createAudio();
      audio.addEventListener("ended", onFinished);
      audio.addEventListener("error", onFinished);
    }
    return audio;
  };

  const halt = () => {
    generation += 1;
    if (audio !== null) {
      audio.pause();
      audio.src = "";
    }
    if (objectUrl !== null) {
      deps.revokeObjectUrl(objectUrl);
      objectUrl = null;
    }
  };

  const start = async (name: string, src: string, ownedUrl: string | null) => {
    const element = ensureAudio();
    element.src = src;
    objectUrl = ownedUrl;
    setPlaying(name);
    const token = generation;
    try {
      await element.play();
    } catch {
      // Autoplay refusals and undecodable files: the preview simply stays silent.
      if (token === generation) setPlaying(null);
    }
  };

  return {
    async play(pack, loadInstalled) {
      halt();
      setPlaying(null);
      const token = generation;
      if (pack.previewUrl !== null) {
        await start(pack.name, pack.previewUrl, null);
        return;
      }
      if (!pack.installed) return;
      let preview: PeonPingPreview | null;
      try {
        preview = await loadInstalled(pack.name);
      } catch {
        return;
      }
      if (preview === null || token !== generation) return;
      let url: string;
      try {
        url = deps.createObjectUrl(
          new Blob([decodeBase64(preview.base64)], { type: preview.contentType }),
        );
      } catch {
        return;
      }
      await start(pack.name, url, url);
    },
    stop() {
      halt();
      setPlaying(null);
    },
    // Reusable afterwards: the next play makes a new audio element (StrictMode remounts).
    dispose() {
      halt();
      if (audio !== null) {
        audio.removeEventListener("ended", onFinished);
        audio.removeEventListener("error", onFinished);
        audio = null;
      }
      setPlaying(null);
    },
    getPlaying: () => playing,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface PeonPreview {
  play(pack: PeonPingPack): void;
  stop(): void;
  playing: string | null;
}

/** Plays pack previews in this client, so it works for remote environments too. */
export function usePeonPreview(environmentId: EnvironmentId): PeonPreview {
  const loadPreview = useAtomCommand(serverEnvironment.peonPingPreview, { reportFailure: false });
  const [player] = useState(() =>
    createPeonPreviewPlayer({
      createAudio: () => new Audio(),
      createObjectUrl: (blob) => URL.createObjectURL(blob),
      revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    }),
  );
  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, player.getPlaying);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the audio element and its object URL are held until unmount
  useEffect(() => () => player.dispose(), [player]);

  return {
    play: (pack) =>
      void player.play(pack, async (name) => {
        const result = await loadPreview({ environmentId, input: { pack: name } });
        return result._tag === "Success" ? result.value : null;
      }),
    stop: () => player.stop(),
    playing,
  };
}
