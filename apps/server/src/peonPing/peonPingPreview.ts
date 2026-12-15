// Reads a pack's preview sound for the peonPing.preview RPC, so every client can play it
// over its authenticated WebSocket, including bearer and DPoP clients.
import type {
  PeonPingPreview,
  PeonPingSoundEvent,
  PeonPingNotificationSoundInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import * as PeonPingService from "./PeonPingService.ts";

/** Pack sounds are short clips; base64 inflates them by a third on the wire. */
export const PEON_PING_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The service picks the file and refuses symlinks and paths outside the pack; this only
 * reads what it returns. Anything unreadable or over the cap is "no preview".
 */
export const readPeonPingPreview = Effect.fn("PeonPing.readPreview")(function* (
  pack: string,
  event?: PeonPingSoundEvent,
) {
  if (pack.includes("/") || pack.includes("\\")) return null;
  const service = yield* PeonPingService.PeonPingService;
  const preview = yield* service.previewFile(pack, event);
  if (preview === null) return null;
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(preview.path).pipe(Effect.orElseSucceed(() => null));
  if (info === null || info.type !== "File" || Number(info.size) > PEON_PING_PREVIEW_MAX_BYTES) {
    return null;
  }
  const bytes = yield* fs.readFile(preview.path).pipe(Effect.orElseSucceed(() => null));
  // The size can change between stat and read.
  if (bytes === null || bytes.byteLength > PEON_PING_PREVIEW_MAX_BYTES) return null;
  return {
    contentType: preview.contentType,
    base64: Buffer.from(bytes).toString("base64"),
  } satisfies PeonPingPreview;
});

export const readPeonPingNotificationSound = Effect.fn("PeonPing.readNotificationSound")(function* (
  input: PeonPingNotificationSoundInput,
) {
  const service = yield* PeonPingService.PeonPingService;
  const state = yield* service.projectState({ projectId: input.projectId });
  if (state.kind !== "on") return null;
  return yield* readPeonPingPreview(state.pack, input.event);
});
