import type { PeonPingPack, PeonPingPacksResult, PeonPingStatus } from "@t3tools/contracts";

export interface PeonPingDraft {
  readonly enabled: boolean;
  readonly pack: string | null;
}

export type PeonPackTab = "installed" | "all";

export type PeonPackListNotice = "loading" | "catalogError" | "error" | null;

/** The catalog has hundreds of packs; past this many rows the user should refine the search. */
const PEON_PACK_RENDER_LIMIT = 100;

/** Turning on without a pack picks the machine's global pack; turning off keeps the choice. */
export function nextPeonPingDraftOnToggle(
  enabled: boolean,
  current: PeonPingDraft,
  status: PeonPingStatus,
): PeonPingDraft {
  if (!enabled) return { enabled: false, pack: current.pack };
  return { enabled: true, pack: current.pack ?? status.globalPack };
}

function foldSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

// Packs come from one query result, so their folded text is reused across keystrokes.
const searchTextCache = new WeakMap<PeonPingPack, string>();

function packSearchText(pack: PeonPingPack): string {
  let text = searchTextCache.get(pack);
  if (text === undefined) {
    text = foldSearchText(
      [pack.name, pack.displayName, pack.language ?? "", ...pack.tags].join("\n"),
    );
    searchTextCache.set(pack, text);
  }
  return text;
}

export function filterPeonPacks(
  packs: readonly PeonPingPack[],
  query: string,
): readonly PeonPingPack[] {
  const needle = foldSearchText(query.trim());
  if (needle.length === 0) return packs;
  return packs.filter((pack) => packSearchText(pack).includes(needle));
}

export interface PeonPackList {
  readonly items: readonly PeonPingPack[];
  readonly installedCount: number;
  readonly allCount: number;
  readonly notice: PeonPackListNotice;
}

export function buildPeonPackList(input: {
  readonly result: PeonPingPacksResult | null;
  readonly queryError: string | null;
  readonly tab: PeonPackTab;
  readonly query: string;
}): PeonPackList {
  const packs = input.result?.packs ?? [];
  const installed = packs.filter((pack) => pack.installed);
  const source = input.tab === "installed" ? installed : packs;
  // The list only mounts with the popover, so a missing result means it is still loading.
  const notice: PeonPackListNotice =
    input.result !== null
      ? input.result.catalogError !== null
        ? "catalogError"
        : null
      : input.queryError !== null
        ? "error"
        : "loading";
  return {
    items: filterPeonPacks(source, input.query).slice(0, PEON_PACK_RENDER_LIMIT),
    installedCount: installed.length,
    allCount: packs.length,
    notice,
  };
}

/** Pack downloads are well under 10 MB, so one decimal of MB reads best. */
export function formatPeonPackSize(sizeBytes: number | null, locale: string): string | null {
  if (sizeBytes === null || !Number.isFinite(sizeBytes) || sizeBytes < 0) return null;
  const megabytes = sizeBytes / 1_000_000;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.max(megabytes, 0.1));
  return `${formatted} MB`;
}
