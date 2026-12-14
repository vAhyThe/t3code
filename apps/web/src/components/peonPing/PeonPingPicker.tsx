import type {
  EnvironmentId,
  PeonPingPack,
  PeonPingPacksResult,
  PeonPingProjectState,
  PeonPingStatus,
} from "@t3tools/contracts";
import { ChevronDownIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useId, useState, type MouseEvent, type PointerEvent } from "react";

import { useGT, useLocale } from "gt-react";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  buildPeonPackList,
  formatPeonPackSize,
  nextPeonPingDraftOnToggle,
  type PeonPackListNotice,
  type PeonPackTab,
  type PeonPingDraft,
} from "./peonPingPicker.logic";
import { usePeonPreview, type PeonPreview } from "./usePeonPreview";

export type { PeonPingDraft } from "./peonPingPicker.logic";

export interface PeonPingPickerProps {
  readonly environmentId: EnvironmentId;
  readonly value: PeonPingDraft;
  readonly onChange: (draft: PeonPingDraft) => void;
  /** Only in project settings: the config on disk, for the unmanaged note. */
  readonly state?: PeonPingProjectState;
  readonly busy?: boolean;
  readonly onOverwrite?: () => void;
}

/**
 * Project-level peon-ping switch and pack picker (spec §5.1, variant B). Controlled.
 */
export function PeonPingPicker(props: PeonPingPickerProps) {
  const { environmentId } = props;
  const status = useEnvironmentQuery(
    serverEnvironment.peonPingStatus({ environmentId, input: {} }),
  );
  const [open, setOpen] = useState(false);
  // The catalog is fetched on first open only, then kept for the trigger's display name.
  const [packsRequested, setPacksRequested] = useState(false);
  const packs = useEnvironmentQuery(
    packsRequested ? serverEnvironment.peonPingPacks({ environmentId, input: {} }) : null,
  );
  const preview = usePeonPreview(environmentId);

  return (
    <PeonPingPickerView
      status={status.data}
      value={props.value}
      onChange={props.onChange}
      {...(props.state ? { state: props.state } : {})}
      {...(props.busy !== undefined ? { busy: props.busy } : {})}
      {...(props.onOverwrite ? { onOverwrite: props.onOverwrite } : {})}
      packs={packs.data}
      packsError={packs.error}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPacksRequested(true);
        else preview.stop();
      }}
      preview={preview}
    />
  );
}

export interface PeonPingPickerViewProps {
  readonly status: PeonPingStatus | null;
  readonly value: PeonPingDraft;
  readonly onChange: (draft: PeonPingDraft) => void;
  readonly state?: PeonPingProjectState;
  readonly busy?: boolean;
  readonly onOverwrite?: () => void;
  readonly packs?: PeonPingPacksResult | null;
  readonly packsError?: string | null;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly preview?: PeonPreview | null;
}

/**
 * Before the catalog loads, the chosen pack is usually the global one, so assume it is installed;
 * the server answers null for a pack it does not have and the preview stays silent.
 */
function assumedInstalledPack(name: string): PeonPingPack {
  return {
    name,
    displayName: name,
    language: null,
    tags: [],
    installed: true,
    sizeBytes: null,
    previewUrl: null,
  };
}

function isUnmanaged(state: PeonPingProjectState | undefined): boolean {
  return state?.kind === "unreadable" || (state !== undefined && state.managed === false);
}

