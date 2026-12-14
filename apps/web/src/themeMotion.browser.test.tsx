import { expect, it, vi } from "vite-plus/test";
import { render } from "../test/render";
import { useChatThemeMotion } from "./components/chat/useChatThemeMotion";
import { playThemeMotion } from "./themeMotion";

function fixture() {
  const host = document.createElement("div");
  host.style.cssText = "position:relative;width:400px;height:120px;--t3-event-motion:1";
  host.innerHTML = "<p>Text remains readable.</p>";
  document.body.append(host);
  return { host, [Symbol.dispose]: () => host.remove() };
}

it("keeps event motion finite, leaves content still, and cancels only the replaced event", async () => {
  using probe = fixture();
  const textBox = probe.host.firstElementChild!.getBoundingClientRect().toJSON();
  using _first = { [Symbol.dispose]: playThemeMotion(probe.host, "sent") };
  const first = probe.host.querySelector('[data-theme-motion="sent"]');
  expect(first).not.toBeNull();
  using _second = { [Symbol.dispose]: playThemeMotion(probe.host, "sent") };
  using _attention = { [Symbol.dispose]: playThemeMotion(probe.host, "attention") };
  expect(first!.isConnected).toBe(false);
  const animations = probe.host.getAnimations({ subtree: true });
  expect(animations.length).toBeGreaterThan(0);
  for (const animation of animations) {
    expect(animation.effect!.getTiming().iterations).toBe(1);
    animation.finish();
  }
  await vi.waitFor(() => expect(probe.host.querySelector("[data-theme-motion]")).toBeNull());
  expect(probe.host.firstElementChild!.getBoundingClientRect().toJSON()).toEqual(textBox);
});

it("respects theme opt-in, reduced motion and hidden tabs", () => {
  using probe = fixture();
  probe.host.style.removeProperty("--t3-event-motion");
  using _off = { [Symbol.dispose]: playThemeMotion(probe.host, "open") };
  expect(probe.host.getAnimations({ subtree: true })).toHaveLength(0);

  probe.host.style.setProperty("--t3-event-motion", "1");
  using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  using _hidden = { [Symbol.dispose]: playThemeMotion(probe.host, "sent") };
  expect(probe.host.querySelector("[data-theme-motion]")).toBeNull();
  _visibility.mockReturnValue("visible");
  const nativeMatchMedia = window.matchMedia.bind(window);
  using _media = vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const result = nativeMatchMedia(query);
    Object.defineProperty(result, "matches", { value: query.includes("prefers-reduced-motion") });
    return result;
  });
  using _reduced = { [Symbol.dispose]: playThemeMotion(probe.host, "attention") };
  expect(probe.host.querySelector("[data-theme-motion]")).toBeNull();
});

function Chat({
  threadKey,
  ready = true,
  pending = [],
}: {
  threadKey: string;
  ready?: boolean;
  pending?: string[];
}) {
  const { columnRef, composerRef, onMessageSent } = useChatThemeMotion({
    threadKey,
    ready,
    pendingRequestIds: pending,
  });
  return (
    <div
      ref={columnRef}
      style={
        {
          position: "relative",
          width: 400,
          height: 200,
          "--t3-event-motion": "1",
        } as React.CSSProperties
      }
    >
      <div ref={composerRef} data-testid="composer" style={{ position: "relative", height: 100 }}>
        <button onClick={() => onMessageSent(threadKey)}>Accepted</button>
        <button onClick={() => onMessageSent("previous-thread")}>Late receipt</button>
      </div>
    </div>
  );
}

it("baselines loaded requests, highlights new requests once and cancels on navigation", async () => {
  // The hook owns DOM effects; routing itself is represented by its thread key.
  await using screen = await render(<Chat threadKey="a" ready={false} />, { router: false });
  const layers = (kind: string) => document.querySelectorAll(`[data-theme-motion="${kind}"]`);
  expect(layers("open")).toHaveLength(0);
  await screen.rerender(<Chat threadKey="a" pending={["old-question"]} />);
  expect(layers("open")).toHaveLength(1);
  expect(layers("attention")).toHaveLength(0);
  await screen.rerender(<Chat threadKey="a" pending={["old-question", "new-approval"]} />);
  expect(layers("attention")).toHaveLength(1);
  const attention = layers("attention")[0]!;
  for (const animation of attention.getAnimations({ subtree: true })) animation.finish();
  await vi.waitFor(() => expect(layers("attention")).toHaveLength(0));
  await screen.rerender(<Chat threadKey="a" pending={["new-approval"]} />);
  expect(layers("attention")).toHaveLength(0);
  await screen.getByRole("button", { name: "Accepted", exact: true }).click();
  expect(layers("sent")).toHaveLength(1);
  await screen.rerender(<Chat threadKey="b" pending={["history-question"]} />);
  expect(layers("sent")).toHaveLength(0);
  expect(layers("attention")).toHaveLength(0);
  await screen.getByRole("button", { name: "Late receipt" }).click();
  expect(layers("sent")).toHaveLength(0);
});
