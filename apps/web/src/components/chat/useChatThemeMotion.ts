import { useLayoutEffect, useRef } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { playThemeMotion } from "../../themeMotion";

export function useChatThemeMotion({
  threadKey,
  ready,
  pendingRequestIds,
}: {
  threadKey: string;
  ready: boolean;
  pendingRequestIds: ReadonlyArray<string>;
}) {
  const columnRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const baseline = useRef<{ threadKey: string; seen: Set<string> } | null>(null);
  const stop = useRef({ open: () => {}, sent: () => {}, attention: () => {} });
  const pendingKey = JSON.stringify(pendingRequestIds);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- route disposal cancels imperative DOM animations before the next chat paints
  useLayoutEffect(() => {
    if (baseline.current?.threadKey !== threadKey) baseline.current = null;
    return () => {
      stop.current.open();
      stop.current.sent();
      stop.current.attention();
      baseline.current = null;
    };
  }, [threadKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates committed DOM only after history establishes the pending-request baseline
  useLayoutEffect(() => {
    if (!ready || !columnRef.current) return;
    const requests: string[] = JSON.parse(pendingKey);
    if (baseline.current?.threadKey !== threadKey) {
      baseline.current = { threadKey, seen: new Set(requests) };
      stop.current.open = playThemeMotion(columnRef.current, "open");
      return;
    }
    const hasNewRequest = requests.some((id) => !baseline.current!.seen.has(id));
    for (const id of requests) baseline.current.seen.add(id);
    if (hasNewRequest) {
      stop.current.attention = playThemeMotion(composerRef.current, "attention");
    }
  }, [threadKey, ready, pendingKey]);

  const onMessageSent = useStableCallback((sentThreadKey: string) => {
    if (sentThreadKey !== threadKey) return;
    stop.current.sent = playThemeMotion(composerRef.current, "sent");
  });
  return { columnRef, composerRef, onMessageSent };
}
