import type { MessageKey, Translate } from "@t3tools/client-runtime/i18n";
import { currentTranslator } from "~/i18n/I18nProvider";
import type {
  GitRunStackedActionResult,
  GitStackedAction,
  ReviewDiffPreviewSource,
  VcsStatusResult,
} from "@t3tools/contracts";
import { isTemporaryWorktreeBranch } from "@t3tools/shared/git";
import type { ChangeRequestTerminology } from "@t3tools/client-runtime/source-control-clients";
import {
  changeRequestTerminologyFor,
  type DefaultBranchActionDialogCopy,
  type DefaultBranchConfirmableAction,
  type GitActionIconName,
  type GitDialogAction,
} from "@t3tools/client-runtime/state/vcs";

export {
  requiresDefaultBranchConfirmation,
  type DefaultBranchConfirmableAction,
  type GitActionIconName,
} from "@t3tools/client-runtime/state/vcs";

export interface GitActionMenuItem {
  id: "commit" | "push" | "pr";
  label: string;
  disabled: boolean;
  icon: GitActionIconName;
  kind: "open_dialog";
  dialogAction?: GitDialogAction;
}

export interface GitQuickAction {
  label: string;
  disabled: boolean;
  kind: "run_action" | "run_pull" | "open_publish" | "show_hint";
  action?: GitStackedAction;
  hint?: string;
}

export interface GitActionProgressPresentation {
  readonly status: string;
  readonly output: string | null;
  readonly startedAtMs: number | null;
}

export interface GitActionResultToastTiming {
  readonly timeout: 0;
  readonly dismissAfterVisibleMs: number | null;
}

export const GIT_ACTION_SUCCESS_VISIBLE_MS = 10_000;

export function resolveGitActionResultToastTiming(
  type: "error" | "success",
): GitActionResultToastTiming {
  return {
    timeout: 0,
    dismissAfterVisibleMs: type === "success" ? GIT_ACTION_SUCCESS_VISIBLE_MS : null,
  };
}

export function resolveGitActionProgressPresentation(input: {
  readonly isRunning: boolean;
  readonly operation: string | null;
  readonly currentLabel: string | null;
  readonly lastOutputLine: string | null;
  readonly phaseStartedAtMs: number | null;
  readonly hookStartedAtMs: number | null;
}): GitActionProgressPresentation | null {
  if (
    !input.isRunning ||
    (input.operation !== "run_change_request" && input.operation !== "pull")
  ) {
    return null;
  }

  const currentLabel = input.currentLabel?.trim();
  const output = input.lastOutputLine?.trim();
  const isPull = input.operation === "pull";
  return {
    status:
      currentLabel && currentLabel !== "Running source control action"
        ? currentLabel
        : isPull
          ? currentTranslator()("pullRequest.gitPullingLatest")
          : currentTranslator()("pullRequest.gitStarting"),
    output: !isPull && output ? output : null,
    startedAtMs: isPull
      ? input.phaseStartedAtMs
      : (input.hookStartedAtMs ?? input.phaseStartedAtMs),
  };
}

export function formatGitActionElapsed(startedAtMs: number | null, nowMs: number): string | null {
  if (startedAtMs === null) {
    return null;
  }

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1_000));
  if (elapsedSeconds < 60) {
    return currentTranslator()("shellRest.unitSeconds", { count: elapsedSeconds });
  }

  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export function buildMenuItems(
  gitStatus: VcsStatusResult | null,
  isBusy: boolean,
  hasPrimaryRemote = true,
): GitActionMenuItem[] {
  if (!gitStatus) return [];
  const terminology = changeRequestTerminologyFor(gitStatus);

  const hasBranch = gitStatus.refName !== null;
  const hasChanges = gitStatus.hasWorkingTreeChanges;
  const hasOpenPr = gitStatus.pr?.state === "open";
  const isBehind = gitStatus.behindCount > 0;
  const hasDefaultBranchDelta = (gitStatus.aheadOfDefaultCount ?? gitStatus.aheadCount) > 0;
  const canPushWithoutUpstream = hasPrimaryRemote && !gitStatus.hasUpstream;
  const canCommit = !isBusy && hasChanges;
  const canPush =
    !isBusy &&
    hasBranch &&
    !isBehind &&
    gitStatus.aheadCount > 0 &&
    (gitStatus.hasUpstream || canPushWithoutUpstream);
  const canCreatePr =
    !isBusy &&
    hasBranch &&
    !hasOpenPr &&
    hasDefaultBranchDelta &&
    !isBehind &&
    (gitStatus.hasUpstream || canPushWithoutUpstream);

  const commitItem: GitActionMenuItem = {
    id: "commit",
    // i18n-ignore: English label identifier, shown through gitActionLabelText
    label: "Commit",
    disabled: !canCommit,
    icon: "commit",
    kind: "open_dialog",
    dialogAction: "commit",
  };

  if (!hasPrimaryRemote) {
    return [commitItem];
  }

  const pushItem: GitActionMenuItem = {
    id: "push",
    // i18n-ignore: English label identifier, shown through gitActionLabelText
    label: "Push",
    disabled: !canPush,
    icon: "push",
    kind: "open_dialog",
    dialogAction: "push",
  };

  if (hasOpenPr) {
    return [commitItem, pushItem];
  }

  return [
    commitItem,
    pushItem,
    {
      id: "pr",
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: `Create ${terminology.shortLabel}`,
      disabled: !canCreatePr,
      icon: "pr",
      kind: "open_dialog",
      dialogAction: "create_pr",
    },
  ];
}

