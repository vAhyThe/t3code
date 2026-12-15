import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const PEON_PING_PATH_MAX_LENGTH = 512;

export const PeonPingPack = Schema.Struct({
  name: Schema.String,
  displayName: Schema.String,
  language: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
  installed: Schema.Boolean,
  sizeBytes: Schema.NullOr(Schema.Number),
  previewUrl: Schema.NullOr(Schema.String),
});
export type PeonPingPack = typeof PeonPingPack.Type;

export const PeonPingStatus = Schema.Struct({
  available: Schema.Boolean,
  globalPack: Schema.NullOr(Schema.String),
  globalEnabled: Schema.Boolean,
});
export type PeonPingStatus = typeof PeonPingStatus.Type;

export const PeonPingProjectState = Schema.Union([
  // `managed: false` is a hand-written config with `enabled: false`; plain off is no file.
  Schema.Struct({
    kind: Schema.Literal("off"),
    managed: Schema.optionalKey(Schema.Literal(false)),
  }),
  Schema.Struct({ kind: Schema.Literal("on"), pack: Schema.String, managed: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal("unreadable") }),
]);
export type PeonPingProjectState = typeof PeonPingProjectState.Type;

export const PeonPingPacksResult = Schema.Struct({
  packs: Schema.Array(PeonPingPack),
  catalogError: Schema.NullOr(Schema.String),
});
export type PeonPingPacksResult = typeof PeonPingPacksResult.Type;

export const PeonPingSetProjectInput = Schema.Struct({
  projectId: ProjectId,
  enabled: Schema.Boolean,
  pack: Schema.optional(Schema.String),
  overwriteUnmanaged: Schema.optional(Schema.Boolean),
});
export type PeonPingSetProjectInput = typeof PeonPingSetProjectInput.Type;

export const PeonPingErrorCode = Schema.Literals([
  "not_available",
  "install_failed",
  "unmanaged_config",
  "project_not_found",
  "io",
]);
export type PeonPingErrorCode = typeof PeonPingErrorCode.Type;

export class PeonPingError extends Schema.TaggedError<PeonPingError>()("PeonPingError", {
  code: PeonPingErrorCode,
  message: Schema.String,
}) {}

/** `workspaceRoot` serves the add-project dialog, before the project exists. */
export const PeonPingProjectStateInput = Schema.Union([
  Schema.Struct({ projectId: ProjectId }),
  // Absolute host path; the server rejects relative ones.
  Schema.Struct({
    workspaceRoot: TrimmedNonEmptyString.check(Schema.isMaxLength(PEON_PING_PATH_MAX_LENGTH)),
  }),
]);
export type PeonPingProjectStateInput = typeof PeonPingProjectStateInput.Type;

export const PeonPingSetGlobalEnabledInput = Schema.Struct({
  enabled: Schema.Boolean,
});
export type PeonPingSetGlobalEnabledInput = typeof PeonPingSetGlobalEnabledInput.Type;

export const PeonPingPreviewInput = Schema.Struct({
  pack: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type PeonPingPreviewInput = typeof PeonPingPreviewInput.Type;

/** A pack's preview sound; null when the pack is not installed or has no playable sound. */
export const PeonPingPreview = Schema.Struct({
  contentType: Schema.String,
  base64: Schema.String,
});
export type PeonPingPreview = typeof PeonPingPreview.Type;

export const PeonPingSoundEvent = Schema.Literals([
  "task.complete",
  "input.required",
  "task.error",
  "resource.limit",
]);
export type PeonPingSoundEvent = typeof PeonPingSoundEvent.Type;
export const PeonPingNotificationSoundInput = Schema.Struct({
  projectId: ProjectId,
  event: PeonPingSoundEvent,
});
export type PeonPingNotificationSoundInput = typeof PeonPingNotificationSoundInput.Type;
