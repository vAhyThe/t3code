import { EnvironmentId, ProjectId, type ProjectCloneSnapshot } from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../test/render";

const clone = vi.hoisted(() => vi.fn());
const snapshots = vi.hoisted(() => vi.fn<() => ReadonlyArray<ProjectCloneSnapshot>>());

vi.mock(import("../state/projectClones"), async (original) => ({
  ...(await original()),
  // Clones land on the target machine only.
  useEnvironmentProjectClones: (environmentId) =>
    environmentId === "environment-2" ? snapshots() : [],
}));

const project = vi.hoisted(() => {
  let value: unknown = null;
  const listeners = new Set<() => void>();
  return {
    // Each test starts from no project and no listeners left by an earlier test.
    setup: (initial: unknown) => {
      value = initial;
      listeners.clear();
    },
    get: () => value,
    set: (next: unknown) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock(import("../state/entities"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await original()),
    readProject: (() => project.get()) as never,
    subscribeProject: ((_ref: unknown, listener: (value: unknown) => void) =>
      project.subscribe(() => listener(project.get()))) as never,
    useProject: (() => useSyncExternalStore(project.subscribe, project.get)) as never,
  };
});
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      { environmentId: EnvironmentId.make("environment-2") },
      {
        environmentId: EnvironmentId.make("environment-3"),
        serverConfig: {
          environment: {
            platform: { machine: "linux" },
            capabilities: { ignoredFileListing: true, ignoredFileSearch: true },
          },
        },
      },
    ],
  })) as never,
}));
vi.mock(import("../state/projects"), async (original) => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const actual = await original();
  const listing = Atom.make(
    AsyncResult.success({ files: [{ path: ".env", byteLength: 12 }], truncated: true }),
  );
  return {
    ...actual,
    projectEnvironment: { ...actual.projectEnvironment, listIgnoredFiles: () => listing },
  };
});
vi.mock(import("../hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => () => undefined) as never,
}));
const targets = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock(import("../hooks/useAddProjectTargets"), async (original) => ({
  ...(await original()),
  useAddProjectTargets: (() => targets.value) as never,
}));
const peon = vi.hoisted(() => ({
  addProjectToMachine: clone,
  setProject: vi.fn(),
  setGlobal: vi.fn(),
}));
vi.mock(import("../lib/addProjectToMachine"), async (original) => ({
  ...(await original()),
  addProjectToMachine: peon.addProjectToMachine as never,
}));
// Each peon-ping atom becomes a tag the query and command mocks below answer for.
vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      peonPingStatus: (() => "peonPingStatus") as never,
      peonPingProjectState: (() => "peonPingProjectState") as never,
      peonPingPacks: (() => "peonPingPacks") as never,
      peonPingSetProject: "peonPingSetProject" as never,
      peonPingSetGlobal: "peonPingSetGlobal" as never,
      peonPingPreview: "peonPingPreview" as never,
    },
  };
});
vi.mock(import("../state/query"), async (original) => {
  const actual = await original();
  const view = (data: unknown) => ({
    data,
    dataUpdatedAt: 1,
    error: null,
    failure: null,
    isPending: false,
    isSuccess: true,
    refresh: () => undefined,
  });
  return {
    ...actual,
    useEnvironmentQuery: ((atom: unknown) =>
      atom === "peonPingStatus"
        ? view({ available: true, globalPack: "glados", globalEnabled: true })
        : atom === "peonPingProjectState"
          ? view({ kind: "off" })
          : atom === "peonPingPacks"
            ? view(null)
            : actual.useEnvironmentQuery(atom as never)) as never,
  };
});
vi.mock(import("../state/use-atom-command"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useAtomCommand: ((command: never, _options: never) =>
      command === "peonPingSetGlobal"
        ? peon.setGlobal
        : command === "peonPingPreview"
          ? vi.fn()
          : async () => ({ _tag: "Success" })) as never,
  };
});
// The add flow writes through the runtime directly, outside React.
vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    runAtomCommand: ((registry: never, command: unknown, value: never, options: never) =>
      command === "peonPingSetProject"
        ? peon.setProject(value)
        : actual.runAtomCommand(registry, command as never, value, options)) as never,
  };
});
vi.mock(import("../hooks/useLogicalProjectEnvironments"), async (original) => ({
  ...(await original()),
  useLogicalProjectEnvironments: (() => []) as never,
}));
import {
  AddProjectToMachineDialogHost,
  openAddProjectToMachine,
} from "./AddProjectToMachineDialog";

