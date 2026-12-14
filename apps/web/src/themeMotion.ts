export type ThemeMotion = "open" | "sent" | "attention";

const active = new WeakMap<HTMLElement, Map<ThemeMotion, () => void>>();
const backdrops = new WeakMap<HTMLElement, () => void>();
const noop = () => {};

function motionPreference(host: HTMLElement | null) {
  if (!host?.isConnected || document.visibilityState !== "visible") return null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const forced = matchMedia("(forced-colors: active)");
  if (
    reduced.matches ||
    forced.matches ||
    getComputedStyle(host).getPropertyValue("--t3-event-motion").trim() !== "1" ||
    host.getBoundingClientRect().width === 0
  )
    return null;
  return { reduced, forced };
}

export function themeMotionEnabled(host: HTMLElement | null): boolean {
  return motionPreference(host) !== null;
}

export function revealThemeBackdrop(host: HTMLElement | null): () => void {
  const preference = motionPreference(host);
  if (!host || !preference) return noop;
  backdrops.get(host)?.();
  const background = getComputedStyle(host);
  const image = background.backgroundImage;
  if (image === "none") return noop;
  const layer = document.createElement("div");
  layer.dataset.themeHudReveal = "";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:absolute;inset:0;pointer-events:none;z-index:-1;overflow:clip;color:var(--foreground)";
  const original = ["background-image", "isolation"].map((property) => ({
    property,
    value: host.style.getPropertyValue(property),
    priority: host.style.getPropertyPriority(property),
  }));
  const size = background.backgroundSize;
  const position = background.backgroundPosition;
  const repeat = background.backgroundRepeat;
  host.style.setProperty("background-image", "none", "important");
  host.style.setProperty("isolation", "isolate");
  host.append(layer);
  const animations: Animation[] = [];
  const addPart = (
    phase: "anchor" | "trace" | "grid",
    css: string,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
  ) => {
    const part = document.createElement("span");
    part.dataset.themeHudPart = phase;
    part.style.cssText = `position:absolute;pointer-events:none;${css}`;
    layer.append(part);
    animations.push(part.animate(keyframes, { fill: "both", ...options }));
    return part;
  };
  for (const [index, [x, y]] of (
    [
      [12, 18],
      [88, 18],
      [12, 76],
      [88, 76],
    ] as const
  ).entries()) {
    addPart(
      "anchor",
      `left:calc(${x}% - 5px);top:calc(${y}% - 5px);width:10px;height:10px;background:linear-gradient(currentColor,currentColor) center/100% 1px no-repeat,linear-gradient(currentColor,currentColor) center/1px 100% no-repeat`,
      [
        { opacity: 0, transform: "scale(.6)" },
        { opacity: 0.8, transform: "scale(1)", offset: 0.18 },
        { opacity: 0.35, transform: "scale(1)", offset: 0.6 },
        { opacity: 0, transform: "scale(1)" },
      ],
      { duration: 1000, delay: index * 40, easing: "ease-out" },
    );
  }
  const traces = [
    { css: "left:12%;top:18%;width:76%;height:1px;transform-origin:left", axis: "X", delay: 160 },
    { css: "left:12%;top:76%;width:76%;height:1px;transform-origin:left", axis: "X", delay: 190 },
    { css: "left:12%;top:18%;width:1px;height:58%;transform-origin:top", axis: "Y", delay: 230 },
    { css: "left:88%;top:18%;width:1px;height:58%;transform-origin:top", axis: "Y", delay: 260 },
  ];
  for (const { css, axis, delay } of traces) {
    addPart(
      "trace",
      `${css};background:currentColor`,
      [
        { opacity: 0, transform: `scale${axis}(0)` },
        { opacity: 0.2, offset: 0.2 },
        { opacity: 0.2, transform: `scale${axis}(1)`, offset: 0.6 },
        { opacity: 0, transform: `scale${axis}(1)` },
      ],
      { duration: 1000, delay, easing: "cubic-bezier(.4,0,.2,1)" },
    );
  }
  for (let band = 0; band < 4; band += 1) {
    const part = addPart(
      "grid",
      `inset:0;clip-path:inset(0 ${75 - band * 25}% 0 ${band * 25}%)`,
      [{ opacity: 0 }, { opacity: 0.18, offset: 0.35 }, { opacity: 1 }],
      { duration: 850, delay: 360 + band * 90, easing: "ease-out" },
    );
    Object.assign(part.style, {
      backgroundImage: image,
      backgroundSize: size,
      backgroundPosition: position,
      backgroundRepeat: repeat,
    });
  }
  let stopped = false;
  const cancel = () => {
    if (stopped) return;
    stopped = true;
    for (const animation of animations) animation.cancel();
    for (const { property, value, priority } of original)
      host.style.setProperty(property, value, priority);
    layer.remove();
    document.removeEventListener("visibilitychange", cancel);
    preference.reduced.removeEventListener("change", cancel);
    preference.forced.removeEventListener("change", cancel);
    if (backdrops.get(host) === cancel) backdrops.delete(host);
  };
  backdrops.set(host, cancel);
  document.addEventListener("visibilitychange", cancel);
  preference.reduced.addEventListener("change", cancel);
  preference.forced.addEventListener("change", cancel);
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(cancel);
  return cancel;
}

