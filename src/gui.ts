import type { IGuiMenuItem, IPicGo } from "picgo";
import {
  fetchClientSettings,
  fetchUploadDefaults,
  fetchUploadProfiles,
  toPicloomApiError,
} from "./client";
import {
  listUploaderConfigs,
  normalizeServerUrl,
  normalizeToken,
  resolvePicloomConfig,
  saveUploaderConfigPatch,
  type UploaderConfigEntry,
} from "./config";
import { t } from "./i18n";
import type { PicGoGuiApi, UploadProfileItem } from "./types";

const KIB = 1024;
const MIB = 1024 * 1024;
const GIB = 1024 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return `${bytes} B`;
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(bytes % GIB === 0 ? 0 : 1)} GiB`;
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(bytes % MIB === 0 ? 0 : 1)} MiB`;
  if (bytes >= KIB) return `${(bytes / KIB).toFixed(bytes % KIB === 0 ? 0 : 1)} KiB`;
  return `${bytes} B`;
}

function showToast(ctx: IPicGo, guiApi: PicGoGuiApi | undefined, title: string, body: string): void {
  if (guiApi?.showNotification) {
    guiApi.showNotification({ title, body });
    return;
  }
  ctx.emit("notification", { title, body });
}

async function showAlert(
  ctx: IPicGo,
  guiApi: PicGoGuiApi | undefined,
  options: {
    title: string;
    message: string;
    detail?: string;
    type?: "info" | "warning" | "error";
  },
): Promise<void> {
  if (guiApi?.showMessageBox) {
    await guiApi.showMessageBox({
      title: options.title,
      message: options.message,
      ...(options.detail ? { detail: options.detail } : {}),
      type: options.type ?? "info",
      buttons: [t(ctx, "PICLOOM_BTN_OK")],
    });
    return;
  }
  const fullMessage = options.detail
    ? `${options.message}\n${options.detail}`
    : options.message;
  showToast(ctx, guiApi, options.title, fullMessage);
}

function formatServerSummary(ctx: IPicGo, rawUrl: unknown): string {
  const text = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!text) return t(ctx, "PICLOOM_CONFIG_UNCONFIGURED");
  try {
    const parsed = new URL(text);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.host}${cleanPath}`;
  } catch {
    return text;
  }
}

async function selectTargetUploaderConfig(
  ctx: IPicGo,
  guiApi: PicGoGuiApi | undefined,
  fallbackAlertTitle: string,
): Promise<UploaderConfigEntry | null> {
  const entries = listUploaderConfigs(ctx);
  if (entries.length === 0) {
    await showAlert(ctx, guiApi, {
      title: fallbackAlertTitle,
      message: t(ctx, "PICLOOM_NEED_SERVER_URL"),
      type: "warning",
    });
    return null;
  }

  if (entries.length === 1) {
    return entries[0]!;
  }

  const activeIndex = Math.max(
    0,
    entries.findIndex((item) => item.isActive),
  );
  const defaultBadge = t(ctx, "PICLOOM_CONFIG_BADGE_DEFAULT");

  if (guiApi?.showMessageBox) {
    const cancelLabel = t(ctx, "PICLOOM_BTN_CANCEL");
    const buttons = entries.map((entry, idx) => {
      const displayName = entry.name || `#${idx + 1}`;
      const serverText = formatServerSummary(ctx, entry.config.serverUrl);
      const badge = entry.isActive ? `★ ${displayName} (${defaultBadge} · ${serverText})` : `${displayName} (${serverText})`;
      return badge;
    });

    const detailLines = entries.map((entry, idx) => {
      const displayName = entry.name || `#${idx + 1}`;
      const rawUrl =
        typeof entry.config.serverUrl === "string" && entry.config.serverUrl.trim()
          ? entry.config.serverUrl.trim()
          : t(ctx, "PICLOOM_CONFIG_UNCONFIGURED");
      const profileHint =
        typeof entry.config.profileId === "string" && entry.config.profileId.trim()
          ? `profileId: ${entry.config.profileId.trim()}`
          : "profileId: <default>";
      const activeTag = entry.isActive ? ` [${defaultBadge}]` : "";
      return `• ${displayName}${activeTag} — ${rawUrl} (${profileHint})`;
    });

    const res = await guiApi.showMessageBox({
      title: t(ctx, "PICLOOM_SELECT_CONFIG_TITLE"),
      message: t(ctx, "PICLOOM_SELECT_CONFIG_MSG", { count: String(entries.length) }),
      detail: detailLines.join("\n"),
      type: "question",
      buttons: [...buttons, cancelLabel],
      defaultId: activeIndex,
      cancelId: entries.length,
      noLink: false,
    });
    if (typeof res?.result !== "number" || res.result < 0 || res.result >= entries.length) {
      return null;
    }
    return entries[res.result] ?? null;
  }

  if (guiApi?.showConfigDialog) {
    const defaultId = entries[activeIndex]?.id ?? "";
    const result = await guiApi.showConfigDialog<{ targetConfigId?: unknown }>({
      title: t(ctx, "PICLOOM_SELECT_CONFIG_TITLE"),
      tips: t(ctx, "PICLOOM_SELECT_CONFIG_MSG", { count: String(entries.length) }),
      confirmText: t(ctx, "PICLOOM_BTN_OK"),
      cancelText: t(ctx, "PICLOOM_BTN_CANCEL"),
      width: 520,
      config: [
        {
          name: "targetConfigId",
          type: "list",
          required: true,
          default: defaultId,
          choices: entries.map((entry, idx) => {
            const displayName = entry.name || `#${idx + 1}`;
            const serverText = formatServerSummary(ctx, entry.config.serverUrl);
            return {
              name: entry.isActive
                ? `${displayName} (${defaultBadge} · ${serverText})`
                : `${displayName} (${serverText})`,
              value: entry.id ?? String(idx),
            };
          }),
        },
      ],
    });
    if (result === false || !result) return null;
    const chosenKey = typeof result.targetConfigId === "string" ? result.targetConfigId : "";
    return (
      entries.find((entry, idx) => (entry.id ?? String(idx)) === chosenKey) ??
      entries[activeIndex] ??
      null
    );
  }

  return entries[activeIndex] ?? entries[0] ?? null;
}

