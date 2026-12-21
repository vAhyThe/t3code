import { updateDesktopDockActivity } from "./desktopThemeIcon";
import { expect, it, vi } from "vite-plus/test";
import { fakeTimers, stubGlobal } from "../test/render";

import { applyThemeCss } from "./themeCss";

it("keeps the desktop icon on the latest theme and restores the default without an icon", async () => {
  const icons: Array<string | null> = [];
  using _bridge = stubGlobal("desktopBridge", {
    setThemeIcon: async (image: string | null) => {
      icons.push(image);
      return true;
    },
  });
  using _css = { [Symbol.dispose]: () => applyThemeCss(undefined) };
  const css = (fill: string) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${fill}"/></svg>`;
    return `:root { --t3-app-icon: url("data:image/svg+xml;base64,${btoa(svg)}"); }`;
  };
  applyThemeCss(css("#ff0000"));
  applyThemeCss(css("#00ff00"));
  await vi.waitFor(() => expect(icons).toHaveLength(1));
  const image = new Image();
  image.src = icons[0]!;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, 1, 1);
  expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([0, 255, 0, 255]);

  applyThemeCss(undefined);
  await vi.waitFor(() =>
    expect(icons).toEqual([expect.stringMatching(/^data:image\/png;base64,/), null]),
  );
});

it("keeps theme clocks on local calendar time across midnight, suspension and theme changes", async () => {
  using _timers = fakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  using _visibility = { [Symbol.dispose]: () => visibility.mockRestore() };
  const probe = document.createElement("div");
  probe.dataset.themeClockProbe = "";
  document.body.append(probe);
  using _probe = { [Symbol.dispose]: () => probe.remove() };
  using _css = { [Symbol.dispose]: () => applyThemeCss(undefined) };
  const content = () => getComputedStyle(probe, "::before").content;

  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
  applyThemeCss(
    '[data-theme-clock-probe]::before { content: var(--t3-clock-time, "missing") " | " var(--t3-clock-day, "missing"); }',
  );
  expect(content()).toContain("23:59:59");
  expect(content()).toContain("365");

  await vi.advanceTimersByTimeAsync(1000);
  expect(content()).toContain("00:00:00");
  expect(content()).toContain("001");

  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  vi.setSystemTime(new Date(2028, 2, 1, 8, 9, 8));
  await vi.advanceTimersByTimeAsync(2000);
  expect(content()).toContain("00:00:00");
  expect(content()).toContain("001");
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(content()).toContain("08:09:10");
  expect(content()).toContain("061");

  applyThemeCss(undefined);
  expect(document.documentElement.style.getPropertyValue("--t3-clock-time")).toBe("");
  expect(document.documentElement.style.getPropertyValue("--t3-clock-day")).toBe("");
});

