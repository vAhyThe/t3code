/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId, type OrchestrationProjectShell } from "@t3tools/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Scope from "effect/Scope";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";

import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { buildProjectConfig, PEON_EXCLUDE_LINE, PEON_PROJECT_CONFIG_REL } from "./peonPingCore.ts";
import * as PeonPingService from "./PeonPingService.ts";
import { symlinksSupported } from "@t3tools/shared/testing/symlinks";

const PROJECT_ID = ProjectId.make("project:peon");
const GLOBAL_CONFIG = { active_pack: "glados", volume: 0.5 };

interface Fixture {
  readonly home: string;
  readonly peonDir: string;
  readonly root: string;
}

interface Options {
  /** Writes a fake peon install under `<home>/.claude/hooks/peon-ping`. */
  readonly installed?: boolean;
  /** Runs for `peon.sh packs install <name>`; the exit code is always 0. */
  readonly onInstall?: (
    pack: string,
    fixture: Fixture,
  ) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem>;
  readonly worktrees?: (fixture: Fixture) => ReadonlyArray<string>;
  readonly respond?: () => Response;
  /** Runs inside every project lookup, which setProject does while holding the project lock. */
  readonly onGetShell?: () => Effect.Effect<void>;
}

type TestServices =
  | PeonPingService.PeonPingService
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const writeInstalledPack = (peonDir: string, pack: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const packDir = `${peonDir}/packs/${pack}`;
    yield* fs.makeDirectory(`${packDir}/sounds`, { recursive: true });
    yield* fs.writeFileString(
      `${packDir}/openpeon.json`,
      JSON.stringify({
        name: pack,
        display_name: pack.toUpperCase(),
        categories: { "session.start": { sounds: [{ file: "sounds/a.mp3" }] } },
      }),
    );
    yield* fs.writeFileString(`${packDir}/sounds/a.mp3`, "mp3");
  });

const catalogResponse = () =>
  Response.json({
    packs: [
      { name: "glados", display_name: "GLADOS" },
      { name: "peon", display_name: "Peon" },
    ],
  });

const withPeon = <A, E>(
  options: Options,
  body: (fixture: Fixture, calls: { http: number }) => Effect.Effect<A, E, TestServices>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-home-" }));
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-root-" }));
    const peonDir = path.join(home, ".claude", "hooks", "peon-ping");
    const fixture: Fixture = { home, peonDir, root };
    if (options.installed !== false) {
      yield* fs.makeDirectory(peonDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(home, ".claude", "settings.json"),
        JSON.stringify({
          hooks: {
            Stop: [{ matcher: "", hooks: [{ type: "command", command: `${peonDir}/peon.sh` }] }],
          },
        }),
      );
      yield* fs.writeFileString(path.join(peonDir, "peon.sh"), "#!/bin/sh\n");
      yield* fs.writeFileString(path.join(peonDir, "config.json"), JSON.stringify(GLOBAL_CONFIG));
      yield* writeInstalledPack(peonDir, "glados");
    }

    const calls = { http: 0 };
    const realRunner = yield* ProcessRunner.make();
    const runner = ProcessRunner.ProcessRunner.of({
      run: (input) => {
        if (input.command === "git") return realRunner.run(input);
        if (input.command.endsWith("/peon.sh") && input.args[0] === "packs") {
          const install = options.onInstall?.(input.args[2]!, fixture) ?? Effect.void;
          return install.pipe(
            Effect.orDie,
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.as({
              stdout: "",
              stderr: "",
              code: ChildProcessSpawner.ExitCode(0),
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            }),
          );
        }
        return Effect.die(`unexpected command ${input.command}`);
      },
    });
    const shell = {
      id: PROJECT_ID,
      title: "Peon",
      workspaceRoot: root,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-11-10T00:00:00.000Z",
      updatedAt: "2026-11-10T00:00:00.000Z",
    } as unknown as OrchestrationProjectShell;
    const http = HttpClient.make((request) =>
      Effect.sync(() => {
        calls.http += 1;
        return HttpClientResponse.fromWeb(request, (options.respond ?? catalogResponse)());
      }),
    );

    const layer = Layer.effect(
      PeonPingService.PeonPingService,
      PeonPingService.makeWith({ homeDir: home }),
    ).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ProcessRunner.ProcessRunner, runner),
          Layer.succeed(HttpClient.HttpClient, http),
          Layer.mock(ProjectStore.ProjectStoreV2)({
            getShell: (id) =>
              (options.onGetShell?.() ?? Effect.void).pipe(
                Effect.as(id === PROJECT_ID ? Option.some(shell) : Option.none()),
              ),
          }),
          Layer.mock(GitVcsDriver.GitVcsDriver)({
            listWorktreePaths: () => Effect.succeed([...(options.worktrees?.(fixture) ?? [])]),
          }),
        ),
      ),
    );
    return yield* body(fixture, calls).pipe(Effect.provide(layer));
  }).pipe(Effect.scoped);

