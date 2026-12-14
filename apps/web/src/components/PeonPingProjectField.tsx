import type { EnvironmentId, PeonPingProjectState } from "@t3tools/contracts";
import { useRef, useState } from "react";

import { useGT } from "gt-react";
import { reportPeonPingFailure } from "../lib/peonPingProject";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import { PeonPingPicker, type PeonPingDraft } from "./peonPing/PeonPingPicker";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

const GLOBAL_MUTE_ASKED_KEY = "t3.peonPing.globalMuteAsked";

// Storage can throw (private windows, blocked site data); then the question may come again.
function globalMuteAsked(): boolean {
  try {
    return window.localStorage.getItem(GLOBAL_MUTE_ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberGlobalMuteAsked(): void {
  try {
    window.localStorage.setItem(GLOBAL_MUTE_ASKED_KEY, "1");
  } catch {}
}

export interface PeonPingProjectFieldProps {
  readonly environmentId: EnvironmentId;
  readonly value: PeonPingDraft;
  readonly onChange: (draft: PeonPingDraft) => void;
  readonly state?: PeonPingProjectState;
  readonly busy?: boolean;
  readonly onOverwrite?: () => void;
}

/**
 * The project picker plus the global mute question (spec §4.3): turning a project on while
 * peon-ping still plays everywhere asks once per viewer whether to silence it outside chosen
 * projects. Either answer counts; Settings → Notifications stays the way back.
 */
export function PeonPingProjectField(props: PeonPingProjectFieldProps) {
  const gt = useGT();
  const { environmentId } = props;
  const status = useEnvironmentQuery(
    serverEnvironment.peonPingStatus({ environmentId, input: {} }),
  );
  const setGlobal = useAtomCommand(serverEnvironment.peonPingSetGlobal, { reportFailure: false });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [muting, setMuting] = useState(false);
  // The answer to the mute, until the refreshed status catches up.
  const [mutedGlobal, setMutedGlobal] = useState<boolean | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);

  const answer = (open: boolean) => {
    setConfirmOpen(open);
    if (!open) rememberGlobalMuteAsked();
  };

  const muteGlobal = async () => {
    answer(false);
    setMuting(true);
    const result = await setGlobal({ environmentId, input: { enabled: false } });
    setMuting(false);
    if (!reportPeonPingFailure(result) && result._tag === "Success") {
      setMutedGlobal(!result.value.globalEnabled);
    }
    status.refresh();
  };

  // The picker hides itself too; checking here keeps the confirm dialog out of the tree as well.
  if (status.data?.available !== true) return null;
  return (
    <>
      <PeonPingPicker
        environmentId={environmentId}
        value={props.value}
        onChange={(next) => {
          if (
            !props.value.enabled &&
            next.enabled &&
            status.data?.globalEnabled === true &&
            mutedGlobal !== true &&
            !globalMuteAsked()
          ) {
            setConfirmOpen(true);
          }
          props.onChange(next);
        }}
        {...(props.state ? { state: props.state } : {})}
        busy={props.busy === true || muting}
        {...(props.onOverwrite ? { onOverwrite: props.onOverwrite } : {})}
      />
      <AlertDialog open={confirmOpen} onOpenChange={answer}>
        <AlertDialogPopup initialFocus={yesRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt`Peon-ping plays everywhere right now`}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt`Turn it off outside chosen projects?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {gt`Keep playing`}
            </AlertDialogClose>
            <Button ref={yesRef} onClick={() => void muteGlobal()}>
              {gt`Yes, turn it off`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
