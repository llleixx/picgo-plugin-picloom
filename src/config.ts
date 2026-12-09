import type { IPicGo, IPluginConfig } from "picgo";
import { t } from "./i18n";
import {
  UPLOADER_ID,
  type PicloomOrganization,
  type PicloomUploaderConfig,
  type ResolvedPicloomConfig,
} from "./types";

const MIB = 1024 * 1024;
const MAX_ORG_IDS = 100;
const MAX_PARAMS_KEYS = 64;
const MAX_QUERY_LEN = 8192;

export function normalizeServerUrl(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    throw new Error("Picloom serverUrl is required (e.g. https://pic.example.com)");
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `Invalid Picloom serverUrl "${value}": expected a full http(s) URL such as https://pic.example.com`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Invalid Picloom serverUrl: protocol must be http:// or https://");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Invalid Picloom serverUrl: credentials must not be embedded in URL");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Invalid Picloom serverUrl: query string and hash are not allowed");
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  if (
    pathname === "/api" ||
    pathname.endsWith("/api") ||
    pathname.endsWith("/api/files") ||
    pathname.endsWith("/api/uploads")
  ) {
    throw new Error(
      "Invalid Picloom serverUrl: provide the site base URL without /api or /api/files",
    );
  }
  return `${parsed.origin}${pathname}`;
}

export function normalizeToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const stripped = raw.trim().replace(/^bearer\s+/i, "").trim();
  if (!stripped) return null;
  if (/[\r\n\0]/.test(stripped)) {
    throw new Error("Invalid Picloom upload token: control characters are not allowed");
  }
  return stripped;
}

export function parseCsvIds(raw: unknown, fieldName: string): string[] {
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const seen = new Set<string>();
  for (const part of trimmed.split(/[,，]/)) {
    const id = part.trim();
    if (!id) continue;
    if (/[\r\n\0]/.test(id)) {
      throw new Error(`Invalid ${fieldName}: control characters are not allowed`);
    }
    seen.add(id);
  }
  if (seen.size > MAX_ORG_IDS) {
    throw new Error(`Invalid ${fieldName}: at most ${MAX_ORG_IDS} IDs are allowed`);
  }
  return [...seen];
}

export function parseUploadParamsField(
  raw: unknown,
): Record<string, string | number | boolean> | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("Invalid uploadParams: expected a valid JSON object");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid uploadParams: expected a JSON object (e.g. {\"quality\":85})");
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) return null;
  if (entries.length > MAX_PARAMS_KEYS) {
    throw new Error(`Invalid uploadParams: at most ${MAX_PARAMS_KEYS} fields are allowed`);
  }
  const result: Record<string, string | number | boolean> = Object.create(null);
  for (const [key, val] of entries) {
    if (
      typeof val === "string" ||
      typeof val === "boolean" ||
      (typeof val === "number" && Number.isFinite(val))
    ) {
      result[key] = val;
    } else {
      throw new Error(
        `Invalid uploadParams field "${key}": values must be JSON strings, finite numbers, or booleans`,
      );
    }
  }
  if (JSON.stringify(result).length > MAX_QUERY_LEN) {
    throw new Error(`Invalid uploadParams: serialized JSON exceeds ${MAX_QUERY_LEN} characters`);
  }
  return result;
}

export function normalizeUrlQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^[?&]+/, "").replace(/[&]+$/, "").trim();
  if (!cleaned) return null;
  if (/[\r\n\0\s#]/.test(cleaned)) {
    throw new Error(
      "Invalid urlQuery: whitespace and '#' fragments are not allowed (e.g. w=1600&format=webp)",
    );
  }
  if (cleaned.length > MAX_QUERY_LEN) {
    throw new Error(`Invalid urlQuery: exceeds ${MAX_QUERY_LEN} characters`);
  }
  return cleaned;
}

export function applyUrlQuery(url: string, urlQuery: string | null): string {
  if (!urlQuery) return url;
  const hashIndex = url.indexOf("#");
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  const separator = base.includes("?")
    ? base.endsWith("?") || base.endsWith("&")
      ? ""
      : "&"
    : "?";
  return `${base}${separator}${urlQuery}${hash}`;
}

