import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, PeonPingSoundEvent } from "@t3tools/contracts";
import type { AtomRegistry } from "effect/reactivity";

import { serverEnvironment } from "../state/server";

export function projectNotificationSound(
  registry: AtomRegistry.AtomRegistry,
  input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly event: PeonPingSoundEvent;
  },
) {
  return {
    key: `${input.environmentId}:${input.projectId}:${input.event}`,
    load: async () => {
      const result = await runAtomCommand(
        registry,
        serverEnvironment.peonPingNotificationSound,
        {
          environmentId: input.environmentId,
          input: { projectId: input.projectId, event: input.event },
        },
        { reportFailure: false },
      );
      return result._tag === "Success" ? result.value : null;
    },
  };
}
