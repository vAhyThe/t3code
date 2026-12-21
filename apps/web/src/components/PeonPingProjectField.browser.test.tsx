/* oxlint-disable t3code/no-mock-soup-in-tests -- Preserve the fork integration fixtures while upgrading to the new Story test infrastructure. */
import { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";

const fixtures = vi.hoisted(() => ({ setGlobal: vi.fn() }));

vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      peonPingStatus: (() => "peonPingStatus") as never,
      peonPingPacks: (() => "peonPingPacks") as never,
      peonPingSetGlobal: "peonPingSetGlobal" as never,
      peonPingPreview: "peonPingPreview" as never,
    },
  };
});
vi.mock(import("../state/query"), async (original) => {
  const actual = await original();
  const view = (data: unknown) => ({
    data,
    dataUpdatedAt: 1,
    error: null,
    failure: null,
    isPending: false,
    isSuccess: true,
    refresh: () => undefined,
  });
  return {
    ...actual,
    // The status never catches up here, so only the set's answer can stop a second question.
    useEnvironmentQuery: ((atom: unknown) =>
      atom === "peonPingStatus"
        ? view({ available: true, globalPack: "glados", globalEnabled: true })
        : atom === "peonPingPacks"
          ? view(null)
          : actual.useEnvironmentQuery(atom as never)) as never,
  };
});
vi.mock(import("../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) =>
    command === "peonPingSetGlobal" ? fixtures.setGlobal : vi.fn()) as never,
}));

import { PeonPingProjectField } from "./PeonPingProjectField";
import type { PeonPingDraft } from "./peonPing/PeonPingPicker";

const environmentId = EnvironmentId.make("environment-1");
const QUESTION = "Peon-ping plays everywhere right now";

function Harness() {
  const [value, setValue] = useState<PeonPingDraft>({ enabled: false, pack: null });
  return <PeonPingProjectField environmentId={environmentId} value={value} onChange={setValue} />;
}

function reset() {
  window.localStorage.clear();
  fixtures.setGlobal.mockReset();
}

const toggle = () => userEvent.click(page.getByRole("switch", { name: /Enable peon-ping/ }));

describe("PeonPingProjectField", () => {
  it("asks once per viewer, whatever the answer", async () => {
    reset();
    await using _screen = await render(<Harness />);

    await toggle();
    await userEvent.click(page.getByRole("button", { name: "Keep playing" }));
    await expect.element(page.getByText(QUESTION)).not.toBeInTheDocument();
    expect(window.localStorage.getItem("t3.peonPing.globalMuteAsked")).toBe("1");

    await toggle();
    await toggle();
    await expect.element(page.getByRole("switch", { name: /Enable peon-ping/ })).toBeChecked();
    expect(page.getByText(QUESTION).query()).toBeNull();
    expect(fixtures.setGlobal).not.toHaveBeenCalled();
  });

  it("trusts the mute's answer when storage is unavailable", async () => {
    reset();
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    fixtures.setGlobal.mockResolvedValueOnce(
      AsyncResult.success({
        available: true,
        globalPack: "glados",
        globalEnabled: false,
      }),
    );
    try {
      await using _screen = await render(<Harness />);

      await toggle();
      await userEvent.click(page.getByRole("button", { name: "Yes, turn it off" }));
      expect(fixtures.setGlobal).toHaveBeenCalledExactlyOnceWith({
        environmentId,
        input: { enabled: false },
      });

      await toggle();
      await toggle();
      await expect.element(page.getByRole("switch", { name: /Enable peon-ping/ })).toBeChecked();
      expect(page.getByText(QUESTION).query()).toBeNull();
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});