export function getMenuActionDisabledReason({
  item,
  gitStatus,
  isBusy,
  hasPrimaryRemote,
}: {
  item: GitActionMenuItem;
  gitStatus: VcsStatusResult | null;
  isBusy: boolean;
  hasPrimaryRemote: boolean;
}): string | null {
  const t = currentTranslator();
  if (!item.disabled) return null;
  if (isBusy) return t("pullRequest.gitActionInProgress");
  if (!gitStatus) return t("pullRequest.gitStatusUnavailable");

  const hasBranch = gitStatus.refName !== null;
  const hasChanges = gitStatus.hasWorkingTreeChanges;
  const isAhead = gitStatus.aheadCount > 0;
  const isBehind = gitStatus.behindCount > 0;
  const terminology = changeRequestTerminologyFor(gitStatus);

  if (item.id === "commit") {
    if (!hasChanges) {
      return t("pullRequest.gitWorktreeClean");
    }
    return t("pullRequest.gitCommitUnavailable");
  }

  if (item.id === "push") {
    if (!hasBranch) {
      return t("pullRequest.gitDetachedHeadPush");
    }
    if (isBehind) {
      return t("pullRequest.gitBehindBeforePush");
    }
    if (!gitStatus.hasUpstream && !hasPrimaryRemote) {
      return t("pullRequest.gitAddOriginBeforePush");
    }
    if (!isAhead) {
      return t("pullRequest.gitNoLocalCommits");
    }
    return t("pullRequest.gitPushUnavailable");
  }

  if (!hasBranch) {
    return t("shellNav.gitDetachedHeadCreate", { singular: terminology.singular });
  }
  if (!gitStatus.hasUpstream && !hasPrimaryRemote) {
    return t("pullRequest.gitAddOriginBeforeCreate", { singular: terminology.singular });
  }
  if ((gitStatus.aheadOfDefaultCount ?? gitStatus.aheadCount) <= 0) {
    return t("shellNav.gitNoLocalCommitsToInclude", { singular: terminology.singular });
  }
  if (isBehind) {
    return t("shellNav.gitBehindBeforeCreate", { singular: terminology.singular });
  }
  return t("shellNav.gitCreateUnavailable", { singular: terminology.singular });
}

export function hasUsableGitMenuContent(input: {
  readonly menuItems: readonly GitActionMenuItem[];
  readonly canWriteSourceControl: boolean;
  readonly canPublishRepository: boolean;
  readonly hasNotice: boolean;
}): boolean {
  return (
    input.canPublishRepository ||
    input.hasNotice ||
    (input.canWriteSourceControl && input.menuItems.some((item) => !item.disabled))
  );
}

