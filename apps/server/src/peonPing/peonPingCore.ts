import type { PeonPingPack, PeonPingProjectState } from "@t3tools/contracts";

export const PEON_PROJECT_CONFIG_REL = ".claude/hooks/peon-ping/config.json";
export const PEON_EXCLUDE_LINE = ".claude/hooks/peon-ping/";
export const PEON_CATALOG_URL = "https://peonping.github.io/registry/index.json";

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/** Project config file content (null = file missing) to UI state. */
export const parseProjectState = (raw: string | null): PeonPingProjectState => {
  if (raw === null) return { kind: "off" };
  const parsed = parseJson(raw);
  if (!isRecord(parsed)) return { kind: "unreadable" };
  if (parsed.enabled === false) {
    return parsed.t3_managed === true ? { kind: "off" } : { kind: "off", managed: false };
  }
  const pack = nonEmptyString(parsed.active_pack);
  if (pack === null) return { kind: "unreadable" };
  return { kind: "on", pack, managed: parsed.t3_managed === true };
};

/** Global config plus a fixed, T3-managed pack. Nothing else changes. */
export const buildProjectConfig = (
  globalConfig: Record<string, unknown>,
  pack: string,
): Record<string, unknown> => ({
  ...globalConfig,
  enabled: true,
  pack_rotation: [],
  pack_rotation_mode: "random",
  active_pack: pack,
  t3_managed: true,
});

/** `name` is the pack directory: peon.sh resolves `packs/<active_pack>`, not openpeon.json's name. */
export const parseInstalledPack = (name: string, openpeonJson: string): PeonPingPack | null => {
  const parsed = parseJson(openpeonJson);
  if (!isRecord(parsed)) return null;
  return {
    name,
    displayName: nonEmptyString(parsed.display_name) ?? name,
    language: nonEmptyString(parsed.language),
    tags: [],
    installed: true,
    sizeBytes: null,
    previewUrl: null,
  };
};

export const catalogPreviewUrl = (entry: JsonRecord): string | null => {
  const repo = nonEmptyString(entry.source_repo);
  const ref = nonEmptyString(entry.source_ref);
  const sounds = entry.preview_sounds;
  const first = Array.isArray(sounds) ? nonEmptyString(sounds[0]) : null;
  if (repo === null || ref === null || first === null) return null;
  const path = nonEmptyString(entry.source_path);
  const segments = [repo, ref, ...(path === null ? [] : [path]), "sounds", first];
  return `https://raw.githubusercontent.com/${segments.join("/")}`;
};

/** Registry index (`{ packs: [...] }`) to packs, all `installed: false`. */
export const parseCatalog = (json: unknown): ReadonlyArray<PeonPingPack> => {
  if (!isRecord(json) || !Array.isArray(json.packs)) return [];
  const packs: PeonPingPack[] = [];
  for (const entry of json.packs) {
    if (!isRecord(entry)) continue;
    const name = nonEmptyString(entry.name);
    if (name === null) continue;
    const tags = Array.isArray(entry.tags)
      ? entry.tags.filter((tag): tag is string => typeof tag === "string")
      : [];
    const size = entry.total_size_bytes;
    packs.push({
      name,
      displayName: nonEmptyString(entry.display_name) ?? name,
      language: nonEmptyString(entry.language),
      tags,
      installed: false,
      sizeBytes: typeof size === "number" && Number.isFinite(size) ? size : null,
      previewUrl: catalogPreviewUrl(entry),
    });
  }
  return packs;
};

/** Union by name; installed wins, catalog fills size/preview/tags. Sorted by displayName. */
export const mergePacks = (
  installed: ReadonlyArray<PeonPingPack>,
  catalog: ReadonlyArray<PeonPingPack>,
): ReadonlyArray<PeonPingPack> => {
  const byName = new Map<string, PeonPingPack>();
  for (const pack of catalog) byName.set(pack.name, pack);
  for (const pack of installed) {
    const fromCatalog = byName.get(pack.name);
    byName.set(
      pack.name,
      fromCatalog === undefined
        ? pack
        : {
            ...pack,
            language: pack.language ?? fromCatalog.language,
            tags: pack.tags.length > 0 ? pack.tags : fromCatalog.tags,
            sizeBytes: fromCatalog.sizeBytes,
            previewUrl: fromCatalog.previewUrl,
          },
    );
  }
  return [...byName.values()].toSorted((a, b) => a.displayName.localeCompare(b.displayName));
};

/** New exclude file content, or null when the line is already present. */
export const withExcludeLine = (existing: string): string | null => {
  const lines = existing.split(/\r?\n/).map((line) => line.trim());
  if (lines.includes(PEON_EXCLUDE_LINE)) return null;
  const prefix = existing.length === 0 || existing.endsWith("\n") ? existing : `${existing}\n`;
  return `${prefix}${PEON_EXCLUDE_LINE}\n`;
};
