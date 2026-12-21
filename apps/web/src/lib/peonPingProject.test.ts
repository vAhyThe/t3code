/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import { EnvironmentId, PeonPingError, ProjectId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

const toasts = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock(import("../components/ui/toast"), async (original) => ({
  ...(await original()),
  toastManager: toasts as never,
}));

import {
  applyPeonPingAfterCreate,
  peonPingDraftFromState,
  PEON_PING_DRAFT_OFF,
} from "./peonPingProject";

const environmentId = EnvironmentId.make("environment-1");
const projectId = ProjectId.make("project-1");

function setProjectOk() {
  return vi.fn(async () => AsyncResult.success({ kind: "off" as const }));
}

describe("applyPeonPingAfterCreate", () => {
  it("writes nothing for a draft the user never touched", async () => {
    const setProject = setProjectOk();
    await applyPeonPingAfterCreate({
      environmentId,
      projectId,
      draft: null,
      prefilled: { enabled: true, pack: "glados" },
      setProject,
    });
    expect(setProject).not.toHaveBeenCalled();
  });

  it("writes nothing when the draft matches the folder's own config", async () => {
    const setProject = setProjectOk();
    await applyPeonPingAfterCreate({
      environmentId,
      projectId,
      draft: { enabled: true, pack: "glados" },
      prefilled: peonPingDraftFromState({ kind: "on", pack: "glados", managed: false }),
      setProject,
    });
    // A pack picked with the switch off is no change either.
    await applyPeonPingAfterCreate({
      environmentId,
      projectId,
      draft: { enabled: false, pack: "peasant_cz" },
      prefilled: PEON_PING_DRAFT_OFF,
      setProject,
    });
    expect(setProject).not.toHaveBeenCalled();
  });

  it("sets the project when the user turned it on", async () => {
    const setProject = setProjectOk();
    await applyPeonPingAfterCreate({
      environmentId,
      projectId,
      draft: { enabled: true, pack: "peasant_cz" },
      prefilled: PEON_PING_DRAFT_OFF,
      setProject,
    });
    expect(setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { projectId, enabled: true, pack: "peasant_cz" },
    });
  });

  it("turns a prefilled config off when the user switched it off", async () => {
    const setProject = setProjectOk();
    await applyPeonPingAfterCreate({
      environmentId,
      projectId,
      draft: { enabled: false, pack: "glados" },
      prefilled: { enabled: true, pack: "glados" },
      setProject,
    });
    expect(setProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { projectId, enabled: false },
    });
  });

  it("toasts a failure and resolves, so the project stays", async () => {
    toasts.add.mockClear();
    const setProject = vi.fn(async () =>
      AsyncResult.failure<never, PeonPingError>(
        Cause.fail(new PeonPingError({ code: "install_failed", message: "no sounds" })),
      ),
    );
    await expect(
      applyPeonPingAfterCreate({
        environmentId,
        projectId,
        draft: { enabled: true, pack: "glados" },
        prefilled: PEON_PING_DRAFT_OFF,
        setProject,
      }),
    ).resolves.toBeUndefined();
    expect(toasts.add).toHaveBeenCalledOnce();
    expect(JSON.stringify(toasts.add.mock.calls[0])).toContain("no sounds");
  });
});
