import type { DesktopBridge } from "@t3tools/contracts";

let lastSource: string | null | undefined;
let lastBridge: DesktopBridge["setThemeIcon"] | undefined;
let revision = 0;

async function toPng(source: string): Promise<string> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot render the theme's application icon.");
  context.drawImage(image, 0, 0, 1024, 1024);
  return canvas.toDataURL("image/png");
}

export function syncDesktopThemeIcon(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const bridge = window.desktopBridge;
  if (typeof bridge?.setThemeIcon !== "function") return;
  const value = getComputedStyle(document.documentElement).getPropertyValue("--t3-app-icon").trim();
  const source =
    /^url\(\s*(["']?)(data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/]+={0,2})\1\s*\)$/.exec(
      value,
    )?.[2] ?? null;
  if (lastBridge !== bridge.setThemeIcon) {
    lastBridge = bridge.setThemeIcon;
    lastSource = undefined;
  }
  if (lastSource === source) return;
  lastSource = source;
  const current = ++revision;
  void (async () => {
    try {
      const png = source === null ? null : await toPng(source);
      if (current !== revision) return;
      const accepted = await bridge.setThemeIcon(png);
      if (!accepted && current === revision) lastSource = undefined;
    } catch {
      if (current !== revision) return;
      lastSource = undefined;
      console.warn("Could not apply the theme's application icon; restoring the default.");
      await bridge.setThemeIcon(null).catch(() => undefined);
    }
  })();
}

if (import.meta.hot) import.meta.hot.dispose(() => revision++);
