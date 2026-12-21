/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../test/render";

const fixtures = vi.hoisted(() => ({
  // Folder → its config; a folder missing here is still loading.
  folders: new Map<string, unknown>(),
  createNew: vi.fn(),
  setProject: vi.fn(),
}));

vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      peonPingProjectState: ((value: { input: { workspaceRoot: string } }) =>
        `folder:${value.input.workspaceRoot}`) as never,
      peonPingSetProject: "peonPingSetProject" as never,
    },
  };
});
vi.mock(import("../state/query"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentQuery: ((atom: unknown) => {
      // Hooks run the same way on every render, whichever atom comes in.
      const real = actual.useEnvironmentQuery(typeof atom === "string" ? null : (atom as never));
      if (typeof atom !== "string" || !atom.startsWith("folder:")) return real;
      const data = fixtures.folders.get(atom.slice("folder:".length)) ?? null;
      return {
        data,
        dataUpdatedAt: 1,
        error: null,
        failure: null,
        isPending: data === null,
        isSuccess: data !== null,
        refresh: () => undefined,
      };
    }) as never,
  };
});
vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    runAtomCommand: ((registry: never, command: unknown, value: never, options: never) =>
      command === "peonPingSetProject"
        ? fixtures.setProject(value)
        : actual.runAtomCommand(registry, command as never, value, options)) as never,
  };
});
vi.mock(import("../state/use-atom-command"), async (original) => {
  const actual = await original();
  const { projectEnvironment } = await import("../state/projects");
  return {
    ...actual,
    useAtomCommand: ((command: never, options: never) =>
      command === projectEnvironment.createNew
        ? fixtures.createNew
        : actual.useAtomCommand(command, options)) as never,
  };
});
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  waitForProject: (async () => null) as never,
}));

import {
  peonPingFolderKey,
  useAddProjectPeonPing,
  type AddProjectPeonPing,
  type AddProjectPeonPingTarget,
} from "./useAddProjectPeonPing";
import { useNewProject } from "./useNewProject";

const environmentId = EnvironmentId.make("environment-1");
const wsl = EnvironmentId.make("wsl");
const folder = (root: string): AddProjectPeonPingTarget => ({
  key: peonPingFolderKey(root),
  prefillRoot: root,
});

interface HarnessOut {
  current: AddProjectPeonPing | null;
  createNew?: ReturnType<typeof useNewProject>;
}

function Harness(props: {
  readonly environmentId: EnvironmentId;
  readonly target: AddProjectPeonPingTarget;
  readonly onRender: (
    peonPing: AddProjectPeonPing,
    createNew: ReturnType<typeof useNewProject>,
  ) => void;
}) {
  props.onRender(useAddProjectPeonPing(props.environmentId, props.target), useNewProject());
  return null;
}

function capture(out: HarnessOut) {
  return (peonPing: AddProjectPeonPing, createNew: ReturnType<typeof useNewProject>) => {
    out.current = peonPing;
    out.createNew = createNew;
  };
}

describe("useAddProjectPeonPing", () => {
  it("drops a draft made for another folder, and holds off while the prefill loads", async () => {
    fixtures.folders.clear();
    fixtures.folders.set("/a", { kind: "off" });
    fixtures.folders.set("/b", { kind: "on", pack: "peasant_cz", managed: true });
    const out: HarnessOut = { current: null };
    await using screen = await render(
      <Harness environmentId={environmentId} target={folder("/a")} onRender={capture(out)} />,
    );

    await act(() => out.current!.setDraft({ enabled: true, pack: "glados" }));
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/a/"))).not.toBeNull();
    // The file manager or WSL can create the project elsewhere; the draft does not follow.
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/c"))).toBeNull();
    expect(out.current!.afterCreate(wsl, peonPingFolderKey("/a"))).toBeNull();

    await screen.rerender(
      <Harness environmentId={environmentId} target={folder("/b")} onRender={capture(out)} />,
    );
    expect(out.current!.draft).toEqual({ enabled: true, pack: "peasant_cz" });
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/b"))).toBeNull();

    await screen.rerender(
      <Harness environmentId={environmentId} target={folder("/c")} onRender={capture(out)} />,
    );
    expect(out.current!.loading).toBe(true);
    await act(() => out.current!.setDraft({ enabled: true, pack: "glados" }));
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/c"))).toBeNull();
  });

  it("drops a toggle made before the folder listing found the folder", async () => {
    fixtures.folders.clear();
    fixtures.folders.set("/b", { kind: "on", pack: "peasant_cz", managed: true });
    const out: HarnessOut = { current: null };
    // While the listing loads, the palette knows the typed path but not that the folder exists.
    const pending: AddProjectPeonPingTarget = { key: peonPingFolderKey("/b"), prefillRoot: null };
    await using screen = await render(
      <Harness environmentId={environmentId} target={pending} onRender={capture(out)} />,
    );
    await act(() => out.current!.setDraft({ enabled: true, pack: "glados" }));

    await screen.rerender(
      <Harness environmentId={environmentId} target={folder("/b")} onRender={capture(out)} />,
    );
    expect(out.current!.draft).toEqual({ enabled: true, pack: "peasant_cz" });
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/b"))).toBeNull();

    // A toggle once the config is known does count.
    await act(() => out.current!.setDraft({ enabled: false, pack: "peasant_cz" }));
    expect(out.current!.afterCreate(environmentId, peonPingFolderKey("/b"))).not.toBeNull();
  });

  it("sets peon-ping for a new project only after it was created", async () => {
    fixtures.setProject.mockReset();
    fixtures.setProject.mockResolvedValue(
      AsyncResult.success({ kind: "on", pack: "glados", managed: true }),
    );
    const projectId = ProjectId.make("project-new");
    const target = { key: "new-project", prefillRoot: null };
    const out: HarnessOut = { current: null };
    await using _screen = await render(
      <Harness environmentId={environmentId} target={target} onRender={capture(out)} />,
    );
    expect(out.current!.afterCreate(environmentId, "new-project")).toBeNull();
    await act(() => out.current!.setDraft({ enabled: true, pack: "glados" }));

    fixtures.createNew.mockResolvedValueOnce(
      AsyncResult.failure(Cause.fail(new Error("disk full"))),
    );
    const failed = out.current!.afterCreate(environmentId, "new-project")!;
    await out.createNew!(
      { environmentId, name: "demo", publishTo: null, afterCreate: failed },
      async () => {},
    );
    expect(fixtures.setProject).not.toHaveBeenCalled();

    fixtures.createNew.mockImplementationOnce(async () => {
      expect(fixtures.setProject).not.toHaveBeenCalled();
      return AsyncResult.success({ projectId, workspaceRoot: "/projects/demo" });
    });
    const afterCreate = out.current!.afterCreate(environmentId, "new-project")!;
    await out.createNew!(
      { environmentId, name: "demo", publishTo: null, afterCreate },
      async () => {},
    );
    expect(fixtures.setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { projectId, enabled: true, pack: "glados" },
    });
  });
});
