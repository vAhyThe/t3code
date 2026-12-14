import type { EnvironmentId, PeonPingProjectState, ProjectId } from "@t3tools/contracts";
import { useState } from "react";

import type { PeonPingDraft } from "../components/peonPing/PeonPingPicker";
import {
  applyPeonPingAfterCreate,
  peonPingDraftFromState,
  peonPingDraftWouldWrite,
} from "../lib/peonPingProject";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";

/**
 * What the project will be created from. A draft belongs to one target: a different key or
 * environment starts from the prefill again, so a choice made for one folder never lands on another.
 */
export interface AddProjectPeonPingTarget {
  readonly key: string;
  /** An existing folder whose config prefills the picker (spec §4.5); null for a folder still to be made. */
  readonly prefillRoot: string | null;
}

/** The key for adding an existing folder; trailing separators do not make it another folder. */
export function peonPingFolderKey(workspaceRoot: string): string {
  const trimmed = workspaceRoot.trim();
  const stripped = trimmed.replace(/[\\/]+$/, "");
  return `folder:${stripped.length > 0 ? stripped : trimmed}`;
}

export interface AddProjectPeonPing {
  /** What the picker shows: the user's choice for this target, or the folder's own config. */
  readonly draft: PeonPingDraft;
  readonly setDraft: (draft: PeonPingDraft) => void;
  /** The folder's config, so a hand-written one shows its note. */
  readonly folderState: PeonPingProjectState | null;
  /** The prefill is still loading; a toggle now would be measured against a guess. */
  readonly loading: boolean;
  /**
   * The write to run once the project exists, or null when nothing would be written. `key` is the
   * target the project was actually created from; a draft made for another target is dropped.
   */
  readonly afterCreate: (
    environmentId: EnvironmentId,
    key: string,
  ) => ((projectId: ProjectId) => Promise<void>) | null;
}

interface StoredDraft {
  readonly environmentId: EnvironmentId | null;
  readonly key: string | null;
  // The folder the prefill came from: a draft made before the listing found it was measured
  // against a guess, so it does not carry over once the real config is known.
  readonly prefillRoot: string;
  readonly draft: PeonPingDraft;
}

/** Draft state for the add-project flows. Until the user touches it, nothing is written. */
export function useAddProjectPeonPing(
  environmentId: EnvironmentId | null,
  target: AddProjectPeonPingTarget | null,
): AddProjectPeonPing {
  const key = target?.key ?? null;
  const root = target?.prefillRoot?.trim() ?? "";
  const queried = environmentId !== null && root.length > 0;
  const folderState = useEnvironmentQuery(
    queried
      ? serverEnvironment.peonPingProjectState({ environmentId, input: { workspaceRoot: root } })
      : null,
  );
  const loading = queried && folderState.data === null && folderState.error === null;
  const prefilled = peonPingDraftFromState(queried ? folderState.data : null);
  const [stored, setStored] = useState<StoredDraft | null>(null);
  const userDraft =
    stored !== null &&
    stored.environmentId === environmentId &&
    stored.key === key &&
    stored.prefillRoot === root
      ? stored.draft
      : null;

  return {
    draft: userDraft ?? prefilled,
    setDraft: (draft) => setStored({ environmentId, key, prefillRoot: root, draft }),
    folderState: queried ? folderState.data : null,
    loading,
    afterCreate: (createdEnvironmentId, createdKey) => {
      if (createdEnvironmentId !== environmentId || createdKey !== key || loading) return null;
      if (!peonPingDraftWouldWrite(userDraft, prefilled)) return null;
      return (projectId) =>
        applyPeonPingAfterCreate({
          environmentId: createdEnvironmentId,
          projectId,
          draft: userDraft,
          prefilled,
        });
    },
  };
}