export function playThemeMotion(host: HTMLElement | null, kind: ThemeMotion): () => void {
  const preference = motionPreference(host);
  if (!host || !preference) return noop;
  const { reduced, forced } = preference;

  const runs = active.get(host) ?? new Map<ThemeMotion, () => void>();
  active.set(host, runs);
  runs.get(kind)?.();
  const layer = document.createElement("div");
  layer.dataset.themeMotion = kind;
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:absolute;inset:0;pointer-events:none;z-index:30;overflow:clip;border-radius:inherit;color:var(--t3-event-accent,var(--primary))";
  host.append(layer);
  const animations: Animation[] = [];
  const add = (css: string) => {
    const part = document.createElement("span");
    part.style.cssText = `position:absolute;pointer-events:none;${css}`;
    layer.append(part);
    return part;
  };

  if (kind === "sent") {
    const signal = add("top:0;left:0;width:24%;height:2px;background:currentColor");
    animations.push(
      signal.animate(
        [
          { transform: "translateX(0)", opacity: 0 },
          { opacity: 1, offset: 0.15 },
          { opacity: 1, offset: 0.8 },
          { transform: "translateX(317%)", opacity: 0 },
        ],
        { duration: 460, easing: "cubic-bezier(.2,.65,.3,1)" },
      ),
    );
  } else {
    for (const vertical of ["top", "bottom"]) {
      for (const horizontal of ["left", "right"]) {
        add(
          `${vertical}:0;${horizontal}:0;width:14px;height:10px;border-${vertical}:2px solid currentColor;border-${horizontal}:2px solid currentColor`,
        );
      }
      if (kind === "open") {
        const line = add(
          `${vertical}:0;left:0;width:100%;height:1px;background:currentColor;transform-origin:left`,
        );
        animations.push(
          line.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
            duration: 340,
            easing: "cubic-bezier(.2,.65,.3,1)",
            fill: "forwards",
          }),
        );
      }
    }
    animations.push(
      layer.animate(
        [
          { opacity: 0 },
          { opacity: kind === "open" ? 0.55 : 1, offset: 0.2 },
          { opacity: kind === "open" ? 0.55 : 1, offset: 0.55 },
          { opacity: 0 },
        ],
        { duration: kind === "open" ? 440 : 680 },
      ),
    );
  }

  const cancel = () => {
    for (const animation of animations) animation.cancel();
    layer.remove();
    document.removeEventListener("visibilitychange", cancel);
    reduced.removeEventListener("change", cancel);
    forced.removeEventListener("change", cancel);
    if (runs.get(kind) === cancel) runs.delete(kind);
  };
  runs.set(kind, cancel);
  document.addEventListener("visibilitychange", cancel);
  reduced.addEventListener("change", cancel);
  forced.addEventListener("change", cancel);
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(cancel);
  return cancel;
}