const service = PeonPingService.PeonPingService;

const readJson = (file: string) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.map((raw) => JSON.parse(raw) as unknown),
  );

const exists = (file: string) =>
  FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.exists(file)));

const git = (cwd: string, args: ReadonlyArray<string>) =>
  ProcessRunner.ProcessRunner.pipe(
    Effect.flatMap((runner) => runner.run({ command: "git", args: ["-C", cwd, ...args] })),
    Effect.provide(ProcessRunner.layer),
  );

it.layer(NodeServices.layer)("PeonPingService", (it) => {
  describe("status", () => {
    it.effect("reports a missing install as unavailable", () =>
      withPeon({ installed: false }, () =>
        Effect.gen(function* () {
          const status = yield* (yield* service).status;
          assert.isFalse(status.available);
          assert.isFalse("peonDir" in status);
        }),
      ),
    );

    it.effect("finds the install through the Claude hook", () =>
      withPeon({}, () =>
        Effect.gen(function* () {
          assert.deepStrictEqual(yield* (yield* service).status, {
            available: true,
            globalPack: "glados",
            globalEnabled: true,
          });
        }),
      ),
    );
  });

  describe("setProject", () => {
    it.effect("writes the managed config in a plain folder without creating .git", () =>
      withPeon({}, ({ root }) =>
        Effect.gen(function* () {
          const state = yield* (yield* service).setProject({
            projectId: PROJECT_ID,
            enabled: true,
            pack: "glados",
          });
          assert.deepStrictEqual(state, { kind: "on", pack: "glados", managed: true });
          assert.deepStrictEqual(
            yield* readJson(`${root}/${PEON_PROJECT_CONFIG_REL}`),
            buildProjectConfig(GLOBAL_CONFIG, "glados"),
          );
          assert.isFalse(yield* exists(`${root}/.git`));
        }),
      ),
    );

    it.effect("adds the git exclude line once", () =>
      withPeon({}, ({ root }) =>
        Effect.gen(function* () {
          yield* git(root, ["init", "--quiet"]);
          const peon = yield* service;
          yield* peon.setProject({ projectId: PROJECT_ID, enabled: true, pack: "glados" });
          yield* peon.setProject({ projectId: PROJECT_ID, enabled: true, pack: "glados" });
          const fs = yield* FileSystem.FileSystem;
          const exclude = yield* fs.readFileString(`${root}/.git/info/exclude`);
          assert.strictEqual(
            exclude.split("\n").filter((line) => line === PEON_EXCLUDE_LINE).length,
            1,
          );
        }),
      ),
    );

    it.effect("fails install_failed when the install leaves no pack files", () =>
      withPeon({}, ({ root }) =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(
            (yield* service).setProject({ projectId: PROJECT_ID, enabled: true, pack: "peon" }),
          );
          assert.strictEqual(error.code, "install_failed");
          assert.isFalse(yield* exists(`${root}/${PEON_PROJECT_CONFIG_REL}`));
        }),
      ),
    );

    it.effect("installs a missing pack before writing it", () =>
      withPeon(
        { onInstall: (pack, { peonDir }) => writeInstalledPack(peonDir, pack) },
        ({ root }) =>
          Effect.gen(function* () {
            yield* (yield* service).setProject({
              projectId: PROJECT_ID,
              enabled: true,
              pack: "peon",
            });
            const written = (yield* readJson(`${root}/${PEON_PROJECT_CONFIG_REL}`)) as Record<
              string,
              unknown
            >;
            assert.strictEqual(written.active_pack, "peon");
          }),
      ),
    );

    it.effect("leaves an unmanaged config alone unless overwrite is confirmed", () =>
      withPeon({}, ({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const file = `${root}/${PEON_PROJECT_CONFIG_REL}`;
          yield* fs.makeDirectory(`${root}/.claude/hooks/peon-ping`, { recursive: true });
          yield* fs.writeFileString(file, '{"active_pack":"peon"}');
          const peon = yield* service;

          const error = yield* Effect.flip(
            peon.setProject({ projectId: PROJECT_ID, enabled: false }),
          );
          assert.strictEqual(error.code, "unmanaged_config");
          // Messages reach clients, so they never carry host paths.
          assert.notInclude(error.message, root);
          assert.strictEqual(yield* fs.readFileString(file), '{"active_pack":"peon"}');

          yield* peon.setProject({
            projectId: PROJECT_ID,
            enabled: false,
            overwriteUnmanaged: true,
          });
          assert.isFalse(yield* exists(file));
        }),
      ),
    );

    it.effect("treats a hand-written disabled config as unmanaged", () =>
      withPeon({}, ({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const file = `${root}/${PEON_PROJECT_CONFIG_REL}`;
          yield* fs.makeDirectory(`${root}/.claude/hooks/peon-ping`, { recursive: true });
          yield* fs.writeFileString(file, '{"enabled":false}');
          const error = yield* Effect.flip(
            (yield* service).setProject({ projectId: PROJECT_ID, enabled: true, pack: "glados" }),
          );
          assert.strictEqual(error.code, "unmanaged_config");
          assert.strictEqual(yield* fs.readFileString(file), '{"enabled":false}');
        }),
      ),
    );

    it.effect("mirrors enable and disable into the project's worktrees", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const wt = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-wt-" }));
        yield* withPeon({ worktrees: ({ root }) => [root, wt] }, ({ root }) =>
          Effect.gen(function* () {
            const peon = yield* service;
            yield* peon.setProject({ projectId: PROJECT_ID, enabled: true, pack: "glados" });
            assert.strictEqual(
              yield* fs.readFileString(`${wt}/${PEON_PROJECT_CONFIG_REL}`),
              yield* fs.readFileString(`${root}/${PEON_PROJECT_CONFIG_REL}`),
            );
            yield* peon.setProject({ projectId: PROJECT_ID, enabled: false });
            assert.isFalse(yield* exists(`${wt}/${PEON_PROJECT_CONFIG_REL}`));
            assert.isFalse(yield* exists(`${root}/${PEON_PROJECT_CONFIG_REL}`));
          }),
        );
      }).pipe(Effect.scoped),
    );

    it.effect("confirming an overwrite leaves a worktree's own config alone", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const wt = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-wt-" }));
        yield* withPeon({ worktrees: ({ root }) => [root, wt] }, ({ root }) =>
          Effect.gen(function* () {
            for (const folder of [root, wt]) {
              yield* fs.makeDirectory(`${folder}/.claude/hooks/peon-ping`, { recursive: true });
              yield* fs.writeFileString(
                `${folder}/${PEON_PROJECT_CONFIG_REL}`,
                '{"active_pack":"peon"}',
              );
            }
            yield* (yield* service).setProject({
              projectId: PROJECT_ID,
              enabled: true,
              pack: "glados",
              overwriteUnmanaged: true,
            });
            assert.include((yield* readJson(`${root}/${PEON_PROJECT_CONFIG_REL}`)) as object, {
              active_pack: "glados",
              t3_managed: true,
            });
            assert.strictEqual(
              yield* fs.readFileString(`${wt}/${PEON_PROJECT_CONFIG_REL}`),
              '{"active_pack":"peon"}',
            );
          }),
        );
      }).pipe(Effect.scoped),
    );

    it.effect("serializes concurrent writes to one project", () =>
      Effect.gen(function* () {
        const entered = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        let lookups = 0;
        const onGetShell = () =>
          Effect.suspend(() => {
            lookups += 1;
            return lookups === 1
              ? Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(release)))
              : Effect.void;
          });
        yield* withPeon({ onGetShell }, () =>
          Effect.gen(function* () {
            const peon = yield* service;
            const enable = peon.setProject({
              projectId: PROJECT_ID,
              enabled: true,
              pack: "glados",
            });
            const first = yield* enable.pipe(Effect.forkChild({ startImmediately: true }));
            yield* Deferred.await(entered);
            // An unlocked second call would reach the lookup synchronously here.
            const second = yield* enable.pipe(Effect.forkChild({ startImmediately: true }));
            assert.strictEqual(lookups, 1);
            yield* Deferred.succeed(release, undefined);
            yield* Fiber.join(first);
            yield* Fiber.join(second);
            assert.strictEqual(lookups, 2);
          }),
        );
      }),
    );

    it.effect.skipIf(!symlinksSupported)("refuses a symlinked .claude directory", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-outside-" });
        yield* withPeon({}, ({ root }) =>
          Effect.gen(function* () {
            yield* fs.symlink(outside, `${root}/.claude`);
            const error = yield* Effect.flip(
              (yield* service).setProject({ projectId: PROJECT_ID, enabled: true, pack: "glados" }),
            );
            assert.strictEqual(error.code, "io");
            assert.include(error.message, "symlink");
            assert.notInclude(error.message, root);
            assert.notInclude(error.message, outside);
            assert.deepStrictEqual(yield* fs.readDirectory(outside), []);
          }),
        );
      }).pipe(Effect.scoped),
    );

    it.effect("fails project_not_found for an unknown project", () =>
      withPeon({}, () =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(
            (yield* service).setProject({
              projectId: ProjectId.make("project:missing"),
              enabled: true,
              pack: "glados",
            }),
          );
          assert.strictEqual(error.code, "project_not_found");
        }),
      ),
    );
  });

  describe("packs", () => {
    it.effect("falls back to installed packs when the catalog fails", () =>
      withPeon({ respond: () => new Response("nope", { status: 500 }) }, () =>
        Effect.gen(function* () {
          const result = yield* (yield* service).packs;
          assert.isNotNull(result.catalogError);
          assert.deepStrictEqual(
            result.packs.map((pack) => pack.name),
            ["glados"],
          );
        }),
      ),
    );

    it.effect("merges the catalog and caches it for an hour", () =>
      withPeon({}, (_, calls) =>
        Effect.gen(function* () {
          const peon = yield* service;
          const result = yield* peon.packs;
          assert.isNull(result.catalogError);
          assert.deepStrictEqual(
            result.packs.map((pack) => [pack.name, pack.installed]),
            [
              ["glados", true],
              ["peon", false],
            ],
          );
          yield* peon.packs;
          assert.strictEqual(calls.http, 1);
          yield* TestClock.adjust("61 minutes");
          yield* peon.packs;
          assert.strictEqual(calls.http, 2);
        }),
      ),
    );
  });

  it.effect("projectState reads a hand-written config by workspace root", () =>
    withPeon({}, ({ root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory(`${root}/.claude/hooks/peon-ping`, { recursive: true });
        yield* fs.writeFileString(`${root}/${PEON_PROJECT_CONFIG_REL}`, '{"active_pack":"peon"}');
        assert.deepStrictEqual(yield* (yield* service).projectState({ workspaceRoot: root }), {
          kind: "on",
          pack: "peon",
          managed: false,
        });
      }),
    ),
  );

  it.effect("projectState rejects a relative workspace root", () =>
    withPeon({}, () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          (yield* service).projectState({ workspaceRoot: "relative/project" }),
        );
        assert.strictEqual(error.code, "io");
        assert.strictEqual(error.message, "The workspace root must be an absolute path");
      }),
    ),
  );

  it.effect("setGlobalEnabled writes enabled and keeps the other keys", () =>
    withPeon({}, ({ peonDir }) =>
      Effect.gen(function* () {
        const status = yield* (yield* service).setGlobalEnabled(false);
        assert.isFalse(status.globalEnabled);
        assert.deepStrictEqual(yield* readJson(`${peonDir}/config.json`), {
          ...GLOBAL_CONFIG,
          enabled: false,
        });
      }),
    ),
  );

  it.effect.skipIf(!symlinksSupported)(
    "setGlobalEnabled writes through a symlinked global config and keeps the link",
    () =>
      withPeon({}, ({ home, peonDir }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const dotfile = `${home}/dotfiles/peon-config.json`;
          yield* fs.makeDirectory(`${home}/dotfiles`, { recursive: true });
          yield* fs.writeFileString(dotfile, JSON.stringify(GLOBAL_CONFIG));
          yield* fs.remove(`${peonDir}/config.json`);
          yield* fs.symlink(dotfile, `${peonDir}/config.json`);

          yield* (yield* service).setGlobalEnabled(false);
          assert.strictEqual((yield* fs.lstat(`${peonDir}/config.json`)).type, "SymbolicLink");
          assert.deepStrictEqual(yield* readJson(dotfile), { ...GLOBAL_CONFIG, enabled: false });
        }),
      ),
  );

  it.effect("previewFile serves only installed packs", () =>
    withPeon({}, ({ peonDir }) =>
      Effect.gen(function* () {
        const peon = yield* service;
        assert.deepStrictEqual(yield* peon.previewFile("glados"), {
          path: `${peonDir}/packs/glados/sounds/a.mp3`,
          contentType: "audio/mpeg",
        });
        assert.isNull(yield* peon.previewFile("../x"));
        if (symlinksSupported) {
          const fs = yield* FileSystem.FileSystem;
          const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-peon-sound-" });
          yield* fs.writeFileString(`${outside}/x.mp3`, "secret");
          yield* fs.remove(`${peonDir}/packs/glados/sounds/a.mp3`);
          yield* fs.symlink(`${outside}/x.mp3`, `${peonDir}/packs/glados/sounds/a.mp3`);
          assert.isNull(yield* peon.previewFile("glados"));
        }
        assert.isNull(yield* peon.previewFile("unknown"));
      }),
    ),
  );
  it.effect(
    "notification audio selects the event category, rotates clips and ignores the hook pause flag",
    () =>
      withPeon({}, ({ peonDir }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const peon = yield* service;
          const dir = `${peonDir}/packs/glados`;
          yield* fs.writeFileString(`${peonDir}/.paused`, "");
          yield* fs.writeFileString(`${dir}/sounds/b.mp3`, "mp3");
          yield* fs.writeFileString(
            `${dir}/openpeon.json`,
            JSON.stringify({
              categories: {
                "session.start": { sounds: [{ file: "sounds/a.mp3" }] },
                "task.complete": { sounds: [{ file: "sounds/b.mp3" }, { file: "sounds/a.mp3" }] },
              },
            }),
          );
          assert.strictEqual(
            (yield* peon.previewFile("glados", "task.complete"))?.path,
            `${dir}/sounds/b.mp3`,
          );
          assert.strictEqual(
            (yield* peon.previewFile("glados", "task.complete"))?.path,
            `${dir}/sounds/a.mp3`,
          );
          assert.isNull(yield* peon.previewFile("glados", "task.error"));
        }),
      ),
  );
});