it("applies theme CSS and drops every rule that would load a remote file", () => {
  const probe = document.createElement("div");
  probe.dataset.themeCssProbe = "";
  document.body.append(probe);
  using _probe = { [Symbol.dispose]: () => probe.remove() };
  using _css = { [Symbol.dispose]: () => applyThemeCss(undefined) };

  applyThemeCss(`
    @import url(https://example.com/sheet.css);
    @namespace svg url(http://www.w3.org/2000/svg);
    @property --registered { syntax: "<url>"; inherits: false; initial-value: url(https://example.com/d); }
    @counter-style leak { system: cyclic; symbols: url(https://example.com/f); }
    @keyframes leak { to { background-image: url(https://example.com/g); } }
    :root { --leak: u\\72l(https://example.com/a); }
    [data-theme-css-probe] {
      color: rgb(1, 2, 3);
      background-image: u\\72l(https://example.com/b);
      list-style-image: var(--leak);
      border-image-source: var(--registered);
      mask-image: v\\61r(--none, u\\72l(https://example.com/e));
      @media (min-width: 0px) { cursor: url(https://example.com/c), auto; }
    }
    [data-theme-css-probe] { background: var(--none, url(https://example.com/h)); }
    @keyframes shorthand { to { border-image: var(--none, url(https://example.com/i)); } }
    [data-workspace-area="conversation"] { background: var(--theme-background-image) center / cover no-repeat; }
  `);

  const style = getComputedStyle(probe);
  expect(style.color).toBe("rgb(1, 2, 3)");
  expect(style.backgroundImage).toBe("none");
  expect(style.listStyleImage).toBe("none");
  expect(style.borderImageSource).toBe("none");
  expect(style.maskImage).toBe("none");
  const themeCssText = () =>
    document.adoptedStyleSheets
      .flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText))
      .join("\n");
  expect(themeCssText()).not.toContain("example.com");
  expect(themeCssText()).toContain(
    "background: var(--theme-background-image) center / cover no-repeat;",
  );
  expect(style.cursor).toBe("auto");

  // A later longhand hides the shorthand's text from CSSOM, and the browser still loads its url().
  applyThemeCss(`
    [data-theme-css-probe] { mask: v\\61r(--none, u\\72l(https://example.com/k)); mask-size: auto; }
    [data-theme-css-probe] { list-style: env(t3-none, url(https://example.com/l)); list-style-type: disc; }
    @keyframes hidden { to { background: var(--none, url(https://example.com/m)); background-color: red; } }
    [data-theme-css-probe] { border-image: var(--none, url(https://example.com/n)); border-image-slice: 1; }
    [data-theme-css-probe] { animation: hidden 1s forwards paused; animation-delay: -1s; }
  `);
  expect(style.maskImage).toBe("none");
  expect(style.listStyleImage).toBe("none");
  expect(style.borderImageSource).toBe("none");
  expect(style.backgroundImage).toBe("none");
  expect(style.backgroundColor).toBe("rgb(255, 0, 0)");

  // Every function that names a file is refused, in a font face and behind `all` too.
  applyThemeCss(`
    @font-face { font-family: remote; src: url(https://example.com/o.woff2); }
    [data-theme-css-probe] { background: var(--none, image-set("https://example.com/p" 1x)); background-color: red; }
    [data-theme-css-probe] { mask: var(--none, -webkit-cross-fade(url(https://example.com/q), url(https://example.com/r), 50%)); mask-size: auto; }
    [data-theme-css-probe] { all: var(--none, url(https://example.com/s)); font-size: 12px; }
    body { [data-theme-css-probe] { list-style: if(style(--none: 1): none; else: url(https://example.com/t)); list-style-type: disc; } }
  `);
  expect(themeCssText()).not.toContain("example.com");
  expect(style.backgroundImage).toBe("none");
  expect(style.maskImage).toBe("none");
  expect(style.listStyleImage).toBe("none");

  // The same shape without a fetch stays, whatever the rest of the sheet holds.
  applyThemeCss(`
    [data-theme-css-probe] {
      --edge: 4px solid red; border: var(--edge); border-left-width: 0;
      background: var(--none, linear-gradient(red, blue)); background-color: red;
    }
    .unused { c\\6flor: red; b\\61 ckground: var(--none); cursor: url(https://example.com/x), auto; }
    .unused { background: var(--none, url(https://example.com/y)); background-size: auto; }
  `);
  expect(themeCssText()).not.toContain("example.com");
  expect(style.borderTopWidth).toBe("4px");
  expect(style.borderLeftWidth).toBe("0px");
  expect(style.backgroundImage).toContain("linear-gradient");

  applyThemeCss(undefined);
  expect(getComputedStyle(probe).color).not.toBe("rgb(1, 2, 3)");
});

it("bounds Dock animation work and stops all updates when idle or reduced motion is enabled", async () => {
  const icons: Array<string | null> = [];
  using _bridge = stubGlobal("desktopBridge", {
    setThemeIcon: async (image: string | null) => {
      icons.push(image);
      return true;
    },
  });
  const media = new EventTarget();
  let reduced = false;
  Object.defineProperty(media, "matches", { get: () => reduced });
  using _media = stubGlobal("matchMedia", () => media);
  using _cleanup = {
    [Symbol.dispose]: () => {
      updateDesktopDockActivity(false, false);
      applyThemeCss(undefined);
    },
  };
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#ee5b3f"/></svg>';
  applyThemeCss(
    `:root { --t3-dock-pulse: 1; --t3-app-icon: url("data:image/svg+xml;base64,${btoa(svg)}"); }`,
  );
  await vi.waitFor(() => expect(icons).toHaveLength(1));
  const base = icons[0];
  using _timers = fakeTimers();
  updateDesktopDockActivity(true, false);
  await vi.advanceTimersByTimeAsync(3200);
  expect(icons.length).toBeLessThanOrEqual(18);
  expect(new Set(icons).size).toBeGreaterThan(2);
  updateDesktopDockActivity(false, true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(icons.at(-1)).toBe(base);
  const idleCount = icons.length;
  await vi.advanceTimersByTimeAsync(5000);
  expect(icons).toHaveLength(idleCount);
  updateDesktopDockActivity(true, false);
  await vi.advanceTimersByTimeAsync(400);
  reduced = true;
  media.dispatchEvent(new Event("change"));
  await vi.advanceTimersByTimeAsync(0);
  const reducedCount = icons.length;
  expect(icons.at(-1)).toBe(base);
  await vi.advanceTimersByTimeAsync(5000);
  expect(icons).toHaveLength(reducedCount);
});
