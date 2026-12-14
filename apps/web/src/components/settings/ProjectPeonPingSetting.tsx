import type { EnvironmentId, PeonPingProjectState, ProjectId } from "@t3tools/contracts";
import { useState } from "react";

import { useGT } from "gt-react";
import {
  peonPingDraftFromState,
  peonPingSetProjectInput,
  reportPeonPingFailure,
} from "../../lib/peonPingProject";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import type { PeonPingDraft } from "../peonPing/PeonPingPicker";
import { PeonPingProjectField } from "../PeonPingProjectField";
import { SettingsRow } from "./settingsLayout";

/** Project settings row: each change is written right away, like the panel's other rows. */
export function ProjectPeonPingSetting({
  environmentId,
  projectId,
  disabled = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const status = useEnvironmentQuery(
    serverEnvironment.peonPingStatus({ environmentId, input: {} }),
  );
  const projectState = useEnvironmentQuery(
    serverEnvironment.peonPingProjectState({ environmentId, input: { projectId } }),
  );
  const setProject = useAtomCommand(serverEnvironment.peonPingSetProject, {
    reportFailure: false,
  });
  // The set answers with the new state; it stands in until the refreshed query catches up.
  const [saved, setSaved] = useState<{
    readonly state: PeonPingProjectState;
    readonly after: number;
  } | null>(null);
  const [pending, setPending] = useState<PeonPingDraft | null>(null);

  if (status.data?.available !== true) return null;
  const state =
    saved !== null && saved.after >= projectState.dataUpdatedAt ? saved.state : projectState.data;
  if (!state) return null;

  const save = async (draft: PeonPingDraft, overwriteUnmanaged: boolean) => {
    setPending(draft);
    const startedAt = projectState.dataUpdatedAt;
    const result = await setProject({
      environmentId,
      input: {
        projectId,
        ...peonPingSetProjectInput(draft),
        ...(overwriteUnmanaged ? { overwriteUnmanaged: true } : {}),
      },
    });
    setPending(null);
    if (!reportPeonPingFailure(result) && result._tag === "Success") {
      setSaved({ state: result.value, after: startedAt });
    }
    projectState.refresh();
    status.refresh();
  };

  const current = peonPingDraftFromState(state);
  return (
    <SettingsRow id="project-peon-ping" title={gt`Peon-ping`} control={null}>
      <div className="pt-3">
        <PeonPingProjectField
          environmentId={environmentId}
          value={pending ?? current}
          onChange={(draft) => void save(draft, false)}
          state={state}
          busy={pending !== null || disabled}
          onOverwrite={() =>
            void save(
              {
                enabled: true,
                pack: current.pack ?? status.data?.globalPack ?? null,
              },
              true,
            )
          }
        />
      </div>
    </SettingsRow>
  );
}
