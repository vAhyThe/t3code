import { Atom, type AtomRegistry } from "effect/reactivity";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { environmentThreadShells } from "./state/threads";
import { updateDesktopDockActivity } from "./desktopThemeIcon";

export function startDesktopDockActivity(registry: AtomRegistry.AtomRegistry): () => void {
  if (!window.desktopBridge || !/mac/i.test(navigator.platform)) return () => {};
  let previousRuns = new Map<string, string | null>();
  let completion = 0;
  const activity = Atom.make((get) => {
    const threads = get(environmentThreadShells.threadShellsAtom);
    const nextRuns = new Map<string, string | null>();
    let busy = false;
    for (const thread of threads) {
      if (
        thread.archivedAt !== null ||
        (thread.connectionPhase !== undefined && thread.connectionPhase !== "connected")
      )
        continue;
      const run = thread.latestRun;
      const key = threadKey({ environmentId: thread.environmentId, threadId: thread.id });
      const completed = run?.status === "completed" ? run.runId : null;
      nextRuns.set(key, completed);
      if (previousRuns.has(key) && completed !== null && previousRuns.get(key) !== completed)
        completion++;
      if (run && ["preparing", "queued", "starting", "running"].includes(run.status)) busy = true;
    }
    previousRuns = nextRuns;
    const previous = get.self<{ busy: boolean; completion: number }>();
    if (
      previous._tag === "Some" &&
      previous.value.busy === busy &&
      previous.value.completion === completion
    )
      return previous.value;
    return { busy, completion };
  });
  let seenCompletion: number | undefined;
  const unsubscribe = registry.subscribe(
    activity,
    (value) => {
      const completed = seenCompletion !== undefined && value.completion > seenCompletion;
      seenCompletion = value.completion;
      updateDesktopDockActivity(value.busy, completed);
    },
    { immediate: true },
  );
  return () => {
    unsubscribe();
    updateDesktopDockActivity(false, false);
  };
}
