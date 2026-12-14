import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";

import { PEON_PROJECT_CONFIG_REL } from "./peonPingCore.ts";

type Probe = "missing" | "symlink" | "file" | "directory" | "other";

/**
 * The config is git-excluded, so a new worktree needs a copy. Never fails, only logs. Symlinks on
 * either path are refused (repos control `.claude/`); an existing target, e.g. a committed one, stays.
 */
export const copyProjectPeonConfig = Effect.fn("copyProjectPeonConfig")(
  function* (fromRoot: string, toRoot: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const segments = PEON_PROJECT_CONFIG_REL.split("/");

    const probe = (candidate: string) =>
      fs.lstat(candidate).pipe(
        Effect.map((info): Probe => {
          if (info.type === "SymbolicLink") return "symlink";
          if (info.type === "File") return "file";
          if (info.type === "Directory") return "directory";
          return "other";
        }),
        Effect.catchIf(
          (error) => error.reason._tag === "NotFound",
          () => Effect.succeed<Probe>("missing"),
        ),
      );

    /** Kind of the config path under `root`; stops at the first missing or symlinked component. */
    const inspect = Effect.fn("copyProjectPeonConfig.inspect")(function* (root: string) {
      for (let index = 1; index <= segments.length; index++) {
        const candidate = path.join(root, ...segments.slice(0, index));
        const kind = yield* probe(candidate);
        if (kind === "missing" || kind === "symlink") return { kind, at: candidate };
        if (index === segments.length) return { kind, at: candidate };
        if (kind !== "directory") return { kind: "other" as const, at: candidate };
      }
      return { kind: "missing" as const, at: root };
    });

    const source = yield* inspect(fromRoot);
    if (source.kind === "missing") return;
    if (source.kind !== "file") {
      return yield* Effect.logWarning("peon-ping: not copying project config into worktree", {
        reason: source.kind === "symlink" ? "source symlink" : "source is not a regular file",
        path: source.at,
      });
    }

    const target = yield* inspect(toRoot);
    if (target.kind === "symlink") {
      return yield* Effect.logWarning("peon-ping: not copying project config into worktree", {
        reason: "target symlink",
        path: target.at,
      });
    }
    if (target.kind !== "missing") return;

    const contents = yield* fs.readFileString(source.at);
    yield* writeFileStringAtomically({
      filePath: path.join(toRoot, ...segments),
      contents,
    });
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("peon-ping: copying project config into worktree failed", cause),
  ),
);