export function PeonPingPickerView({
  status,
  value,
  onChange,
  state,
  busy = false,
  onOverwrite,
  packs = null,
  packsError = null,
  open = false,
  onOpenChange,
  preview = null,
}: PeonPingPickerViewProps) {
  const gt = useGT();
  const switchId = useId();
  const packLabelId = useId();
  if (status === null || !status.available) return null;

  const selectedPack =
    value.pack === null ? null : (packs?.packs.find((pack) => pack.name === value.pack) ?? null);
  const downloading = busy && selectedPack !== null && !selectedPack.installed;

  return (
    <div className="flex flex-col gap-3" data-slot="peon-ping-picker">
      <label htmlFor={switchId} className="flex cursor-pointer items-start gap-3">
        <Switch
          id={switchId}
          checked={value.enabled}
          disabled={busy}
          onCheckedChange={(checked) => onChange(nextPeonPingDraftOnToggle(checked, value, status))}
          className="mt-0.5"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{gt`Enable peon-ping for this project`}</span>
          <span className="text-xs text-muted-foreground">{gt`Plays only in this project (Claude Code).`}</span>
          <span className="text-xs text-muted-foreground/80">
            {gt`Doesn't apply to Claude instances with their own config folder.`}
          </span>
        </span>
      </label>

      {isUnmanaged(state) ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning/8 px-3 py-2 text-xs text-warning-foreground">
          <span>{gt`This project has its own peon-ping config.`}</span>
          {onOverwrite ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={onOverwrite}>
              {gt`Overwrite`}
            </Button>
          ) : null}
        </div>
      ) : null}

      {value.enabled ? (
        <div className="flex flex-col gap-1.5">
          <span id={packLabelId} className="text-xs font-medium text-muted-foreground">
            {gt`Sound pack`}
          </span>
          <div className="flex items-center gap-1.5">
            {value.pack !== null && preview !== null ? (
              <PeonPreviewButton
                pack={selectedPack ?? assumedInstalledPack(value.pack)}
                preview={preview}
              />
            ) : null}
            <PeonPackCombobox
              labelId={packLabelId}
              status={status}
              value={value}
              onChange={onChange}
              selectedPack={selectedPack}
              disabled={busy}
              packs={packs}
              packsError={packsError}
              open={open}
              {...(onOpenChange ? { onOpenChange } : {})}
              preview={preview}
            />
          </div>
          {downloading ? (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Spinner size="xs" />
              {gt`Downloading…`}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PeonPackCombobox({
  labelId,
  status,
  value,
  onChange,
  selectedPack,
  disabled,
  packs,
  packsError,
  open,
  onOpenChange,
  preview,
}: {
  readonly labelId: string;
  readonly status: PeonPingStatus;
  readonly value: PeonPingDraft;
  readonly onChange: (draft: PeonPingDraft) => void;
  readonly selectedPack: PeonPingPack | null;
  readonly disabled: boolean;
  readonly packs: PeonPingPacksResult | null;
  readonly packsError: string | null;
  readonly open: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly preview: PeonPreview | null;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<PeonPackTab>("installed");
  // The React Compiler memoizes these on packs, tab and query, so items stay stable between renders.
  const list = buildPeonPackList({ result: packs, queryError: packsError, tab, query });
  const allNames = packs?.packs.map((pack) => pack.name) ?? [];
  const visibleNames = list.items.map((pack) => pack.name);

  return (
    <Combobox<string>
      items={allNames}
      filteredItems={visibleNames}
      autoHighlight
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange?.(next);
      }}
      value={value.pack}
      onValueChange={(next) => {
        if (typeof next !== "string") return;
        onChange({ enabled: true, pack: next });
        onOpenChange?.(false);
      }}
    >
      <ComboboxTrigger
        aria-labelledby={labelId}
        disabled={disabled}
        render={<Button variant="outline" size="sm" />}
        className="min-w-0 flex-1 justify-between"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{selectedPack?.displayName ?? value.pack ?? ""}</span>
          {value.pack !== null && value.pack === status.globalPack ? (
            <Badge variant="secondary" size="sm">
              {gt`Default`}
            </Badge>
          ) : null}
        </span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </ComboboxTrigger>
      <ComboboxPopup className="w-(--anchor-width) min-w-72">
        <ComboboxSearchInput
          placeholder={gt`Search packs…`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="px-3 pt-2">
          <ToggleGroup
            variant="segmented"
            value={[tab]}
            onValueChange={(next) => {
              const selected = next[0];
              if (selected === "installed" || selected === "all") setTab(selected);
            }}
          >
            <Toggle value="installed">{gt`Installed (${{ count: list.installedCount }})`}</Toggle>
            <Toggle value="all">{gt`All (${{ count: list.allCount }})`}</Toggle>
          </ToggleGroup>
        </div>
        <PeonPingCatalogNotice notice={list.notice} />
        {list.notice === "loading" || list.notice === "error" ? null : (
          <ComboboxEmpty>{gt`No packs match.`}</ComboboxEmpty>
        )}
        <ComboboxList className="max-h-64">
          {list.items.map((pack) => (
            <PeonPackRow
              key={pack.name}
              pack={pack}
              isDefault={pack.name === status.globalPack}
              preview={preview}
            />
          ))}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

function PeonPackRow({
  pack,
  isDefault,
  preview,
}: {
  readonly pack: PeonPingPack;
  readonly isDefault: boolean;
  readonly preview: PeonPreview | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const size = formatPeonPackSize(pack.sizeBytes, locale);
  return (
    <ComboboxItem value={pack.name}>
      {preview !== null ? <PeonPreviewButton pack={pack} preview={preview} /> : null}
      <span className="min-w-0 flex-1 truncate">{pack.displayName}</span>
      {isDefault ? (
        <Badge variant="secondary" size="sm">
          {gt`Default`}
        </Badge>
      ) : null}
      {pack.language ? (
        <Badge variant="outline" size="sm">
          {pack.language.toUpperCase()}
        </Badge>
      ) : null}
      <span
        className={
          pack.installed
            ? "shrink-0 text-xs text-success-foreground"
            : "shrink-0 text-xs text-muted-foreground"
        }
      >
        {pack.installed ? gt`Installed` : gt`Download · ${{ size: size ?? "?" }}`}
      </span>
    </ComboboxItem>
  );
}

// Inside a combobox row the button must not also select the row.
const keepFromRow = (event: MouseEvent | PointerEvent) => event.stopPropagation();

function PeonPreviewButton({
  pack,
  preview,
}: {
  readonly pack: PeonPingPack;
  readonly preview: PeonPreview;
}) {
  const gt = useGT();
  if (pack.previewUrl === null && !pack.installed) return <span className="size-7 shrink-0" />;
  const playing = preview.playing === pack.name;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="shrink-0"
      aria-label={playing ? gt`Stop preview` : gt`Play preview of ${{ name: pack.displayName }}`}
      onPointerDown={keepFromRow}
      onMouseDown={keepFromRow}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (playing) preview.stop();
        else preview.play(pack);
      }}
    >
      {playing ? <SquareIcon className="size-3" /> : <PlayIcon className="size-3.5" />}
    </Button>
  );
}

function PeonPingCatalogNotice({ notice }: { readonly notice: PeonPackListNotice }) {
  const gt = useGT();
  if (notice === null) return null;
  if (notice === "loading") {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
        <Spinner size="xs" />
        {gt`Loading packs…`}
      </div>
    );
  }
  return (
    <div role="status" className="px-3 py-2 text-xs text-warning-foreground">
      {notice === "catalogError"
        ? gt`Couldn't load the pack catalog. Installed packs are still available.`
        : gt`Couldn't load the packs.`}
    </div>
  );
}
