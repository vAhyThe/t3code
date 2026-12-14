import type { PeonPingPack, PeonPingPacksResult, PeonPingStatus } from "@t3tools/contracts";
import { useState, useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { PeonPingPickerView } from "./PeonPingPicker";
import type { PeonPingDraft } from "./peonPingPicker.logic";
import {
  createPeonPreviewPlayer,
  type PeonPreview,
  type PeonPreviewAudio,
  type PeonPreviewPlayer,
} from "./usePeonPreview";

const STATUS: PeonPingStatus = {
  available: true,
  globalPack: "glados",
  globalEnabled: true,
};

const pack = (overrides: Partial<PeonPingPack> & { name: string }): PeonPingPack => ({
  displayName: overrides.name,
  language: "en",
  tags: [],
  installed: false,
  sizeBytes: null,
  previewUrl: null,
  ...overrides,
});

const GLADOS = pack({
  name: "glados",
  displayName: "GLaDOS (Portal)",
  installed: true,
  previewUrl: "https://example.com/glados.mp3",
});
const PEASANT_CZ = pack({
  name: "peasant_cz",
  displayName: "Lidský rolník (CZ)",
  language: "cs",
  installed: true,
  previewUrl: "https://example.com/peasant.mp3",
});

class FakeAudio implements PeonPreviewAudio {
  src = "";
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  addEventListener() {}
  removeEventListener() {}
}

function usePlayerPreview(player: PeonPreviewPlayer): PeonPreview {
  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, player.getPlaying);
  return {
    play: (target) => void player.play(target, async () => null),
    stop: () => player.stop(),
    playing,
  };
}

function Harness(props: {
  readonly initial: PeonPingDraft;
  readonly packs?: PeonPingPacksResult | null;
  readonly onChange: (draft: PeonPingDraft) => void;
  readonly player: PeonPreviewPlayer;
}) {
  const [value, setValue] = useState(props.initial);
  const [open, setOpen] = useState(false);
  const preview = usePlayerPreview(props.player);
  return (
    <PeonPingPickerView
      status={STATUS}
      value={value}
      onChange={(draft) => {
        props.onChange(draft);
        setValue(draft);
      }}
      packs={props.packs ?? null}
      open={open}
      onOpenChange={setOpen}
      preview={preview}
    />
  );
}

const makePlayer = () => {
  const audio = new FakeAudio();
  const player = createPeonPreviewPlayer({
    createAudio: () => audio,
    createObjectUrl: () => "blob:unused",
    revokeObjectUrl: () => {},
  });
  return { audio, player };
};

const CATALOG_DOWN: PeonPingPacksResult = {
  packs: [GLADOS, PEASANT_CZ],
  catalogError: "fetch failed",
};

describe("PeonPingPicker", () => {
  it("turns on with the global pack", async () => {
    const onChange = vi.fn();
    const { player } = makePlayer();
    await using screen = await render(
      <Harness initial={{ enabled: false, pack: null }} onChange={onChange} player={player} />,
    );

    await expect
      .element(screen.getByText("Doesn't apply to Claude instances with their own config folder."))
      .toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch"));

    expect(onChange).toHaveBeenCalledWith({ enabled: true, pack: "glados" });
    await expect.element(screen.getByText("Sound pack")).toBeInTheDocument();
  });

  it("selects an installed pack while the catalog is down", async () => {
    const onChange = vi.fn();
    const { player } = makePlayer();
    await using screen = await render(
      <Harness
        initial={{ enabled: true, pack: "glados" }}
        packs={CATALOG_DOWN}
        onChange={onChange}
        player={player}
      />,
    );

    await userEvent.click(screen.getByRole("combobox"));
    await expect
      .element(
        page.getByText("Couldn't load the pack catalog. Installed packs are still available."),
      )
      .toBeInTheDocument();
    await userEvent.click(page.getByRole("option", { name: /Lidský rolník/ }));

    expect(onChange).toHaveBeenCalledWith({ enabled: true, pack: "peasant_cz" });
  });

  it("plays a row preview without selecting the row, and a second preview stops the first", async () => {
    const onChange = vi.fn();
    const { audio, player } = makePlayer();
    await using screen = await render(
      <Harness
        initial={{ enabled: true, pack: "glados" }}
        packs={CATALOG_DOWN}
        onChange={onChange}
        player={player}
      />,
    );

    await userEvent.click(screen.getByRole("combobox"));
    const peasantRow = page.getByRole("option", { name: /Lidský rolník/ });
    const gladosRow = page.getByRole("option", { name: /GLaDOS/ });
    await userEvent.click(peasantRow.getByRole("button", { name: /Play preview/ }));

    await expect
      .element(peasantRow.getByRole("button", { name: "Stop preview" }))
      .toBeInTheDocument();
    expect(audio.src).toBe(PEASANT_CZ.previewUrl);
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.click(gladosRow.getByRole("button", { name: /Play preview/ }));

    await expect
      .element(gladosRow.getByRole("button", { name: "Stop preview" }))
      .toBeInTheDocument();
    await expect
      .element(peasantRow.getByRole("button", { name: /Play preview/ }))
      .toBeInTheDocument();
    expect(audio.pause).toHaveBeenCalled();
    expect(audio.src).toBe(GLADOS.previewUrl);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
    await expect.element(page.getByRole("listbox")).toBeInTheDocument();
  });
});
