/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import { EnvironmentId, ProjectId, type PeonPingProjectState } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const fixtures = vi.hoisted(() => ({
  projectState: { kind: "off" } as unknown,
  refreshProjectState: vi.fn(),
  setProject: vi.fn(),
  setGlobal: vi.fn(),
}));

// Each peon-ping atom becomes a tag the query and command mocks below answer for.
vi.mock(import("../../state/server"), async (original) => {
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
vi.mock(import("../../state/query"), async (original) => {
  const actual = await original();
  const view = (data: unknown, refresh: () => void = () => undefined) => ({
    data,
    dataUpdatedAt: 1,
    error: null,
    failure: null,
    isPending: false,
    isSuccess: true,
    refresh,
  });
  return {
    ...actual,
    useEnvironmentQuery: ((atom: unknown) => {
      if (atom === "peonPingStatus") {
        return view({
          available: true,
          globalPack: "glados",
          globalEnabled: false,
        });
      }
      if (atom === "peonPingProjectState") {
        return view(fixtures.projectState, fixtures.refreshProjectState);
      }
      if (atom === "peonPingPacks") return view(null);
      return actual.useEnvironmentQuery(atom as never);
    }) as never,
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) =>
    command === "peonPingSetProject"
      ? fixtures.setProject
      : command === "peonPingSetGlobal"
        ? fixtures.setGlobal
        : vi.fn()) as never,
}));

import { ProjectPeonPingSetting } from "./ProjectPeonPingSetting";

const environmentId = EnvironmentId.make("environment-1");
const projectId = ProjectId.make("project-1");

describe("ProjectPeonPingSetting", () => {
  it("offers Overwrite for an unreadable config and overwrites on click", async () => {
    fixtures.projectState = { kind: "unreadable" } satisfies PeonPingProjectState;
    const written: PeonPingProjectState = { kind: "on", pack: "glados", managed: true };
    fixtures.setProject.mockResolvedValueOnce(AsyncResult.success(written));
    await using screen = await render(
      <ProjectPeonPingSetting environmentId={environmentId} projectId={projectId} />,
    );

    await expect
      .element(screen.getByText("This project has its own peon-ping config."))
      .toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Overwrite" }));

    expect(fixtures.setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { projectId, enabled: true, pack: "glados", overwriteUnmanaged: true },
    });
    expect(fixtures.refreshProjectState).toHaveBeenCalled();
    // The set's answer replaces the unreadable state, so the note goes away.
    await expect
      .element(page.getByText("This project has its own peon-ping config."))
      .not.toBeInTheDocument();
  });

  it("saves a change right away, without overwriting", async () => {
    fixtures.projectState = { kind: "off" } satisfies PeonPingProjectState;
    fixtures.setProject.mockClear();
    fixtures.setProject.mockResolvedValueOnce(
      AsyncResult.success({ kind: "on", pack: "glados", managed: true }),
    );
    await using screen = await render(
      <ProjectPeonPingSetting environmentId={environmentId} projectId={projectId} />,
    );

    await userEvent.click(screen.getByRole("switch"));

    expect(fixtures.setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { projectId, enabled: true, pack: "glados" },
    });
    await expect.element(screen.getByText("Sound pack")).toBeInTheDocument();
    expect(fixtures.setGlobal).not.toHaveBeenCalled();
  });
});
