import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { reportPeonPingFailure } from "../../lib/peonPingProject";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  hasDesktopNotifications,
  hasNotificationSound,
  NOTIFICATION_MODE_LABELS,
  unlockNotificationAudio,
} from "../../threadNotifications";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./settingsLayout";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function NotificationSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  const updateSettings = useUpdateScopedSettings();
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  return (
    <SettingsRow
      {...searchableSetting("thread-notifications")}
      description={
        permissionMessage ??
        gt`System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while T3 Code is open.`
      }
      control={
        <Select
          value={mode}
          disabled={requesting}
          onValueChange={async (value) => {
            if (
              value !== "off" &&
              value !== "notifications" &&
              value !== "sound" &&
              value !== "notifications-and-sound"
            )
              return;
            setPermissionMessage(null);
            if (hasNotificationSound(value)) unlockNotificationAudio();
            if (hasDesktopNotifications(value)) {
              if (typeof Notification === "undefined" || !window.isSecureContext) {
                setPermissionMessage(
                  gt`Notifications need a supported browser over HTTPS, or the desktop app. Sound only is still available.`,
                );
                return;
              }
              setRequesting(true);
              const permission = await settlePromise(() => Notification.requestPermission());
              setRequesting(false);
              if (permission._tag === "Failure") {
                setPermissionMessage(
                  gt`Notifications are unavailable in this browser. Sound only is still available.`,
                );
                return;
              }
              if (permission.value !== "granted") {
                setPermissionMessage(
                  gt`Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.`,
                );
                return;
              }
            }
            updateSettings({ notificationMode: value });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Thread notifications`}>
            <SelectValue>{m(NOTIFICATION_MODE_LABELS[mode])}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {Object.entries(NOTIFICATION_MODE_LABELS).map(([value, label]) => (
              <SelectItem key={value} hideIndicator value={value}>
                {m(label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}

/** Spec §4.3: the way back from muting peon-ping outside chosen projects. */
export function PeonPingGlobalSetting() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const scopedEnvironmentId = useOptionalSettingsScope()?.environment?.environmentId ?? null;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId = scopedEnvironmentId ?? primaryEnvironmentId;
  const status = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.peonPingStatus({ environmentId, input: {} }),
  );
  const setGlobal = useAtomCommand(serverEnvironment.peonPingSetGlobal, { reportFailure: false });
  // The set answers with the new value; it stands in until the refreshed status catches up.
  const [override, setOverride] = useState<{
    readonly enabled: boolean;
    readonly after: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  if (environmentId === null || status.data?.available !== true) return null;
  const checked =
    override !== null && override.after >= status.dataUpdatedAt
      ? override.enabled
      : status.data.globalEnabled;
  return (
    <SettingsRow
      {...searchableSetting("peon-ping-global")}
      title={gt`Peon-ping outside chosen projects`}
      description={gt`When off, peon-ping plays only in projects where you turned it on.`}
      control={
        <Switch
          aria-label={gt`Peon-ping outside chosen projects`}
          checked={checked}
          disabled={saving}
          onCheckedChange={async (enabled) => {
            const after = status.dataUpdatedAt;
            setOverride({ enabled, after });
            setSaving(true);
            const result = await setGlobal({ environmentId, input: { enabled } });
            setSaving(false);
            if (reportPeonPingFailure(result)) setOverride(null);
            else if (result._tag === "Success") {
              setOverride({ enabled: result.value.globalEnabled, after });
            }
            status.refresh();
          }}
        />
      }
    />
  );
}
