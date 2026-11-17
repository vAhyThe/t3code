import type { RefObject } from "react";
import { anchoredToastManager } from "./toast";
import { currentTranslator } from "~/i18n/I18nProvider";

export const ANCHORED_COPY_TOAST_TIMEOUT_MS = 1000;

export function showAnchoredCopyErrorToast(ref: RefObject<HTMLButtonElement | null>, error: Error) {
  if (!ref.current) return;
  anchoredToastManager.add({
    type: "error",
    positionerProps: {
      anchor: ref.current,
    },
    title: currentTranslator()("shellRest.failedToCopy"),
    description: error.message,
  });
}