export function resolveQuickAction(
  gitStatus: VcsStatusResult | null,
  isBusy: boolean,
  isDefaultRef = false,
  hasPrimaryRemote = true,
): GitQuickAction {
  if (isBusy) {
    // i18n-ignore: English label identifier, shown through gitActionLabelText
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Commit",
      disabled: true,
      kind: "show_hint",
      hint: currentTranslator()("pullRequest.gitActionInProgress"),
    };
  }

  if (!gitStatus) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Commit",
      disabled: true,
      kind: "show_hint",
      hint: currentTranslator()("pullRequest.gitStatusUnavailable"),
    };
  }

  const hasBranch = gitStatus.refName !== null;
  const hasChanges = gitStatus.hasWorkingTreeChanges;
  const hasOpenPr = gitStatus.pr?.state === "open";
  const isAhead = gitStatus.aheadCount > 0;
  const hasDefaultBranchDelta = (gitStatus.aheadOfDefaultCount ?? gitStatus.aheadCount) > 0;
  const isBehind = gitStatus.behindCount > 0;
  const isDiverged = isAhead && isBehind;
  const terminology = changeRequestTerminologyFor(gitStatus);

  if (!hasBranch) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Commit",
      disabled: true,
      kind: "show_hint",
      hint: currentTranslator()("pullRequest.gitCreateRefBeforePush", {
        singular: terminology.singular,
      }),
    };
  }

  if (hasChanges) {
    if (isBehind || (!gitStatus.hasUpstream && !hasPrimaryRemote)) {
      return { label: "Commit", disabled: false, kind: "run_action", action: "commit" };
    }
    if (hasOpenPr || isDefaultRef) {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      return { label: "Commit & push", disabled: false, kind: "run_action", action: "commit_push" };
    }
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: `Commit, push & ${terminology.shortLabel}`,
      disabled: false,
      kind: "run_action",
      action: "commit_push_pr",
    };
  }

  if (!gitStatus.hasUpstream) {
    if (!hasPrimaryRemote) {
      return {
        // i18n-ignore: English label identifier, shown through gitActionLabelText
        label: "Publish repository",
        disabled: false,
        kind: "open_publish",
      };
    }
    if (!isAhead) {
      if (hasOpenPr) {
        return {
          // i18n-ignore: English label identifier, shown through gitActionLabelText
          label: "Commit",
          disabled: true,
          kind: "show_hint",
          hint: currentTranslator()("pullRequest.gitBranchUpToDate"),
        };
      }
      return {
        // i18n-ignore: English label identifier, shown through gitActionLabelText
        label: "Push",
        disabled: true,
        kind: "show_hint",
        hint: currentTranslator()("pullRequest.gitNoLocalCommits"),
      };
    }
    if (hasOpenPr || isDefaultRef) {
      return {
        // i18n-ignore: English label identifier, shown through gitActionLabelText
        label: "Push",
        disabled: false,
        kind: "run_action",
        action: isDefaultRef ? "commit_push" : "push",
      };
    }
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: currentTranslator()("pullRequest.gitPushCreateTerm", { term: terminology.shortLabel }),
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    };
  }

  if (isDiverged) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Sync ref",
      disabled: true,
      kind: "show_hint",
      hint: currentTranslator()("pullRequest.gitBranchDiverged"),
    };
  }

  if (isBehind) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Pull",
      disabled: false,
      kind: "run_pull",
    };
  }

  if (isAhead) {
    if (hasOpenPr || isDefaultRef) {
      return {
        // i18n-ignore: English label identifier, shown through gitActionLabelText
        label: "Push",
        disabled: false,
        kind: "run_action",
        action: isDefaultRef ? "commit_push" : "push",
      };
    }
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: currentTranslator()("pullRequest.gitPushCreateTerm", { term: terminology.shortLabel }),
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    };
  }

  if (hasOpenPr && gitStatus.hasUpstream) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: "Commit",
      disabled: true,
      kind: "show_hint",
      hint: currentTranslator()("pullRequest.gitBranchUpToDate"),
    };
  }

  if (hasDefaultBranchDelta && !isDefaultRef) {
    return {
      // i18n-ignore: English label identifier, shown through gitActionLabelText
      label: `Create ${terminology.shortLabel}`,
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    };
  }

  return {
    // i18n-ignore: English label identifier, shown through gitActionLabelText
    label: "Commit",
    disabled: true,
    kind: "show_hint",
    hint: currentTranslator()("pullRequest.gitBranchUpToDate"),
  };
}

export function resolveDefaultBranchActionDialogCopy(input: {
  action: DefaultBranchConfirmableAction;
  branchName: string;
  includesCommit: boolean;
  terminology: ChangeRequestTerminology;
}): DefaultBranchActionDialogCopy {
  const t = currentTranslator();
  const branchLabel = input.branchName;
  const suffix = currentTranslator()("pullRequest.gitDefaultRefSuffix", { branch: branchLabel });
  const { terminology } = input;

  if (input.action === "push" || input.action === "commit_push") {
    if (input.includesCommit) {
      return {
        title: t("pullRequest.gitConfirmCommitPushTitle"),
        description: t("pullRequest.gitCommitPushDescription", { suffix }),
        continueLabel: t("pullRequest.gitCommitPushTo", { branch: branchLabel }),
      };
    }
    return {
      title: t("pullRequest.gitConfirmPushTitle"),
      description: t("pullRequest.gitPushDescription", { suffix }),
      continueLabel: t("pullRequest.gitPushTo", { branch: branchLabel }),
    };
  }
  if (input.includesCommit) {
    return {
      title: t("pullRequest.gitCommitPushCreateTitle", { term: terminology.shortLabel }),
      description: t("pullRequest.gitCommitPushCreateDescription", {
        singular: terminology.singular,
        suffix,
      }),
      continueLabel: t("pullRequest.gitCommitPushCreateTerm", { term: terminology.shortLabel }),
    };
  }
  return {
    title: t("pullRequest.gitPushCreateTitle", { term: terminology.shortLabel }),
    description: t("pullRequest.gitPushCreateDescription", {
      singular: terminology.singular,
      suffix,
    }),
    continueLabel: t("pullRequest.gitPushCreateTerm", { term: terminology.shortLabel }),
  };
}