export function parseChunkThresholdBytes(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      "Invalid chunkThresholdMb: enter a positive number in MiB, or leave empty to follow server settings",
    );
  }
  return Math.max(1, Math.round(value * MIB));
}

export function resolvePicloomConfig(raw: PicloomUploaderConfig | undefined): ResolvedPicloomConfig {
  if (!raw) {
    throw new Error("Picloom uploader is not configured");
  }
  const serverUrl = normalizeServerUrl(raw.serverUrl);
  const token = normalizeToken(raw.token);
  const profileId = typeof raw.profileId === "string" && raw.profileId.trim()
    ? raw.profileId.trim()
    : null;
  if (profileId && /[\r\n\0]/.test(profileId)) {
    throw new Error("Invalid profileId: control characters are not allowed");
  }
  const collectionIds = parseCsvIds(raw.collectionIds, "collectionIds");
  const tagIds = parseCsvIds(raw.tagIds, "tagIds");
  const organization: PicloomOrganization | null =
    collectionIds.length > 0 || tagIds.length > 0
      ? { tagIds, collectionIds }
      : null;
  if (organization && !token) {
    throw new Error(
      "Picloom collectionIds/tagIds require an upload token (guest uploads do not support organization)",
    );
  }
  const uploadParams = parseUploadParamsField(raw.uploadParams);
  const urlQuery = normalizeUrlQuery(raw.urlQuery);
  const chunkThresholdBytes = parseChunkThresholdBytes(raw.chunkThresholdMb);

  return {
    serverUrl,
    token,
    profileId,
    organization,
    uploadParams,
    urlQuery,
    chunkThresholdBytes,
  };
}

export interface UploaderConfigEntry {
  id: string | null;
  name: string | null;
  isActive: boolean;
  config: PicloomUploaderConfig;
}

interface RawUploaderTypeStore {
  configList?: Array<Record<string, unknown>>;
  defaultId?: string;
}

export function readRawUploaderConfig(ctx: IPicGo): PicloomUploaderConfig {
  const direct = ctx.getConfig<PicloomUploaderConfig | undefined>(`picBed.${UPLOADER_ID}`);
  if (direct && typeof direct === "object") return direct;
  const active = ctx.uploaderConfig?.getActiveConfig?.(UPLOADER_ID);
  if (active && typeof active === "object") return active as PicloomUploaderConfig;
  return {};
}

export function listUploaderConfigs(ctx: IPicGo): UploaderConfigEntry[] {
  const list = ctx.uploaderConfig?.getConfigList?.(UPLOADER_ID);
  if (Array.isArray(list) && list.length > 0) {
    const active = ctx.uploaderConfig?.getActiveConfig?.(UPLOADER_ID);
    const activeId = active?._id ?? list[0]?._id ?? null;
    return list.map((item) => ({
      id: item._id,
      name: item._configName,
      isActive: item._id === activeId,
      config: item as PicloomUploaderConfig,
    }));
  }

  const direct = ctx.getConfig<PicloomUploaderConfig | undefined>(`picBed.${UPLOADER_ID}`);
  if (direct && typeof direct === "object" && Object.keys(direct).length > 0) {
    const meta = direct as Record<string, unknown>;
    return [
      {
        id: typeof meta._id === "string" && meta._id.trim() ? meta._id.trim() : null,
        name:
          typeof meta._configName === "string" && meta._configName.trim()
            ? meta._configName.trim()
            : null,
        isActive: true,
        config: direct,
      },
    ];
  }

  return [];
}

