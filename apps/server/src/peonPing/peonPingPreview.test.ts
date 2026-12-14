import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as PeonPingService from "./PeonPingService.ts";
import { PEON_PING_PREVIEW_MAX_BYTES, readPeonPingPreview } from "./peonPingPreview.ts";

const SOUND_BYTES = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0xff]);

/** Runs the reader against a mocked service that maps pack names to files in a temp dir. */
const withPreviews = <A>(
  files: Readonly<Record<string, Uint8Array>>,
  run: (
    requested: string[],
  ) => Effect.Effect<A, never, PeonPingService.PeonPingService | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-preview-" });
    for (const [pack, bytes] of Object.entries(files)) {
      yield* fs.writeFile(path.join(dir, `${pack}.mp3`), bytes);
    }
    const requested: string[] = [];
    const service = Layer.mock(PeonPingService.PeonPingService)({
      previewFile: (pack: string) =>
        Effect.sync(() => {
          requested.push(pack);
          return pack in files
            ? { path: path.join(dir, `${pack}.mp3`), contentType: "audio/mpeg" }
            : null;
        }),
    });
    return yield* run(requested).pipe(Effect.provide(service));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("readPeonPingPreview", () => {
  it.effect("returns the content type and base64 of the real bytes", () =>
    withPreviews({ glados: SOUND_BYTES }, () =>
      Effect.gen(function* () {
        const preview = yield* readPeonPingPreview("glados");
        expect(preview).toEqual({
          contentType: "audio/mpeg",
          base64: Buffer.from(SOUND_BYTES).toString("base64"),
        });
      }),
    ),
  );

  it.effect("returns null for traversal names and unknown packs", () =>
    withPreviews({ glados: SOUND_BYTES }, (requested) =>
      Effect.gen(function* () {
        expect(yield* readPeonPingPreview("../etc")).toBeNull();
        expect(yield* readPeonPingPreview("a/b")).toBeNull();
        expect(yield* readPeonPingPreview("missing")).toBeNull();
        // Names with a path separator never reach the service.
        expect(requested).toEqual(["missing"]);
      }),
    ),
  );

  it.effect("returns null for a sound over the size cap", () =>
    withPreviews({ big: new Uint8Array(PEON_PING_PREVIEW_MAX_BYTES + 1) }, () =>
      Effect.gen(function* () {
        expect(yield* readPeonPingPreview("big")).toBeNull();
      }),
    ),
  );
});
