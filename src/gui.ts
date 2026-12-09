import type { IGuiMenuItem, IPicGo } from "picgo";
import {
  fetchClientSettings,
  fetchUploadDefaults,
  fetchUploadProfiles,
  toPicloomApiError,
} from "./client";
import {
  normalizeServerUrl,
  normalizeToken,
  readRawUploaderConfig,
  resolvePicloomConfig,
  saveUploaderConfigPatch,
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
    type?: "info" | "warning" | "error";
  },
): Promise<void> {
  if (guiApi?.showMessageBox) {
    await guiApi.showMessageBox({
      title: options.title,
      message: options.message,
      type: options.type ?? "info",
      buttons: [t(ctx, "PICLOOM_BTN_OK")],
    });
    return;
  }
  showToast(ctx, guiApi, options.title, options.message);
}

function formatProfileLabel(profile: UploadProfileItem): string {
  return `${profile.name} (${profile.publicPrefix} · <= ${formatBytes(profile.maxUploadBytes)}) [${profile.id}]`;
}

export async function handleSwitchProfileMenu(
  ctx: IPicGo,
  guiApi?: PicGoGuiApi,
): Promise<void> {
  const raw = readRawUploaderConfig(ctx);
  if (!raw.serverUrl || !String(raw.serverUrl).trim()) {
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
      message: t(ctx, "PICLOOM_NEED_SERVER_URL"),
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
        type: "warning",
      });
      return;
    }

    const defaultLabel = defaultProfile
      ? t(ctx, "PICLOOM_FOLLOW_DEFAULT_WITH_NAME", {
          name: `${defaultProfile.name} ${defaultProfile.publicPrefix}`,
        })
      : t(ctx, "PICLOOM_FOLLOW_DEFAULT_UNSET");

    const choices: Array<{ name: string; value: string }> = [
      { name: defaultLabel, value: "" },
      ...available.map((p) => ({
        name: formatProfileLabel(p),
        value: p.id,
      })),
    ];

    const currentProfileId = typeof raw.profileId === "string" ? raw.profileId.trim() : "";
    const currentIsAvailable =
      !currentProfileId || available.some((p) => p.id === currentProfileId);
    const defaultValue = currentIsAvailable ? currentProfileId : "";

    const tipsLines = [
      t(ctx, "PICLOOM_SWITCH_TIPS_SUMMARY", {
        available: String(available.length),
        total: String(profiles.length),
      }),
    ];
    if (!currentIsAvailable) {
      tipsLines.push(
        t(ctx, "PICLOOM_SWITCH_TIPS_CURRENT_INVALID", {
          profileId: currentProfileId,
        }),
      );
    }

    let chosenId: string | null = null;

    if (guiApi?.showConfigDialog) {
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
            default: defaultValue,
            choices,
          },
        ],
      });
      if (result === false || !result) return;
      chosenId = typeof result.profileId === "string" ? result.profileId.trim() : "";
    } else if (guiApi?.showMessageBox) {
      const cancelLabel = t(ctx, "PICLOOM_BTN_CANCEL");
      const res = await guiApi.showMessageBox({
        title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
        message: tipsLines.join("\n"),
        type: "question",
        buttons: [...choices.map((c) => c.name), cancelLabel],
      });
      if (typeof res?.result !== "number" || res.result < 0 || res.result >= choices.length) {
        return;
      }
      chosenId = choices[res.result]?.value ?? null;
    }

    if (chosenId === null) return;

    saveUploaderConfigPatch(ctx, { profileId: chosenId });
    const selectedProfile = chosenId ? available.find((p) => p.id === chosenId) : undefined;
    const savedMessage = selectedProfile
      ? t(ctx, "PICLOOM_SWITCH_SAVED_PROFILE", {
          name: selectedProfile.name,
          id: selectedProfile.id,
        })
      : t(ctx, "PICLOOM_SWITCH_SAVED_DEFAULT");

    showToast(ctx, guiApi, t(ctx, "PICLOOM_SWITCH_SAVED_TITLE"), savedMessage);
  } catch (err) {
    const apiErr = toPicloomApiError(err, "Failed to query Picloom profiles");
    ctx.log.error(apiErr);
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_SWITCH_DIALOG_TITLE"),
      message: apiErr.message,
      type: "error",
    });
  }
}

export async function handleTestConnectionMenu(
  ctx: IPicGo,
  guiApi?: PicGoGuiApi,
): Promise<void> {
  const raw = readRawUploaderConfig(ctx);
  if (!raw.serverUrl || !String(raw.serverUrl).trim()) {
    await showAlert(ctx, guiApi, {
      title: t(ctx, "PICLOOM_TEST_TITLE"),
      message: t(ctx, "PICLOOM_NEED_SERVER_URL"),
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