export function saveUploaderConfigPatch(
  ctx: IPicGo,
  patch: Partial<PicloomUploaderConfig>,
  targetConfigId?: string | null,
): void {
  const store = ctx.getConfig<RawUploaderTypeStore | undefined>(`uploader.${UPLOADER_ID}`);
  if (store && Array.isArray(store.configList) && store.configList.length > 0) {
    const effectiveDefaultId =
      typeof store.defaultId === "string" &&
      store.configList.some((item) => item._id === store.defaultId)
        ? store.defaultId
        : (store.configList[0]?._id as string);

    const resolvedTargetId = targetConfigId || effectiveDefaultId;
    let found = false;
    const now = Date.now();
    const nextList = store.configList.map((item) => {
      if (item._id !== resolvedTargetId) return item;
      found = true;
      return {
        ...item,
        ...patch,
        _id: item._id,
        _configName: item._configName,
        _createdAt: item._createdAt,
        _updatedAt: now,
      };
    });

    if (found) {
      const activeItem =
        nextList.find((item) => item._id === effectiveDefaultId) ?? nextList[0]!;
      // Persist uploader store and active picBed mirror without hijacking defaultId or picBed.current.
      ctx.saveConfig({
        [`uploader.${UPLOADER_ID}`]: {
          configList: nextList,
          defaultId: effectiveDefaultId,
        },
        [`picBed.${UPLOADER_ID}`]: activeItem,
      });
      return;
    }
  }

  const current = readRawUploaderConfig(ctx);
  const { _id, _configName, _createdAt, _updatedAt, ...restCurrent } = current as Record<
    string,
    unknown
  >;
  if (ctx.uploaderConfig?.createOrUpdate) {
    const active = ctx.uploaderConfig.getActiveConfig?.(UPLOADER_ID);
    ctx.uploaderConfig.createOrUpdate(UPLOADER_ID, active?._configName, {
      ...restCurrent,
      ...patch,
    });
    return;
  }
  ctx.saveConfig({
    [`picBed.${UPLOADER_ID}`]: {
      ...restCurrent,
      ...patch,
    },
  });
}

export function buildConfigSchema(ctx: IPicGo): IPluginConfig[] {
  const userConfig = readRawUploaderConfig(ctx);
  return [
    {
      name: "serverUrl",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_SERVER_URL");
      },
      get message() {
        return t(ctx, "PICLOOM_SERVER_URL_MSG");
      },
      default: userConfig.serverUrl || "",
      required: true,
    },
    {
      name: "token",
      type: "password",
      get alias() {
        return t(ctx, "PICLOOM_TOKEN");
      },
      get message() {
        return t(ctx, "PICLOOM_TOKEN_MSG");
      },
      default: userConfig.token || "",
      required: false,
    },
    {
      name: "profileId",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_PROFILE_ID");
      },
      get message() {
        return t(ctx, "PICLOOM_PROFILE_ID_MSG");
      },
      default: userConfig.profileId || "",
      required: false,
    },
    {
      name: "collectionIds",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_COLLECTION_IDS");
      },
      get message() {
        return t(ctx, "PICLOOM_COLLECTION_IDS_MSG");
      },
      default: userConfig.collectionIds || "",
      required: false,
    },
    {
      name: "tagIds",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_TAG_IDS");
      },
      get message() {
        return t(ctx, "PICLOOM_TAG_IDS_MSG");
      },
      default: userConfig.tagIds || "",
      required: false,
    },
    {
      name: "uploadParams",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_UPLOAD_PARAMS");
      },
      get message() {
        return t(ctx, "PICLOOM_UPLOAD_PARAMS_MSG");
      },
      default: userConfig.uploadParams || "",
      required: false,
    },
    {
      name: "urlQuery",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_URL_QUERY");
      },
      get message() {
        return t(ctx, "PICLOOM_URL_QUERY_MSG");
      },
      default: userConfig.urlQuery || "",
      required: false,
    },
    {
      name: "chunkThresholdMb",
      type: "input",
      get alias() {
        return t(ctx, "PICLOOM_CHUNK_THRESHOLD");
      },
      get message() {
        return t(ctx, "PICLOOM_CHUNK_THRESHOLD_MSG");
      },
      default:
        userConfig.chunkThresholdMb === undefined || userConfig.chunkThresholdMb === null
          ? ""
          : String(userConfig.chunkThresholdMb),
      required: false,
    },
  ];
}
