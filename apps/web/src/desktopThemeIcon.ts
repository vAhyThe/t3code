import type { DesktopBridge } from "@t3tools/contracts";

let lastSource: string | null | undefined;
let lastBridge: DesktopBridge["setThemeIcon"] | undefined;
let revision = 0;
let baseIcon: string | null = null;
let frames: readonly string[] = [];
let busy = false;
let flashSteps = 0;
let step = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let writes = Promise.resolve();
let stopMotionListener: (() => void) | undefined;
let reducedMotion = false;
let motionEnabled = false;
let animationRevision = 0;

function stopAnimation() {
  animationRevision++;
  clearTimeout(timer);
  timer = undefined;
}

function writeIcon(image: string | null, current: number): Promise<boolean> {
  const bridge = window.desktopBridge;
  if (!bridge?.setThemeIcon) return Promise.resolve(false);
  const write = writes.then(() => (current === revision ? bridge.setThemeIcon(image) : false));
  writes = write.then(
    () => undefined,
    () => undefined,
  );
  return write;
}

async function renderIcon(source: string): Promise<{ base: string; frames: readonly string[] }> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot render the theme's application icon.");
  context.drawImage(image, 0, 0, 1024, 1024);
  const base = canvas.toDataURL("image/png");
  if (!motionEnabled) return { base, frames: [] };
  // Render once at Dock resolution. Playback reuses PNGs; it never redraws a canvas.
  canvas.width = canvas.height = 256;
  context.drawImage(image, 0, 0, 256, 256);
  const pixels = context.getImageData(0, 0, 256, 256);
  const original = new Uint8ClampedArray(pixels.data);
  const pulse = Array.from({ length: 8 }, (_, frame) => {
    const brightness = 0.4 + (0.6 * (1 - Math.cos((frame * Math.PI) / 7))) / 2;
    for (let index = 0; index < original.length; index += 4) {
      const red = original[index]!;
      const green = original[index + 1]!;
      const blue = original[index + 2]!;
      if (red < 80 || red < green * 1.6 || red < blue * 1.6) continue;
      pixels.data[index] = 7 + (red - 7) * brightness;
      pixels.data[index + 1] = 9 + (green - 9) * brightness;
      pixels.data[index + 2] = 10 + (blue - 10) * brightness;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  });
  return { base, frames: [...pulse, ...pulse.toReversed()] };
}

function animate() {
  stopAnimation();
  if (baseIcon === null) return;
  const current = revision;
  const animation = animationRevision;
  if (!motionEnabled || reducedMotion || frames.length === 0 || (!busy && flashSteps === 0)) {
    void writeIcon(baseIcon, current).catch(() => undefined);
    return;
  }
  const tick = async () => {
    if (animation !== animationRevision || current !== revision) return;
    const flashing = flashSteps > 0;
    const frame = flashing
      ? frames[flashSteps % 2 === 0 ? 7 : 0]!
      : frames[step++ % frames.length]!;
    if (flashing) flashSteps--;
    try {
      if (!(await writeIcon(frame, current))) return;
    } catch {
      return;
    }
    if (animation !== animationRevision || current !== revision) return;
    if (busy || flashSteps > 0)
      timer = setTimeout(() => {
        void tick();
      }, 200);
    else void writeIcon(baseIcon, current).catch(() => undefined);
  };
  void tick();
}

export function updateDesktopDockActivity(nextBusy: boolean, completed: boolean): void {
  if (busy === nextBusy && !completed) return;
  busy = nextBusy;
  if (completed) flashSteps = 4;
  animate();
}

export function syncDesktopThemeIcon(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const bridge = window.desktopBridge;
  if (typeof bridge?.setThemeIcon !== "function") return;
  const style = getComputedStyle(document.documentElement);
  const value = style.getPropertyValue("--t3-app-icon").trim();
  const nextMotion = style.getPropertyValue("--t3-dock-pulse").trim() === "1";
  const source =
    /^url\(\s*(["']?)(data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/]+={0,2})\1\s*\)$/.exec(
      value,
    )?.[2] ?? null;
  if (lastBridge !== bridge.setThemeIcon) {
    lastBridge = bridge.setThemeIcon;
    lastSource = undefined;
  }
  if (lastSource === source && motionEnabled === nextMotion) return;
  stopAnimation();
  stopMotionListener?.();
  motionEnabled = nextMotion;
  lastSource = source;
  baseIcon = null;
  frames = [];
  flashSteps = 0;
  step = 0;
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  reducedMotion = media.matches;
  const onMotion = () => {
    reducedMotion = media.matches;
    flashSteps = 0;
    animate();
  };
  media.addEventListener("change", onMotion);
  stopMotionListener = () => media.removeEventListener("change", onMotion);
  const current = ++revision;
  void (async () => {
    try {
      const rendered = source === null ? null : await renderIcon(source);
      if (current !== revision) return;
      baseIcon = rendered?.base ?? null;
      frames = rendered?.frames ?? [];
      const accepted = await writeIcon(baseIcon, current);
      if (!accepted && current === revision) lastSource = undefined;
      if (current === revision && busy) animate();
    } catch {
      if (current !== revision) return;
      lastSource = undefined;
      console.warn("Could not apply the theme's application icon; restoring the default.");
      await writeIcon(null, current).catch(() => undefined);
    }
  })();
}

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    revision++;
    stopAnimation();
    stopMotionListener?.();
  });
