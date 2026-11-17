import type { MessageKey } from "@t3tools/client-runtime/i18n";
import { MICROPHONE_PERMISSION_ERROR } from "@t3tools/client-runtime/voice-input";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlertIcon, XIcon } from "lucide-react";

import { useT } from "~/i18n/I18nProvider";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { VoiceInputPill } from "./VoiceInputPill";

const VOICE_ERROR_LABELS: Record<string, MessageKey> = {
  [MICROPHONE_PERMISSION_ERROR]: "voice.labelMicAccess",
  "Microphone access is required for voice input.": "voice.labelMicAccess",
  "This draft is no longer available.": "voice.labelDraftUnavailable",
  "Another voice recording is already active.": "voice.labelAnotherRecording",
  "Voice transcription is not available.": "voice.labelVoiceUnavailable",
  "Voice transcription is still finishing. Try again shortly.": "voice.labelTranscriptionBusy",
  "Voice transcription is not available for this language.": "voice.labelLanguageUnsupported",
  "Could not prepare voice transcription.": "voice.labelPrepareFailed",
  "Could not start voice recording.": "voice.labelStartFailed",
  "Voice recording was interrupted.": "voice.labelRecordingInterrupted",
  "Could not finish voice recording.": "voice.labelFinishFailed",
  "Could not transcribe this recording.": "voice.labelTranscriptionFailed",
  "Voice transcription on this environment failed.": "voice.labelTranscriptionFailed",
  "The draft changed while voice input was running. The transcript was not added.":
    "voice.labelDraftChanged",
  "No speech was detected.": "voice.labelNoSpeech",
  "Microphone processing failed.": "voice.labelMicProcessingFailed",
  "The microphone disconnected.": "voice.labelMicDisconnected",
};

function voiceErrorLabelKey(error: string | null): MessageKey {
  return (error && VOICE_ERROR_LABELS[error]) || "voice.failed";
}

const RETRYABLE_TRANSCRIPTIONS = new Set([
  "Could not transcribe this recording.",
  "Voice transcription on this environment failed.",
]);

export function VoiceInputErrorPill(props: {
  error: string | null;
  errorAction: "retry" | "settings" | null;
  disabled?: boolean;
  cancelShortcutLabel?: string | null;
  size?: "default" | "compact" | undefined;
  onRetry(): void;
  onDismiss(): void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const message = props.error ?? t("voice.failed");
  const openSettings = props.errorAction === "settings";
  const compact = props.size === "compact";
  const action = openSettings
    ? { label: t("voice.openVoiceSettings"), text: t("voice.actionSettings") }
    : props.error && RETRYABLE_TRANSCRIPTIONS.has(props.error)
      ? { label: t("voice.retryTranscription"), text: t("voice.actionRetry") }
      : { label: t("voice.recordAgain"), text: t("voice.recordAgain") };
  return (
    <VoiceInputPill tone="error" size={props.size}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size={compact ? "icon-xs" : "icon-sm-pill"}
              variant="ghost"
              aria-label={t("voice.dismissError")}
              onPointerDown={(event) => event.preventDefault()}
              onClick={props.onDismiss}
              className="shrink-0"
            >
              <XIcon />
            </Button>
          }
        />
        <TooltipPopup side="top">
          {t("voice.dismiss")}
          {props.cancelShortcutLabel ? ` (${props.cancelShortcutLabel})` : ""}
        </TooltipPopup>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              tabIndex={0}
              role="status"
              aria-label={message}
              className="flex min-w-0 items-center gap-1.5 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{t(voiceErrorLabelKey(props.error))}</span>
        </TooltipTrigger>
        <TooltipPopup side="top">{message}</TooltipPopup>
      </Tooltip>
      {props.errorAction ? (
        <Button
          type="button"
          size={compact ? "xs" : "sm-pill"}
          variant="outline"
          aria-label={action.label}
          disabled={props.disabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (openSettings) {
              props.onDismiss();
              void navigate({ to: "/settings/voice" });
            } else {
              props.onRetry();
            }
          }}
          className="ms-auto shrink-0"
        >
          {action.text}
        </Button>
      ) : (
        <span aria-hidden className="w-1.5 shrink-0" />
      )}
    </VoiceInputPill>
  );
}
