import type { IPicGo, IPicGoPluginInterface } from "picgo";
import {
  fetchUploadDefaults,
  fetchUploadProfiles,
  toPicloomApiError,
  uploadBatch,
} from "./client";
import {
  buildConfigSchema,
  listUploaderConfigs,
  normalizeServerUrl,
  normalizeToken,
  readRawUploaderConfig,
  resolvePicloomConfig,
  saveUploaderConfigPatch,
} from "./config";
import { buildGuiMenu, formatBytes } from "./gui";
import { registerLocales, t } from "./i18n";
import { UPLOADER_ID, UPLOADER_NAME } from "./types";

async function handleUpload(ctx: IPicGo): Promise<IPicGo> {
  try {
    const raw = readRawUploaderConfig(ctx);
    const config = resolvePicloomConfig(raw);
    await uploadBatch(ctx, config);
    return ctx;
  } catch (err) {
    const apiErr = toPicloomApiError(err, t(ctx, "PICLOOM_UPLOAD_FAILED"));
    ctx.emit("notification", {
      title: t(ctx, "PICLOOM_UPLOAD_FAILED"),
      body: apiErr.message,
    });
    ctx.log.error(apiErr);
    throw apiErr;
  }
}

function registerCliCommands(ctx: IPicGo): void {
  if (!ctx.cmd?.register) return;
  ctx.cmd.register(UPLOADER_ID, {
    handle(cliCtx: IPicGo) {
      const cmd = cliCtx.cmd.program
        .command("picloom")
        .description("Inspect and switch Picloom upload profiles");

      cmd
        .command("profiles")
        .description("List upload profiles available to a Picloom uploader config")
        .option("-c, --config <configName>", "Target PicGo config name (defaults to active config)")
        .option("-u, --use <profileId>", 'Set upload profile ID (use "default" to clear)')
        .option("--json", "Output JSON")
        .action(async (opts: { config?: string; use?: string; json?: boolean }) => {
          try {
            const entries = listUploaderConfigs(cliCtx);
            let targetEntry = entries.find((item) => item.isActive) ?? entries[0];
            if (typeof opts.config === "string" && opts.config.trim()) {
              const wanted = opts.config.trim().toLowerCase();
              const matchedEntry = entries.find(
                (item) => item.name?.trim().toLowerCase() === wanted,
              );
              if (!matchedEntry) {
                throw new Error(`PicGo uploader config "${opts.config.trim()}" not found`);
              }
              targetEntry = matchedEntry;
            }
            const raw = targetEntry?.config ?? readRawUploaderConfig(cliCtx);
            const serverUrl = normalizeServerUrl(raw.serverUrl);
            const token = normalizeToken(raw.token);

            if (typeof opts.use === "string") {
              const target = opts.use.trim() === "default" ? "" : opts.use.trim();
              if (target) {
                const profiles = await fetchUploadProfiles(cliCtx, serverUrl, token);
                const matched = profiles.find((p) => p.id === target);
                if (!matched) {
                  throw new Error(`Upload profile "${target}" was not found on ${serverUrl}`);
                }
                if (!matched.available) {
                  throw new Error(
                    `Upload profile "${target}" is unavailable: ${matched.reason || "forbidden"}`,
                  );
                }
              }
              saveUploaderConfigPatch(cliCtx, { profileId: target }, targetEntry?.id);
              const prefix = targetEntry?.name ? `[${targetEntry.name}] ` : "";
              cliCtx.log.success(
                target
                  ? `${prefix}Picloom upload profile set to ${target}`
                  : `${prefix}Picloom upload profile set to follow server default`,
              );
              return;
            }

            const [profiles, defaults] = await Promise.all([
              fetchUploadProfiles(cliCtx, serverUrl, token),
              fetchUploadDefaults(cliCtx, serverUrl, token),
            ]);
            const configuredId = raw.profileId?.trim() || null;

            if (opts.json) {
              console.log(
                JSON.stringify(
                  {
                    configName: targetEntry?.name ?? null,
                    configuredProfileId: configuredId,
                    defaults,
                    profiles,
                  },
                  null,
                  2,
                ),
              );
              return;
            }

            for (const p of profiles) {
              const badges: string[] = [];
              if (p.id === defaults.defaultProfileId) badges.push("default");
              if (p.id === configuredId) badges.push("configured");
              if (!p.available) badges.push(`unavailable: ${p.reason || "restricted"}`);
              const suffix = badges.length > 0 ? ` (${badges.join(", ")})` : "";
              console.log(
                `${p.available ? "*" : "-"} ${p.id}  ${p.name}  [${p.publicPrefix}]  <= ${formatBytes(p.maxUploadBytes)}${suffix}`,
              );
            }
          } catch (err) {
            const apiErr = toPicloomApiError(err, "Picloom profiles command failed");
            cliCtx.log.error(apiErr.message);
            process.exitCode = 1;
          }
        });
    },
  });
}

function picloomPlugin(ctx: IPicGo): IPicGoPluginInterface {
  registerLocales(ctx);

  const register = (registerCtx?: IPicGo): void => {
    const targetCtx = registerCtx ?? ctx;
    registerLocales(targetCtx);
    targetCtx.helper.uploader.register(UPLOADER_ID, {
      name: UPLOADER_NAME,
      handle: handleUpload,
      config: buildConfigSchema,
    });
    registerCliCommands(targetCtx);
  };

  return {
    uploader: UPLOADER_ID,
    register,
    guiMenu: buildGuiMenu,
  };
}

export {
  UPLOADER_ID,
  UPLOADER_NAME,
  type PicloomUploaderConfig,
  type ResolvedPicloomConfig,
  type UploadProfileItem,
  type UploadDefaultsResponse,
  type ClientSettingsResponse,
  type ChunkedUploadSession,
  type UploadResult,
} from "./types";

export default picloomPlugin;
