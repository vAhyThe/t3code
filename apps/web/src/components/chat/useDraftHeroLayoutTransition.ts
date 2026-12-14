import { useStableCallback } from "../../hooks/useStableCallback";
import { useLayoutEffect, useRef } from "react";
import { revealThemeBackdrop, themeMotionEnabled } from "../../themeMotion";
import {
  DRAFT_HERO_TRANSITION_ANIMATION_ID,
  DRAFT_HERO_TRANSITION_EASING,
} from "./draftHeroTransition";

export function useDraftHeroLayoutTransition(
  isDraftHeroState: boolean,
  animationsActive: boolean,
  animationDurationMs: number,
  threadKey: string,
) {
  const transitionGroupRef = useRef<HTMLDivElement | null>(null);
  const composerAnchorRef = useRef<HTMLDivElement | null>(null);
  const previousStateRef = useRef(isDraftHeroState);
  const previousThreadKeyRef = useRef(threadKey);
  const previousComposerRectRef = useRef<DOMRect | null>(null);
  const animationRef = useRef<Animation | null>(null);
  const stopBackdropRef = useRef(() => {});
  const captureComposerRect = useStableCallback(() => {
    previousComposerRectRef.current = composerAnchorRef.current?.getBoundingClientRect() ?? null;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the committed composer rect and starts a FLIP Web Animation before paint
  useLayoutEffect(() => {
    const transitionGroup = transitionGroupRef.current;
    const nextComposerRect = composerAnchorRef.current?.getBoundingClientRect() ?? null;
    const sameThread = previousThreadKeyRef.current === threadKey;
    const stateChanged = sameThread && previousStateRef.current !== isDraftHeroState;
    const themedDock = stateChanged && !isDraftHeroState && themeMotionEnabled(transitionGroup);
    const mobileComposerTransitionActive =
      typeof document !== "undefined" &&
      document.documentElement.dataset.mobileComposerRouteTransition === "true";

    animationRef.current?.cancel();
    animationRef.current = null;
    stopBackdropRef.current();
    if (themedDock) {
      stopBackdropRef.current = revealThemeBackdrop(
        transitionGroup
          ?.closest("[data-chat-column]")
          ?.querySelector('[data-workspace-area="conversation"]') ?? null,
      );
    }
    const previousComposerRect = previousComposerRectRef.current;
    if (
      stateChanged &&
      (animationsActive || themedDock) &&
      !mobileComposerTransitionActive &&
      transitionGroup &&
      previousComposerRect &&
      nextComposerRect &&
      typeof transitionGroup.animate === "function"
    ) {
      const translateX = previousComposerRect.left - nextComposerRect.left;
      const translateY = previousComposerRect.top - nextComposerRect.top;
      if (Math.abs(translateX) >= 0.5 || Math.abs(translateY) >= 0.5) {
        const animation = transitionGroup.animate(
          [
            { transform: `translate3d(${translateX}px, ${translateY}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          {
            duration: themedDock ? 820 : animationDurationMs,
            easing: DRAFT_HERO_TRANSITION_EASING,
            ...(themedDock ? { delay: 110, fill: "backwards" as const } : {}),
          },
        );
        animation.id = DRAFT_HERO_TRANSITION_ANIMATION_ID;
        animationRef.current = animation;
        void animation.finished
          .catch(() => undefined)
          .then(() => {
            if (animationRef.current === animation) animationRef.current = null;
          });
      }
    }
    previousStateRef.current = isDraftHeroState;
    previousThreadKeyRef.current = threadKey;
    previousComposerRectRef.current = nextComposerRect;
    return () => {
      animationRef.current?.cancel();
      animationRef.current = null;
      stopBackdropRef.current();
    };
  }, [animationDurationMs, animationsActive, isDraftHeroState, threadKey]);

  return { transitionGroupRef, composerAnchorRef, captureComposerRect } as const;
}
