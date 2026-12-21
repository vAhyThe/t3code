/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AsyncResult, type AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

const run = vi.hoisted(() => vi.fn());
vi.mock("@t3tools/client-runtime/state/runtime", () => ({ runAtomCommand: run }));
vi.mock("../state/server", () => ({
  serverEnvironment: { peonPingNotificationSound: "sound-command" },
}));
import { projectNotificationSound } from "./projectNotificationSound";

const registry = {} as AtomRegistry.AtomRegistry;
describe("project notification sound", () => {
  it("routes sound to the thread's project and machine", async () => {
    const sound = { contentType: "audio/mpeg", base64: "SURB" };
    run.mockResolvedValueOnce(AsyncResult.success(sound));
    const input = {
      environmentId: EnvironmentId.make("windows"),
      projectId: ProjectId.make("game"),
      event: "task.complete" as const,
    };
    const selected = projectNotificationSound(registry, input);
    expect(await selected.load()).toEqual(sound);
    expect(run).toHaveBeenLastCalledWith(
      registry,
      "sound-command",
      {
        environmentId: input.environmentId,
        input: { projectId: input.projectId, event: "task.complete" },
      },
      { reportFailure: false },
    );
    expect(selected.key).not.toBe(
      projectNotificationSound(registry, { ...input, projectId: ProjectId.make("other") }).key,
    );
  });
  it("keeps default notifications when the environment cannot provide audio", async () => {
    run.mockResolvedValueOnce({ _tag: "Failure" });
    const selected = projectNotificationSound(registry, {
      environmentId: EnvironmentId.make("offline"),
      projectId: ProjectId.make("game"),
      event: "input.required",
    });
    expect(await selected.load()).toBeNull();
  });
});
