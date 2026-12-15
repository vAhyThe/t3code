// Per-project peon-ping: the config file on disk is the source of truth, nothing is stored in T3.
import {
  PeonPingError,
  type PeonPingErrorCode,
  type PeonPingPack,
  type PeonPingPacksResult,
  type PeonPingProjectState,
  type PeonPingSetProjectInput,
  type PeonPingStatus,
  type PeonPingSoundEvent,
  type ProjectId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import {
  buildProjectConfig,
  mergePacks,
  parseCatalog,
  parseInstalledPack,
  parseProjectState,
  PEON_CATALOG_URL,
  PEON_PROJECT_CONFIG_REL,
  withExcludeLine,
} from "./peonPingCore.ts";

const CATALOG_TTL_MS = 60 * 60 * 1000;
const CATALOG_TIMEOUT = "10 seconds";
const INSTALL_TIMEOUT = "60 seconds";
const GIT_TIMEOUT = "5 seconds";
// Pack names come from clients and end up in paths and argv.
const PACK_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

const AUDIO_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseRecord = (raw: string): JsonRecord | null => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const isManagedRaw = (raw: string) => parseRecord(raw)?.t3_managed === true;

const encodeConfig = (config: JsonRecord) => `${JSON.stringify(config, null, 2)}\n`;

const peonError = (code: PeonPingErrorCode, message: string) =>
  new PeonPingError({ code, message });

/**
 * Error messages reach clients, so they stay generic: no fs messages, no host paths.
 * The cause and any path go to the server log instead.
 */
const failIo = (message: string, details?: Record<string, unknown>) => (cause: unknown) =>
  Effect.logWarning(`peon-ping: ${message}`, { cause, ...details }).pipe(
    Effect.andThen(Effect.fail(peonError("io", message))),
  );

const UNMANAGED_MESSAGE = "The project's peon-ping config was not written by T3 Code";

/** Every hook command in Claude settings.json, in file order. */
const hookCommands = (settings: unknown): ReadonlyArray<string> => {
  if (!isRecord(settings) || !isRecord(settings.hooks)) return [];
  const commands: string[] = [];
  for (const matchers of Object.values(settings.hooks)) {
    if (!Array.isArray(matchers)) continue;
    for (const matcher of matchers) {
      if (!isRecord(matcher) || !Array.isArray(matcher.hooks)) continue;
      for (const hook of matcher.hooks) {
        if (isRecord(hook) && typeof hook.command === "string") commands.push(hook.command);
      }
    }
  }
  return commands;
};

/** The peon.sh path from a hook command such as `/x/peon.sh` or `bash "~/x/peon.sh"`. */
const peonScriptFromCommand = (command: string, homeDir: string): string | null => {
  const last = command.trim().split(/\s+/u).at(-1);
  if (last === undefined) return null;
  const unquoted = last.replace(/^["']|["']$/gu, "");
  if (!unquoted.endsWith("/peon.sh")) return null;
  if (unquoted.startsWith("~/")) return `${homeDir}${unquoted.slice(1)}`;
  if (unquoted.startsWith("$HOME/")) return `${homeDir}${unquoted.slice(5)}`;
  return unquoted;
};

interface PeonInstall {
  readonly peonDir: string;
  readonly script: string | null;
}

type ProjectTarget = { readonly projectId: ProjectId } | { readonly workspaceRoot: string };

export class PeonPingService extends Context.Service<
  PeonPingService,
  {
    readonly status: Effect.Effect<PeonPingStatus>;
    readonly packs: Effect.Effect<PeonPingPacksResult>;
    /** `workspaceRoot` serves the add-project dialog, before the project exists. */
    readonly projectState: (
      target: ProjectTarget,
    ) => Effect.Effect<PeonPingProjectState, PeonPingError>;
    readonly setProject: (
      input: PeonPingSetProjectInput,
    ) => Effect.Effect<PeonPingProjectState, PeonPingError>;
    readonly setGlobalEnabled: (enabled: boolean) => Effect.Effect<PeonPingStatus, PeonPingError>;
    /** A sound from an installed pack, for the client-side preview; null for anything else. */
    readonly previewFile: (
      pack: string,
      event?: PeonPingSoundEvent,
    ) => Effect.Effect<{ readonly path: string; readonly contentType: string } | null>;
  }
>()("t3/peonPing/PeonPingService") {}

/** Test seam: `homeDir` and `claudeConfigDir` replace the host's home and CLAUDE_CONFIG_DIR. */
export const makeWith = Effect.fn("PeonPingService.makeWith")(function* (options: {
  readonly homeDir: string;
  readonly claudeConfigDir?: string | undefined;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const httpClient = yield* HttpClient.HttpClient;
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const projectStore = yield* ProjectStore.ProjectStoreV2;
  const git = yield* GitVcsDriver.GitVcsDriver;

  const homeDir = options.homeDir;
  const claudeDir = path.resolve(options.claudeConfigDir ?? path.join(homeDir, ".claude"));

  const readOptional = (file: string) =>
    fs.readFileString(file).pipe(
      Effect.map((raw): string | null => raw),
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(null),
      ),
    );

  const isDirectory = (dir: string) =>
    fs.stat(dir).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    );

  const writeAtomic = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );

  // Same order as peon.sh: script dir, then ~/.openpeon, then the Claude hooks dir; each needs packs/.
  const detect: Effect.Effect<PeonInstall | null> = Effect.gen(function* () {
    const settingsRaw = yield* readOptional(path.join(claudeDir, "settings.json")).pipe(
      Effect.orElseSucceed(() => null),
    );
    const settings = settingsRaw === null ? null : parseRecord(settingsRaw);
    const script =
      hookCommands(settings)
        .map((command) => peonScriptFromCommand(command, homeDir))
        .find((candidate) => candidate !== null) ?? null;
    const candidates = [
      ...(script === null ? [] : [path.dirname(script)]),
      path.join(homeDir, ".openpeon"),
      path.join(claudeDir, "hooks", "peon-ping"),
    ];
    for (const peonDir of candidates) {
      if (!(yield* isDirectory(path.join(peonDir, "packs")))) continue;
      const ownScript = path.join(peonDir, "peon.sh");
      const fallbackScript = (yield* fs.exists(ownScript).pipe(Effect.orElseSucceed(() => false)))
        ? ownScript
        : null;
      return { peonDir, script: script ?? fallbackScript };
    }
    return null;
  });

  const requireInstall = detect.pipe(
    Effect.filterOrFail(
      (install): install is PeonInstall => install !== null,
      () => peonError("not_available", "peon-ping is not installed"),
    ),
  );

  const readGlobalConfig = (peonDir: string) =>
    readOptional(path.join(peonDir, "config.json")).pipe(
      Effect.map((raw) => (raw === null ? {} : parseRecord(raw))),
      Effect.orElseSucceed(() => null),
    );

  const statusFor = Effect.fn("PeonPingService.statusFor")(function* (install: PeonInstall | null) {
    if (install === null) {
      return { available: false, globalPack: null, globalEnabled: false };
    }
    const config = (yield* readGlobalConfig(install.peonDir)) ?? {};
    const pack = config.active_pack;
    return {
      available: true,
      globalPack: typeof pack === "string" && pack.length > 0 ? pack : null,
      globalEnabled: config.enabled !== false,
    } satisfies PeonPingStatus;
  });

  const status: PeonPingService["Service"]["status"] = detect.pipe(
    Effect.flatMap(statusFor),
    Effect.withSpan("PeonPingService.status"),
  );

  const packDir = (peonDir: string, pack: string) => path.join(peonDir, "packs", pack);

  const listInstalled = Effect.fn("PeonPingService.listInstalled")(function* (peonDir: string) {
    const names = yield* fs
      .readDirectory(path.join(peonDir, "packs"))
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
    const packs: PeonPingPack[] = [];
    for (const name of names) {
      if (!PACK_NAME.test(name)) continue;
      const raw = yield* fs
        .readFileString(path.join(packDir(peonDir, name), "openpeon.json"))
        .pipe(Effect.orElseSucceed(() => null));
      const pack = raw === null ? null : parseInstalledPack(name, raw);
      if (pack !== null) packs.push(pack);
    }
    return packs;
  });

  /** Installed means openpeon.json plus at least one file in sounds/, as the exit code says nothing. */
  const isInstalled = Effect.fn("PeonPingService.isInstalled")(function* (
    peonDir: string,
    pack: string,
  ) {
    const dir = packDir(peonDir, pack);
    if (
      !(yield* fs.exists(path.join(dir, "openpeon.json")).pipe(Effect.orElseSucceed(() => false)))
    ) {
      return false;
    }
    const sounds = yield* fs
      .readDirectory(path.join(dir, "sounds"))
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
    return sounds.length > 0;
  });

  let catalogCache: {
    readonly fetchedAtMs: number;
    readonly packs: ReadonlyArray<PeonPingPack>;
  } | null = null;
  const catalogSemaphore = yield* Semaphore.make(1);

  const catalog = catalogSemaphore.withPermits(1)(
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (
        catalogCache !== null &&
        now >= catalogCache.fetchedAtMs &&
        now - catalogCache.fetchedAtMs < CATALOG_TTL_MS
      ) {
        return { packs: catalogCache.packs, error: null };
      }
      return yield* httpClient.get(PEON_CATALOG_URL).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.json),
        Effect.timeout(CATALOG_TIMEOUT),
        Effect.map((json) => {
          const packs = parseCatalog(json);
          catalogCache = { fetchedAtMs: now, packs };
          return { packs, error: null as string | null };
        }),
        Effect.catch((cause) =>
          Effect.logWarning("peon-ping catalog fetch failed", cause).pipe(
            Effect.as({
              packs: [] as ReadonlyArray<PeonPingPack>,
              error: "The peon-ping catalog is unavailable.",
            }),
          ),
        ),
      );
    }),
  );

  const packs: PeonPingService["Service"]["packs"] = Effect.gen(function* () {
    const install = yield* detect;
    const installed = install === null ? [] : yield* listInstalled(install.peonDir);
    const fromCatalog = yield* catalog;
    return { packs: mergePacks(installed, fromCatalog.packs), catalogError: fromCatalog.error };
  }).pipe(Effect.withSpan("PeonPingService.packs"));

  const resolveRoot = (target: ProjectTarget) =>
    "workspaceRoot" in target
      ? path.isAbsolute(target.workspaceRoot)
        ? Effect.succeed(target.workspaceRoot)
        : Effect.fail(peonError("io", "The workspace root must be an absolute path"))
      : projectStore.getShell(target.projectId).pipe(
          Effect.catch(failIo("Could not read the project")),
          Effect.flatMap((shell) =>
            shell._tag === "Some"
              ? Effect.succeed(shell.value.workspaceRoot)
              : Effect.fail(peonError("project_not_found", `Unknown project ${target.projectId}`)),
          ),
        );

  const configPath = (root: string) => path.join(root, PEON_PROJECT_CONFIG_REL);

  const isWithin = (candidate: string, root: string) => {
    const relative = path.relative(root, candidate);
    return (
      relative === "" ||
      (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
    );
  };

  const CONFIG_COMPONENTS = PEON_PROJECT_CONFIG_REL.split("/").map((_, index, parts) =>
    parts.slice(0, index + 1).join("/"),
  );

  /**
   * Cloned repos control `.claude/`; a symlinked component could redirect a write or delete
   * outside the folder. Missing components are fine, the write creates real directories.
   */
  const assertNoSymlinks = Effect.fn("PeonPingService.assertNoSymlinks")(function* (root: string) {
    let deepestExisting = root;
    for (const component of CONFIG_COMPONENTS) {
      const candidate = path.join(root, component);
      const info = yield* fs.lstat(candidate).pipe(
        Effect.map((value): FileSystem.File.Info | null => value),
        Effect.catchIf(
          (error) => error.reason._tag === "NotFound",
          () => Effect.succeed(null),
        ),
        Effect.catch(failIo("Could not inspect the project config path", { path: candidate })),
      );
      if (info === null) break;
      if (info.type === "SymbolicLink") {
        return yield* failIo("Refusing to follow a symlink in the project config path", {
          path: candidate,
        })(null);
      }
      if (candidate !== configPath(root)) deepestExisting = candidate;
    }
    const realRoot = yield* fs
      .realPath(root)
      .pipe(Effect.catch(failIo("Could not resolve the project folder", { path: root })));
    const realParent = yield* fs
      .realPath(deepestExisting)
      .pipe(
        Effect.catch(
          failIo("Could not resolve the project config path", { path: deepestExisting }),
        ),
      );
    if (!isWithin(realParent, realRoot)) {
      return yield* failIo("Refusing to write outside the project folder", {
        root,
        resolved: realParent,
      })(null);
    }
  });

  const readProjectRaw = (root: string) =>
    readOptional(configPath(root)).pipe(
      Effect.catch(failIo("Could not read the project's peon-ping config", { root })),
    );

  const projectState: PeonPingService["Service"]["projectState"] = Effect.fn(
    "PeonPingService.projectState",
  )(function* (target) {
    const root = yield* resolveRoot(target);
    return parseProjectState(yield* readProjectRaw(root));
  });

  // Git reports a relative common dir from the physical cwd.
  const ensureGitExclude = Effect.fn("PeonPingService.ensureGitExclude")(
    function* (root: string) {
      const result = yield* processRunner
        .run({
          command: "git",
          args: ["rev-parse", "--git-common-dir"],
          cwd: root,
          timeout: GIT_TIMEOUT,
        })
        .pipe(Effect.orElseSucceed(() => null));
      const output = result?.stdout.trim() ?? "";
      if (result === null || result.code !== 0 || output.length === 0) return;
      const physicalRoot = yield* fs.realPath(root).pipe(Effect.orElseSucceed(() => root));
      const commonDir = path.isAbsolute(output) ? output : path.resolve(physicalRoot, output);
      const excludePath = path.join(commonDir, "info", "exclude");
      const existing = (yield* readOptional(excludePath)) ?? "";
      const next = withExcludeLine(existing);
      if (next === null) return;
      yield* writeAtomic(excludePath, next);
    },
    Effect.catch((cause) => Effect.logWarning("peon-ping git exclude failed", cause)),
  );

  /** Writes or deletes one folder's config; null contents deletes. Unmanaged files need `overwrite`. */
  const applyToFolder = Effect.fn("PeonPingService.applyToFolder")(function* (
    root: string,
    contents: string | null,
    overwrite: boolean,
  ) {
    yield* assertNoSymlinks(root);
    const raw = yield* readProjectRaw(root);
    if (raw !== null && !overwrite && !isManagedRaw(raw)) {
      return yield* peonError("unmanaged_config", UNMANAGED_MESSAGE);
    }
    if (contents === null) {
      if (raw === null) return;
      yield* fs
        .remove(configPath(root))
        .pipe(Effect.catch(failIo("Could not remove the project's peon-ping config", { root })));
      return;
    }
    yield* writeAtomic(configPath(root), contents).pipe(
      Effect.catch(failIo("Could not write the project's peon-ping config", { root })),
    );
  });

  const ensureInstalled = Effect.fn("PeonPingService.ensureInstalled")(function* (
    install: PeonInstall,
    pack: string,
  ) {
    if (yield* isInstalled(install.peonDir, pack)) return;
    if (install.script === null) {
      return yield* peonError("install_failed", "peon.sh was not found");
    }
    yield* processRunner
      .run({
        command: install.script,
        args: ["packs", "install", pack],
        cwd: install.peonDir,
        timeout: INSTALL_TIMEOUT,
      })
      .pipe(Effect.catch((cause) => Effect.logWarning("peon-ping pack install failed", cause)));
    if (!(yield* isInstalled(install.peonDir, pack))) {
      return yield* peonError("install_failed", `Pack ${pack} could not be installed`);
    }
  });

  const projectLocks = new Map<ProjectId, Semaphore.Semaphore>();
  // Lookup and insert in one synchronous step, so concurrent callers share one semaphore.
  const lockFor = (projectId: ProjectId) =>
    Effect.sync(() => {
      const existing = projectLocks.get(projectId);
      if (existing !== undefined) return existing;
      const created = Semaphore.makeUnsafe(1);
      projectLocks.set(projectId, created);
      return created;
    });

  const sameFolder = Effect.fn("PeonPingService.sameFolder")(function* (
    left: string,
    right: string,
  ) {
    const real = (value: string) =>
      fs.realPath(path.resolve(value)).pipe(Effect.orElseSucceed(() => path.resolve(value)));
    return (yield* real(left)) === (yield* real(right));
  });

  const setProjectLocked = Effect.fn("PeonPingService.setProjectLocked")(function* (
    input: PeonPingSetProjectInput,
  ) {
    const root = yield* resolveRoot({ projectId: input.projectId });
    const overwrite = input.overwriteUnmanaged === true;
    yield* assertNoSymlinks(root);
    const raw = yield* readProjectRaw(root);
    if (raw !== null && !overwrite && !isManagedRaw(raw)) {
      return yield* peonError("unmanaged_config", UNMANAGED_MESSAGE);
    }

    let contents: string | null = null;
    let state: PeonPingProjectState = { kind: "off" };
    if (input.enabled) {
      const install = yield* requireInstall;
      const globalConfig = yield* readGlobalConfig(install.peonDir);
      if (globalConfig === null) {
        return yield* peonError("io", "The global peon-ping config.json is not valid JSON");
      }
      const current = raw === null ? null : parseProjectState(raw);
      const pack =
        input.pack ??
        (current?.kind === "on" ? current.pack : undefined) ??
        (typeof globalConfig.active_pack === "string" ? globalConfig.active_pack : undefined);
      if (pack === undefined || !PACK_NAME.test(pack)) {
        return yield* peonError("install_failed", `Invalid pack name ${String(pack)}`);
      }
      yield* ensureInstalled(install, pack);
      contents = encodeConfig(buildProjectConfig(globalConfig, pack));
      state = { kind: "on", pack, managed: true };
    }

    yield* applyToFolder(root, contents, overwrite);
    if (contents !== null) yield* ensureGitExclude(root);

    const worktrees = yield* git
      .listWorktreePaths(root)
      .pipe(
        Effect.catch((cause) =>
          Effect.logDebug("peon-ping worktree listing failed", cause).pipe(Effect.as([])),
        ),
      );
    for (const worktree of worktrees) {
      if (yield* sameFolder(worktree, root)) continue;
      if (!(yield* isDirectory(worktree))) continue;
      // The overwrite the user confirmed was for the project folder, not its worktrees.
      yield* applyToFolder(worktree, contents, false).pipe(
        Effect.catch((cause) =>
          cause.code === "unmanaged_config"
            ? Effect.logInfo("peon-ping: skipping a worktree with its own config", { worktree })
            : Effect.logWarning(`peon-ping config sync to worktree ${worktree} failed`, cause),
        ),
      );
    }
    return state;
  });

  const setProject: PeonPingService["Service"]["setProject"] = Effect.fn(
    "PeonPingService.setProject",
  )(function* (input) {
    const lock = yield* lockFor(input.projectId);
    return yield* lock.withPermits(1)(setProjectLocked(input));
  });

  const setGlobalEnabled: PeonPingService["Service"]["setGlobalEnabled"] = Effect.fn(
    "PeonPingService.setGlobalEnabled",
  )(function* (enabled) {
    const install = yield* requireInstall;
    const config = yield* readGlobalConfig(install.peonDir);
    if (config === null) {
      return yield* peonError("io", "The global peon-ping config.json is not valid JSON");
    }
    yield* writeAtomic(
      path.join(install.peonDir, "config.json"),
      encodeConfig({ ...config, enabled }),
    ).pipe(
      Effect.catch(
        failIo("Could not write the global peon-ping config", { peonDir: install.peonDir }),
      ),
    );
    return yield* statusFor(install);
  });

  const soundPositions = new Map<string, number>();
  const previewSound = (
    manifest: JsonRecord | null,
    event?: PeonPingSoundEvent,
    pack = "",
  ): string | null => {
    if (manifest === null || !isRecord(manifest.categories)) return null;
    const categories = manifest.categories;
    const ordered =
      event === undefined
        ? [
            categories["session.start"],
            ...Object.entries(categories)
              .filter(([key]) => key !== "session.start")
              .map(([, value]) => value),
          ]
        : [categories[event]];
    for (const category of ordered) {
      if (!isRecord(category) || !Array.isArray(category.sounds)) continue;
      const files = category.sounds.flatMap((sound) =>
        isRecord(sound) && typeof sound.file === "string" && sound.file.length > 0
          ? [sound.file]
          : [],
      );
      if (files.length === 0) continue;
      const key = `${pack}:${event ?? "preview"}`;
      const position = event === undefined ? 0 : (soundPositions.get(key) ?? 0) % files.length;
      if (event !== undefined) soundPositions.set(key, (position + 1) % files.length);
      const file = files[position]!;
      return file.includes("/") ? file : `sounds/${file}`;
    }
    return null;
  };

  const previewFile: PeonPingService["Service"]["previewFile"] = Effect.fn(
    "PeonPingService.previewFile",
  )(function* (pack, event) {
    if (!PACK_NAME.test(pack)) return null;
    const install = yield* detect;
    if (install === null || !(yield* isInstalled(install.peonDir, pack))) return null;
    const dir = packDir(install.peonDir, pack);
    const manifestRaw = yield* fs
      .readFileString(path.join(dir, "openpeon.json"))
      .pipe(Effect.orElseSucceed(() => null));
    const relative =
      previewSound(manifestRaw === null ? null : parseRecord(manifestRaw), event, pack) ??
      (event !== undefined
        ? null
        : yield* fs.readDirectory(path.join(dir, "sounds")).pipe(
            Effect.map((files) => files.toSorted().at(0)),
            Effect.map((file) => (file === undefined ? null : `sounds/${file}`)),
            Effect.orElseSucceed(() => null),
          ));
    if (relative === null) return null;
    const file = path.resolve(dir, relative);
    if (!isWithin(file, dir)) return null;
    const contentType = AUDIO_CONTENT_TYPES[path.extname(file).toLowerCase()];
    if (contentType === undefined) return null;
    // Serve only a regular file whose real path stays in the real pack dir; symlinks are refused.
    const info = yield* fs.lstat(file).pipe(Effect.orElseSucceed(() => null));
    if (info === null || info.type !== "File") return null;
    const realDir = yield* fs.realPath(dir).pipe(Effect.orElseSucceed(() => null));
    const realFile = yield* fs.realPath(file).pipe(Effect.orElseSucceed(() => null));
    if (realDir === null || realFile === null || !isWithin(realFile, realDir)) return null;
    return { path: file, contentType };
  });

  return PeonPingService.of({
    status,
    packs,
    projectState,
    setProject,
    setGlobalEnabled,
    previewFile,
  });
});

/** @public */
export const make = Effect.gen(function* () {
  const homeDir = yield* HostProcess.HomeDirectory;
  const environment = yield* HostProcess.Environment;
  const claudeConfigDir = environment.CLAUDE_CONFIG_DIR?.trim();
  return yield* makeWith({
    homeDir,
    claudeConfigDir:
      claudeConfigDir === undefined || claudeConfigDir.length === 0 ? undefined : claudeConfigDir,
  });
});

/** @public Wired into the server by the RPC layer. */
export const layer = Layer.effect(PeonPingService, make);