const environmentId = EnvironmentId.make("environment-1");
const projectRef = scopeProjectRef(environmentId, ProjectId.make("project-1"));
const PROJECT = {
  environmentId,
  id: projectRef.projectId,
  title: "Repo",
  workspaceRoot: "/repo",
  repositoryIdentity: null,
};

describe("AddProjectToMachineDialog", () => {
  it("keeps the move waiting in the clone dialog until project setup finishes", async () => {
    project.setup(PROJECT);
    targets.value = [
      {
        environmentId: EnvironmentId.make("environment-2"),
        label: "Remote machine",
        machine: "linux",
      },
    ];
    const ready = Promise.withResolvers<ProjectId>();
    clone.mockImplementationOnce(() => ready.promise);
    const onReady = vi.fn();
    const targetEnvironmentId = EnvironmentId.make("environment-2");
    await using screen = await render(<AddProjectToMachineDialogHost />);

    await act(() => openAddProjectToMachine({ projectRef, targetEnvironmentId, onReady }));
    await screen.getByRole("textbox", { name: /^Folder on/ }).fill("/checkout");
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(onReady).not.toHaveBeenCalled();
    const projectId = ProjectId.make("cloned-project");
    await act(() => ready.resolve(projectId));
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    expect(onReady).toHaveBeenCalledWith(scopeProjectRef(targetEnvironmentId, projectId));
  });

  it("asks to mute peon-ping elsewhere and sets the project only once the clone is done", async () => {
    project.setup({
      ...PROJECT,
      repositoryIdentity: { displayName: "Repo", origin: { remoteUrl: "git@host:o/repo.git" } },
    });
    window.localStorage.clear();
    const laptop = EnvironmentId.make("laptop");
    targets.value = [{ environmentId: laptop, label: "Laptop", machine: "laptop" }];
    peon.setGlobal.mockResolvedValueOnce(
      AsyncResult.success({
        available: true,
        globalPack: "glados",
        globalEnabled: false,
      }),
    );
    peon.setProject.mockResolvedValueOnce(
      AsyncResult.success({ kind: "on", pack: "glados", managed: true }),
    );
    await using _screen = await render(<AddProjectToMachineDialogHost />);
    await act(() => openAddProjectToMachine({ projectRef, targetEnvironmentId: laptop }));

    await userEvent.click(page.getByRole("switch", { name: /Enable peon-ping/ }));
    const yes = page.getByRole("button", { name: "Yes, turn it off" });
    await expect.element(yes).toHaveFocus();
    await userEvent.click(yes);
    expect(peon.setGlobal).toHaveBeenCalledExactlyOnceWith({
      environmentId: laptop,
      input: { enabled: false },
    });

    await userEvent.click(page.getByRole("button", { name: "Clone to Laptop" }));
    expect(peon.addProjectToMachine).toHaveBeenCalledOnce();
    // Nothing goes on disk while git still needs the destination empty.
    expect(peon.setProject).not.toHaveBeenCalled();

    const input = peon.addProjectToMachine.mock.calls[0]![0] as {
      readonly projectId: ProjectId;
      readonly afterClone?: (projectId: ProjectId) => Promise<void>;
    };
    await input.afterClone?.(input.projectId);
    expect(peon.setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId: laptop,
      input: { projectId: input.projectId, enabled: true, pack: "glados" },
    });
    targets.value = [];
  });
});
