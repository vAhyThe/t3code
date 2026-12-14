// @effect-diagnostics globalDate:off -- Theme clocks read the client's local time outside an Effect runtime.

import { secondTick } from "@t3tools/client-runtime/clock";

const CLOCK_PROPERTIES = ["--t3-clock-time", "--t3-clock-day"] as const;
let stopClock: (() => void) | null = null;

function watchThemeClock(): () => void {
  const root = document.documentElement;
  const update = () => {
    const now = new Date();
    const year = now.getFullYear();
    // Compare calendar dates in UTC so daylight saving does not shorten or lengthen a day.
    const day =
      (Date.UTC(year, now.getMonth(), now.getDate()) - Date.UTC(year, 0, 1)) / 86_400_000 + 1;
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");
    const values = {
      "--t3-clock-time": time,
      "--t3-clock-day": String(day).padStart(3, "0"),
    };
    for (const property of CLOCK_PROPERTIES) {
      const value = JSON.stringify(values[property]);
      if (root.style.getPropertyValue(property) !== value) root.style.setProperty(property, value);
    }
  };

  let unsubscribe: (() => void) | null = null;
  const syncVisibility = () => {
    unsubscribe?.();
    unsubscribe = null;
    if (document.visibilityState !== "visible") return;
    update();
    unsubscribe = secondTick.subscribe(update);
  };
  const onFocus = () => {
    if (document.visibilityState === "visible") update();
  };
  document.addEventListener("visibilitychange", syncVisibility);
  window.addEventListener("focus", onFocus);
  syncVisibility();
  return () => {
    unsubscribe?.();
    document.removeEventListener("visibilitychange", syncVisibility);
    window.removeEventListener("focus", onFocus);
    for (const property of CLOCK_PROPERTIES) root.style.removeProperty(property);
  };
}

export function syncThemeClock(css: string): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (/var\(\s*--t3-clock-(?:time|day)\s*[,)]/.test(css)) {
    stopClock ??= watchThemeClock();
  } else {
    stopClock?.();
    stopClock = null;
  }
}

if (import.meta.hot) import.meta.hot.dispose(() => stopClock?.());
