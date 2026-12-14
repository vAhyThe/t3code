import { useState, type CSSProperties } from "react";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { revealThemeBackdrop } from "../../themeMotion";
import { DRAFT_HERO_TRANSITION_ANIMATION_ID } from "./draftHeroTransition";
import { useDraftHeroLayoutTransition } from "./useDraftHeroLayoutTransition";

it("reveals the existing backdrop in stages without moving text and restores its styles on cancellation", async () => {
  const host = document.createElement("div");
  host.style.cssText =
    "position:relative;width:400px;height:300px;--t3-event-motion:1;background-image:radial-gradient(gray 1px,transparent 1px);background-size:104px 104px";
  host.innerHTML = "<p>A first message stays readable.</p>";
  document.body.append(host);
  using _host = { [Symbol.dispose]: () => host.remove() };
  const background = getComputedStyle(host).backgroundImage;
  const textBox = host.firstElementChild!.getBoundingClientRect().toJSON();
  using _motion = { [Symbol.dispose]: revealThemeBackdrop(host) };
  const layer = host.querySelector<HTMLElement>("[data-theme-hud-reveal]");
  expect(layer).not.toBeNull();
  const animations = layer!.getAnimations({ subtree: true });
  expect(animations.length).toBeGreaterThan(1);
  const firstStarts = ["anchor", "trace", "grid"].map((phase) => {
    const parts = [...layer!.querySelectorAll(`[data-theme-hud-part="${phase}"]`)];
    expect(parts.length).toBeGreaterThan(0);
    return Math.min(
      ...parts.flatMap((part) =>
        part.getAnimations().map((animation) => animation.effect!.getTiming().delay ?? 0),
      ),
    );
  });
  expect(firstStarts[0]).toBeLessThan(firstStarts[1]!);
  expect(firstStarts[1]).toBeLessThan(firstStarts[2]!);
  expect(
    new Set(animations.map((animation) => animation.effect!.getTiming().delay)).size,
  ).toBeGreaterThan(1);
  for (const animation of animations) {
    animation.pause();
    animation.currentTime = 0;
  }
  expect([...layer!.children].every((part) => getComputedStyle(part).opacity === "0")).toBe(true);
  expect(host.firstElementChild!.getBoundingClientRect().toJSON()).toEqual(textBox);
  for (const animation of animations) animation.finish();
  await vi.waitFor(() => expect(host.querySelector("[data-theme-hud-reveal]")).toBeNull());
  expect(getComputedStyle(host).backgroundImage).toBe(background);
  expect(host.style.isolation).toBe("");
  const cancel = revealThemeBackdrop(host);
  cancel();
  expect(host.querySelector("[data-theme-hud-reveal]")).toBeNull();
  expect(getComputedStyle(host).backgroundImage).toBe(background);
});

function Draft({ threadKey = "a", themed = true }: { threadKey?: string; themed?: boolean }) {
  const [hero, setHero] = useState(true);
  const { transitionGroupRef, composerAnchorRef, captureComposerRect } =
    useDraftHeroLayoutTransition(hero, false, 0, threadKey);
  return (
    <div
      data-chat-column
      style={
        {
          position: "relative",
          width: 400,
          height: 600,
          "--t3-event-motion": themed ? "1" : "0",
        } as CSSProperties
      }
    >
      <div
        data-workspace-area="conversation"
        style={{ height: "100%", backgroundImage: "radial-gradient(gray 1px,transparent 1px)" }}
      />
      <div
        style={
          hero
            ? { position: "absolute", inset: 0, display: "flex", alignItems: "center" }
            : { position: "absolute", bottom: 0, width: "100%" }
        }
      >
        <div ref={transitionGroupRef} style={{ width: "100%" }}>
          <div ref={composerAnchorRef} data-testid="input" style={{ height: 100 }}>
            INPUT SYSTEM
          </div>
        </div>
      </div>
      <button
        style={{ position: "absolute", top: 0 }}
        onClick={() => {
          captureComposerRect();
          setHero(false);
        }}
      >
        Send first prompt
      </button>
    </div>
  );
}

it("slides the themed input from its previous position even with panel animations off and cancels when changing chats", async () => {
  // The fixture drives the layout hook directly; no router participates in its measurements.
  await using screen = await render(<Draft />, { router: false });
  const input = screen.container.querySelector<HTMLElement>('[data-testid="input"]')!;
  const before = input.getBoundingClientRect().top;
  await screen.getByRole("button", { name: "Send first prompt" }).click();
  const slide = screen.container
    .getAnimations({ subtree: true })
    .find((animation) => animation.id === DRAFT_HERO_TRANSITION_ANIMATION_ID);
  expect(slide).toBeDefined();
  slide!.pause();
  slide!.currentTime = 0;
  expect(input.getBoundingClientRect().top).toBeCloseTo(before);
  slide!.currentTime = Number(slide!.effect!.getTiming().duration) / 2;
  expect(input.getBoundingClientRect().top).toBeGreaterThan(before);
  expect(input.getBoundingClientRect().top).toBeLessThan(before + 250);
  expect(screen.container.querySelector("[data-theme-hud-reveal]")).not.toBeNull();
  await screen.rerender(<Draft threadKey="b" />);
  expect(screen.container.getAnimations({ subtree: true })).toHaveLength(0);
  expect(screen.container.querySelector("[data-theme-hud-reveal]")).toBeNull();
});

it.each([
  { themed: false, reduced: false },
  { themed: true, reduced: true },
])(
  "keeps docking immediate for an unthemed or reduced-motion client: $themed/$reduced",
  async ({ themed, reduced }) => {
    const nativeMatchMedia = window.matchMedia.bind(window);
    using _media = vi.spyOn(window, "matchMedia").mockImplementation((query) => {
      const result = nativeMatchMedia(query);
      Object.defineProperty(result, "matches", {
        value: query.includes("prefers-reduced-motion") && reduced,
      });
      return result;
    });
    // This checks the DOM animation policy without a router or server.
    await using screen = await render(<Draft themed={themed} />, { router: false });
    await screen.getByRole("button", { name: "Send first prompt" }).click();
    expect(screen.container.getAnimations({ subtree: true })).toHaveLength(0);
    expect(screen.container.querySelector("[data-theme-hud-reveal]")).toBeNull();
  },
);
