import { getMessages, msg } from "gt-react";
import {
  runAtomCommand,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  PeonPingProjectState,
  PeonPingSetProjectInput,
} from "@t3tools/contracts";

import type { PeonPingDraft } from "../components/peonPing/PeonPingPicker";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverEnvironment } from "../state/server";

export const PEON_PING_DRAFT_OFF: PeonPingDraft = { enabled: false, pack: null };

/** The draft a folder's config on disk stands for; an unreadable file counts as off. */
export function peonPingDraftFromState(state: PeonPingProjectState | null): PeonPingDraft {
  return state?.kind === "on" ? { enabled: true, pack: state.pack } : PEON_PING_DRAFT_OFF;
}

/** A pack picked while the switch is off does not count: nothing would be written for it. */
function samePeonPingDraft(a: PeonPingDraft, b: PeonPingDraft): boolean {
  return a.enabled === b.enabled && (!a.enabled || a.pack === b.pack);
}

/** Whether a draft changes anything against the folder's own config; null is an untouched draft. */
export function peonPingDraftWouldWrite(
  draft: PeonPingDraft | null,
  prefilled: PeonPingDraft,
): draft is PeonPingDraft {
  return draft !== null && !samePeonPingDraft(draft, prefilled);
}

export function peonPingSetProjectInput(
  draft: PeonPingDraft,
): Omit<PeonPingSetProjectInput, "projectId"> {
  return draft.enabled && draft.pack !== null
    ? { enabled: true, pack: draft.pack }
    : { enabled: draft.enabled };
}

export function reportPeonPingFailure(result: AtomCommandResult<unknown, unknown>): boolean {
  if (result._tag === "Success") return false;
  const error = squashAtomCommandFailure(result);
  void getMessages().then((m) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(
          msg`Couldn't set peon-ping: ${{ message: error instanceof Error && error.message.length > 0 ? error.message : m(msg("An error occurred.")) }}`,
        ),
      }),
    ),
  );
  return true;
}

type SetPeonPingProject = (value: {
  readonly environmentId: EnvironmentId;
  readonly input: PeonPingSetProjectInput;
}) => Promise<AtomCommandResult<PeonPingProjectState, unknown>>;

const setPeonPingProject: SetPeonPingProject = (value) =>
  runAtomCommand(appAtomRegistry, serverEnvironment.peonPingSetProject, value, {
    reportFailure: false,
  });

/**
 * Runs once the project exists (spec §6). Writes only what the user changed against the folder's
 * own config (§4.5): an untouched draft (`null`) or one equal to the prefill leaves the disk alone.
 * A failure toasts and keeps the project.
 */
export async function applyPeonPingAfterCreate(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: PeonPingSetProjectInput["projectId"];
  readonly draft: PeonPingDraft | null;
  readonly prefilled: PeonPingDraft;
  readonly setProject?: SetPeonPingProject;
}): Promise<void> {
  const { draft } = input;
  if (!peonPingDraftWouldWrite(draft, input.prefilled)) return;
  const setProject = input.setProject ?? setPeonPingProject;
  const result = await setProject({
    environmentId: input.environmentId,
    input: { projectId: input.projectId, ...peonPingSetProjectInput(draft) },
  });
  reportPeonPingFailure(result);
}