function formatProfileButtonLabel(profile: UploadProfileItem, active: boolean): string {
  const prefix = active ? "✓ " : "";
  return `${prefix}${profile.name} (${profile.publicPrefix} · <= ${formatBytes(profile.maxUploadBytes)})`;
}

function formatProfileDetailLine(profile: UploadProfileItem): string {
  return `• ${profile.name}  [${profile.publicPrefix}]  <= ${formatBytes(profile.maxUploadBytes)}  (ID: ${profile.id})`;
}

function notifyElectronConfigUpdated(): void {
  try {
    // PicGo 3.x caches appConfig in its React renderer until APP_CONFIG_UPDATED is broadcast.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require("electron") as {
      BrowserWindow?: {
        getAllWindows?: () => Array<{
          isDestroyed?: () => boolean;
          webContents?: { send?: (channel: string) => void };
        }>;
      };
    };
    const windows = electron?.BrowserWindow?.getAllWindows?.() ?? [];
    for (const win of windows) {
      if (!win.isDestroyed?.()) {
        win.webContents?.send?.("APP_CONFIG_UPDATED");
      }
    }
  } catch {
    // Running outside Electron main process (CLI or unit tests).
  }
}

export async function handleSwitchProfileMenu(
  ctx: IPicGo,
  guiApi?: PicGoGuiApi,
): Promise<void> {
  const target = await selectTargetUploaderConfig(
    ctx,
    guiApi,
    t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
  );
  if (!target) return;

  const raw = target.config;
  const configHeaderLine = target.name
    ? t(ctx, "PICLOOM_TARGET_CONFIG_LINE", { configName: target.name })
    : null;

  if (!raw.serverUrl || !String(raw.serverUrl).trim()) {
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
      message: t(ctx, "PICLOOM_NEED_SERVER_URL"),
      ...(configHeaderLine ? { detail: configHeaderLine } : {}),
      type: "warning",
    });
    return;
  }

  try {
    const serverUrl = normalizeServerUrl(raw.serverUrl);
    const token = normalizeToken(raw.token);
    const [profiles, defaults] = await Promise.all([
      fetchUploadProfiles(ctx, serverUrl, token),
      fetchUploadDefaults(ctx, serverUrl, token),
    ]);

    const available = profiles.filter((p) => p.available);
    const defaultProfile = defaults.defaultProfileId
      ? available.find((p) => p.id === defaults.defaultProfileId)
      : undefined;

    if (available.length === 0) {
      await showAlert(ctx, guiApi, {
        title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
        message: t(ctx, "PICLOOM_NO_AVAILABLE_PROFILES"),
        ...(configHeaderLine ? { detail: configHeaderLine } : {}),
        type: "warning",
      });
      return;
    }

    const currentProfileId = typeof raw.profileId === "string" ? raw.profileId.trim() : "";
    const currentIsAvailable =
      !currentProfileId || available.some((p) => p.id === currentProfileId);
    const activeValue = currentIsAvailable ? currentProfileId : "";

    const defaultBaseLabel = defaultProfile
      ? t(ctx, "PICLOOM_FOLLOW_DEFAULT_WITH_NAME", {
          name: `${defaultProfile.name} ${defaultProfile.publicPrefix}`,
        })
      : t(ctx, "PICLOOM_FOLLOW_DEFAULT_UNSET");

    const choices: Array<{ name: string; buttonLabel: string; value: string }> = [
      {
        name: defaultBaseLabel,
        buttonLabel: `${currentProfileId === "" ? "✓ " : ""}${defaultBaseLabel}`,
        value: "",
      },
      ...available.map((p) => ({
        name: `${p.name} (${p.publicPrefix} · <= ${formatBytes(p.maxUploadBytes)}) [${p.id}]`,
        buttonLabel: formatProfileButtonLabel(p, currentProfileId === p.id),
        value: p.id,
      })),
    ];

    const activeIndex = Math.max(
      0,
      choices.findIndex((c) => c.value === activeValue),
    );

    const summaryLine = t(ctx, "PICLOOM_SWITCH_TIPS_SUMMARY", {
      available: String(available.length),
      total: String(profiles.length),
    });
    const messageHeading = configHeaderLine
      ? `${configHeaderLine}\n${summaryLine}`
      : summaryLine;
    const warningLine = !currentIsAvailable
      ? t(ctx, "PICLOOM_SWITCH_TIPS_CURRENT_INVALID", {
          profileId: currentProfileId,
        })
      : null;

    let chosenId: string | null = null;

    // Prefer native Electron showMessageBox: PicGo 3.x's React rewrite does not listen
    // to OPEN_CONFIG_DIALOG, causing guiApi.showConfigDialog to hang indefinitely.
    if (guiApi?.showMessageBox) {
      const cancelLabel = t(ctx, "PICLOOM_BTN_CANCEL");
      const cancelIndex = choices.length;
      const detailLines = [
        ...(warningLine ? [warningLine, ""] : []),
        ...available.map((p) => formatProfileDetailLine(p)),
      ];
      const res = await guiApi.showMessageBox({
        title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
        message: messageHeading,
        detail: detailLines.join("\n"),
        type: "question",
        buttons: [...choices.map((c) => c.buttonLabel), cancelLabel],
        defaultId: activeIndex,
        cancelId: cancelIndex,
        noLink: false,
      });
      if (typeof res?.result !== "number" || res.result < 0 || res.result >= choices.length) {
        return;
      }
      chosenId = choices[res.result]?.value ?? null;
    } else if (guiApi?.showConfigDialog) {
      const tipsLines = warningLine
        ? [messageHeading, warningLine]
        : [messageHeading];
      const result = await guiApi.showConfigDialog<{ profileId?: unknown }>({
        title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
        tips: tipsLines.join("\n\n"),
        confirmText: t(ctx, "PICLOOM_BTN_OK"),
        cancelText: t(ctx, "PICLOOM_BTN_CANCEL"),
        width: 560,
        config: [
          {
            name: "profileId",
            type: "list",
            required: false,
            alias: t(ctx, "PICLOOM_SWITCH_FIELD_ALIAS"),
            default: activeValue,
            choices: choices.map((c) => ({ name: c.name, value: c.value })),
          },
        ],
      });
      if (result === false || !result) return;
      chosenId = typeof result.profileId === "string" ? result.profileId.trim() : "";
    }

    if (chosenId === null) return;

    saveUploaderConfigPatch(ctx, { profileId: chosenId }, target.id);
    notifyElectronConfigUpdated();
    const selectedProfile = chosenId ? available.find((p) => p.id === chosenId) : undefined;
    const savedMessage = selectedProfile
      ? target.name
        ? t(ctx, "PICLOOM_SWITCH_SAVED_PROFILE_FOR", {
            configName: target.name,
            name: selectedProfile.name,
            id: selectedProfile.id,
          })
        : t(ctx, "PICLOOM_SWITCH_SAVED_PROFILE", {
            name: selectedProfile.name,
            id: selectedProfile.id,
          })
      : target.name
        ? t(ctx, "PICLOOM_SWITCH_SAVED_DEFAULT_FOR", {
            configName: target.name,
          })
        : t(ctx, "PICLOOM_SWITCH_SAVED_DEFAULT");

    showToast(ctx, guiApi, t(ctx, "PICLOOM_SWITCH_SAVED_TITLE"), savedMessage);
  } catch (err) {
    const apiErr = toPicloomApiError(err, "Failed to query Picloom profiles");
    ctx.log.error(apiErr);
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
      message: apiErr.message,
      ...(configHeaderLine ? { detail: configHeaderLine } : {}),
      type: "error",
    });
  }
}