/** The server names a feature branch from the commit it makes, so the action must commit changes. */
export function resolveFeatureBranchUnavailableReason(input: {
  action: DefaultBranchConfirmableAction;
  branchName: string;
  hasWorkingTreeChanges: boolean;
}): string | null {
  if (!input.hasWorkingTreeChanges) {
    return `There are no changes to commit, so a feature branch can't be named. Create a branch yourself or continue on ${input.branchName}.`;
  }
  if (input.action === "push" || input.action === "create_pr") {
    return `This action doesn't commit your changes, so a feature branch can't be named. Create a branch yourself or continue on ${input.branchName}.`;
  }
  return null;
}

export function resolveThreadBranchUpdate(
  result: GitRunStackedActionResult,
): { branch: string } | null {
  if (result.branch.status !== "created" || !result.branch.name) {
    return null;
  }

  return {
    branch: result.branch.name,
  };
}

export function resolveThreadBranchMetadataPatch(
  branch: string | null,
  expectedBranch: string | null,
): {
  branch: string | null;
  expectedBranch: string | null;
} {
  return { branch, expectedBranch };
}

export function resolveLiveThreadBranchUpdate(input: {
  threadBranch: string | null;
  gitStatus: VcsStatusResult | null;
}): { branch: string | null } | null {
  if (!input.gitStatus) {
    return null;
  }

  if (input.gitStatus.refName === null && input.threadBranch !== null) {
    return null;
  }

  if (input.threadBranch === input.gitStatus.refName) {
    return null;
  }

  if (
    input.threadBranch !== null &&
    input.gitStatus.refName !== null &&
    !isTemporaryWorktreeBranch(input.threadBranch) &&
    isTemporaryWorktreeBranch(input.gitStatus.refName)
  ) {
    return null;
  }

  return {
    branch: input.gitStatus.refName,
  };
}

export type ChangesLineTotals = {
  readonly insertions: number;
  readonly deletions: number;
  /** Ref the counts compare against; `null` means they are uncommitted changes against HEAD. */
  readonly baseRef: string | null;
};

// `branchChanges ?? workingTree` treats `{0,0}` as present, so a zero branch total hid a dirty
// working tree and the Changes row read +0 while Diff still showed the work.
// The Diff panel's branch comparison wins when it has file stats, so a remembered base or
// hidden whitespace reads the same in the row as in the panel.
export function resolveChangesTotals(
  status: VcsStatusResult | null | undefined,
  branchPreview?: ReviewDiffPreviewSource | null,
): ChangesLineTotals | null {
  if (branchPreview?.files) {
    let insertions = 0;
    let deletions = 0;
    for (const file of branchPreview.files) {
      insertions += file.additions;
      deletions += file.deletions;
    }
    return { insertions, deletions, baseRef: branchPreview.baseRef };
  }
  if (!status) return null;
  const branch = status.branchChanges;
  const tree = { ...status.workingTree, baseRef: null };
  const selected =
    branch && (branch.insertions > 0 || branch.deletions > 0)
      ? branch
      : tree.insertions > 0 || tree.deletions > 0
        ? tree
        : (branch ?? tree);
  return {
    insertions: selected.insertions,
    deletions: selected.deletions,
    baseRef: selected.baseRef,
  };
}

const GIT_ACTION_LABEL_KEYS: Readonly<Record<string, MessageKey>> = {
  Commit: "pullRequest.gitCommit",
  Push: "pullRequest.gitPush",
  Pull: "pullRequest.gitPull",
  "Commit & push": "pullRequest.gitCommitPush",
  "Publish repository": "pullRequest.gitPublishRepository",
  "Sync ref": "pullRequest.gitSyncRef",
};

/** Patterns for the labels the change-request terminology is spliced into. */
const GIT_ACTION_LABEL_TEMPLATES: ReadonlyArray<readonly [RegExp, MessageKey]> = [
  [/^Create (.+)$/u, "pullRequest.gitCreateTerm"],
  [/^Commit, push & (.+)$/u, "pullRequest.gitCommitPushTerm"],
  [/^Push & create (.+)$/u, "pullRequest.gitPushCreateTerm"],
];

/**
 * The text shown for a menu item or quick action. The English `label` stays the identifier the
 * logic and its callers compare against, so it is translated only here, at render.
 */
export function gitActionLabelText(t: Translate, label: string): string {
  const key = GIT_ACTION_LABEL_KEYS[label];
  if (key) return t(key);
  for (const [pattern, templateKey] of GIT_ACTION_LABEL_TEMPLATES) {
    const match = pattern.exec(label);
    if (match?.[1]) return t(templateKey, { term: match[1] });
  }
  return label;
}