export async function handleTestConnectionMenu(
  ctx: IPicGo,
  guiApi?: PicGoGuiApi,
): Promise<void> {
  const target = await selectTargetUploaderConfig(
    ctx,
    guiApi,
    t(ctx, "PICLOOM_TEST_TITLE"),
  );
  if (!target) return;

  const raw = target.config;
  const configHeaderLine = target.name
    ? t(ctx, "PICLOOM_TARGET_CONFIG_LINE", { configName: target.name })
    : null;

  if (!raw.serverUrl || !String(raw.serverUrl).trim()) {
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_TEST_TITLE"),
      message: t(ctx, "PICLOOM_NEED_SERVER_URL"),
      ...(configHeaderLine ? { detail: configHeaderLine } : {}),
      type: "warning",
    });
    return;
  }

  try {
    const resolved = resolvePicloomConfig(raw);
    const [settings, profiles, defaults] = await Promise.all([
      fetchClientSettings(ctx, resolved.serverUrl),
      fetchUploadProfiles(ctx, resolved.serverUrl, resolved.token),
      fetchUploadDefaults(ctx, resolved.serverUrl, resolved.token),
    ]);

    const available = profiles.filter((p) => p.available);
    let headline = t(ctx, "PICLOOM_TEST_OK");
    let dialogType: "info" | "warning" = "info";
    let activeProfile: UploadProfileItem | undefined;

    if (resolved.profileId) {
      const matched = profiles.find((p) => p.id === resolved.profileId);
      if (matched?.available) {
        activeProfile = matched;
      } else {
        dialogType = "warning";
        headline = t(ctx, "PICLOOM_TEST_WARN_PROFILE_UNAVAILABLE", {
          profileId: resolved.profileId,
          reason: matched?.reason || "Not found or unauthorized",
        });
      }
    } else if (defaults.defaultProfileId) {
      activeProfile = available.find((p) => p.id === defaults.defaultProfileId);
      if (!activeProfile) {
        dialogType = "warning";
        headline = t(ctx, "PICLOOM_TEST_WARN_NO_DEFAULT");
      }
    } else {
      dialogType = "warning";
      headline = t(ctx, "PICLOOM_TEST_WARN_NO_DEFAULT");
    }

    const effectiveThreshold =
      resolved.chunkThresholdBytes ?? settings.chunkedUpload.thresholdBytes;
    const lines: string[] = [
      headline,
      "",
      ...(configHeaderLine ? [configHeaderLine] : []),
      resolved.token
        ? t(ctx, "PICLOOM_TEST_DETAIL_AUTH_TOKEN")
        : t(ctx, "PICLOOM_TEST_DETAIL_AUTH_GUEST"),
      t(ctx, "PICLOOM_TEST_DETAIL_PROFILES", {
        available: String(available.length),
        total: String(profiles.length),
      }),
    ];

    if (activeProfile) {
      lines.push(
        t(ctx, "PICLOOM_TEST_DETAIL_ACTIVE_PROFILE", {
          name: activeProfile.name,
          id: activeProfile.id,
          maxSize: formatBytes(activeProfile.maxUploadBytes),
        }),
      );
    }

    lines.push(
      t(ctx, "PICLOOM_TEST_DETAIL_CHUNK", {
        threshold: formatBytes(effectiveThreshold),
        partSize: formatBytes(settings.chunkedUpload.partBytes),
        concurrency: String(settings.chunkedUpload.concurrency),
      }),
    );

    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_TEST_TITLE"),
      message: lines.join("\n"),
      type: dialogType,
    });
  } catch (err) {
    const apiErr = toPicloomApiError(err, "Picloom connection check failed");
    ctx.log.error(apiErr);
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_TEST_TITLE"),
      message: apiErr.message,
      ...(configHeaderLine ? { detail: configHeaderLine } : {}),
      type: "error",
    });
  }
}

export function buildGuiMenu(ctx: IPicGo): IGuiMenuItem[] {
  return [
    {
      label: t(ctx, "PICLOOM_MENU_SWITCH_PROFILE"),
      handle: async (menuCtx, guiApi) => {
        await handleSwitchProfileMenu(menuCtx, guiApi as PicGoGuiApi | undefined);
      },
    },
    {
      label: t(ctx, "PICLOOM_MENU_TEST_CONNECTION"),
      handle: async (menuCtx, guiApi) => {
        await handleTestConnectionMenu(menuCtx, guiApi as PicGoGuiApi | undefined);
      },
    },
  ];
}
