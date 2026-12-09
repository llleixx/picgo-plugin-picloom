import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { IImgInfo, IPicGo } from "picgo";
import pkg from "../package.json";
import { applyUrlQuery } from "./config";
import {
  type ChunkedUploadSession,
  type ClientSettingsResponse,
  type PicloomErrorField,
  type PicloomErrorResponse,
  type ResolvedPicloomConfig,
  type UploadDefaultsResponse,
  type UploadProfileItem,
  type UploadResult,
} from "./types";

const USER_AGENT = `picgo-plugin-picloom/${pkg.version}`;
const DEFAULT_CHUNK_THRESHOLD_BYTES = 20 * 1024 * 1024;
const DEFAULT_PART_CONCURRENCY = 3;
const MAX_PART_CONCURRENCY = 8;
const MAX_PART_ATTEMPTS = 3;
const MAX_COMPLETE_ATTEMPTS = 2;

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".jxl": "image/jxl",
};

export class PicloomApiError extends Error {
  readonly statusCode: number;
  readonly errorCode: string | null;
  readonly requestId: string | null;
  readonly fields: PicloomErrorField[];

  constructor(options: {
    message: string;
    statusCode: number;
    errorCode?: string | null;
    requestId?: string | null;
    fields?: PicloomErrorField[];
  }) {
    super(options.message);
    this.name = "PicloomApiError";
    this.statusCode = options.statusCode;
    this.errorCode = options.errorCode ?? null;
    this.requestId = options.requestId ?? null;
    this.fields = options.fields ?? [];
  }
}

function parseJsonSafely(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function toPicloomApiError(err: unknown, fallbackContext: string): PicloomApiError {
  if (err instanceof PicloomApiError) return err;

  const obj = err && typeof err === "object" ? (err as Record<string, unknown>) : {};
  const response =
    obj.response && typeof obj.response === "object"
      ? (obj.response as Record<string, unknown>)
      : undefined;
  const statusCode =
    typeof obj.statusCode === "number"
      ? obj.statusCode
      : typeof response?.statusCode === "number"
        ? response.statusCode
        : typeof response?.status === "number"
          ? response.status
          : 0;

  const rawBody = response?.body ?? response?.data;
  const parsedBody = parseJsonSafely(rawBody) as PicloomErrorResponse | null;
  const apiError =
    parsedBody && typeof parsedBody === "object" && parsedBody.error
      ? parsedBody.error
      : undefined;

  const errorCode = typeof apiError?.code === "string" ? apiError.code : null;
  const requestId = typeof apiError?.requestId === "string" ? apiError.requestId : null;
  const fields = Array.isArray(apiError?.fields)
    ? apiError.fields.filter(
        (f): f is PicloomErrorField =>
          Boolean(f && typeof f.path === "string" && typeof f.message === "string"),
      )
    : [];

  const baseMessage =
    typeof apiError?.message === "string" && apiError.message.trim()
      ? apiError.message.trim()
      : typeof obj.message === "string" && obj.message.trim()
        ? obj.message.trim()
        : fallbackContext;

  const parts: string[] = [];
  if (errorCode) {
    parts.push(`[${errorCode}] ${baseMessage}`);
  } else if (statusCode > 0) {
    parts.push(`HTTP ${statusCode}: ${baseMessage}`);
  } else {
    parts.push(baseMessage);
  }

  if (fields.length > 0) {
    parts.push(`(${fields.map((f) => `${f.path}: ${f.message}`).join("; ")})`);
  }
  if (requestId) {
    parts.push(`[requestId: ${requestId}]`);
  }

  return new PicloomApiError({
    message: parts.join(" "),
    statusCode,
    errorCode,
    requestId,
    fields,
  });
}

function isRetryablePartError(error: PicloomApiError): boolean {
  if (error.statusCode === 0) return true;
  return [408, 429, 500, 502, 503, 504].includes(error.statusCode);
}

function isRetryableCompleteError(error: PicloomApiError): boolean {
  if (error.statusCode === 0) return true;
  if (error.errorCode?.startsWith("PLUGIN_")) return false;
  return [408, 429, 502, 503, 504].includes(error.statusCode);
}

function authHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function sendRequest<T>(
  ctx: IPicGo,
  options: Record<string, unknown>,
  fallbackContext: string,
): Promise<T> {
  const requestFn =
    typeof ctx.request === "function"
      ? ctx.request.bind(ctx)
      : ctx.Request?.request?.bind(ctx.Request);
  if (!requestFn) {
    throw new Error("PicGo runtime does not provide ctx.request");
  }
  try {
    const res = (await requestFn({
      ...options,
      resolveWithFullResponse: true,
    } as never)) as unknown as {
      body?: unknown;
      data?: unknown;
    };
    const raw = res?.body !== undefined ? res.body : res?.data !== undefined ? res.data : res;
    return (typeof raw === "string" ? parseJsonSafely(raw) ?? raw : raw) as T;
  } catch (err) {
    throw toPicloomApiError(err, fallbackContext);
  }
}

export async function fetchClientSettings(
  ctx: IPicGo,
  serverUrl: string,
): Promise<ClientSettingsResponse> {
  const data = await sendRequest<ClientSettingsResponse>(
    ctx,
    {
      method: "GET",
      url: `${serverUrl}/api/client-settings`,
      headers: { "User-Agent": USER_AGENT },
    },
    "Failed to fetch Picloom client settings",
  );
  if (!data || typeof data !== "object" || !data.chunkedUpload) {
    throw new Error("Invalid response from Picloom /api/client-settings");
  }
  return data;
}

export async function fetchUploadProfiles(
  ctx: IPicGo,
  serverUrl: string,
  token: string | null,
): Promise<UploadProfileItem[]> {
  const data = await sendRequest<UploadProfileItem[]>(
    ctx,
    {
      method: "GET",
      url: `${serverUrl}/api/upload-profiles`,
      headers: authHeaders(token),
    },
    "Failed to fetch Picloom upload profiles",
  );
  if (!Array.isArray(data)) {
    throw new Error("Invalid response from Picloom /api/upload-profiles");
  }
  return data;
}

export async function fetchUploadDefaults(
  ctx: IPicGo,
  serverUrl: string,
  token: string | null,
): Promise<UploadDefaultsResponse> {
  const data = await sendRequest<UploadDefaultsResponse>(
    ctx,
    {
      method: "GET",
      url: `${serverUrl}/api/upload-defaults`,
      headers: authHeaders(token),
    },
    "Failed to fetch Picloom default upload profile",
  );
  if (!data || typeof data !== "object" || !("defaultProfileId" in data)) {
    throw new Error("Invalid response from Picloom /api/upload-defaults");
  }
  return data;
}

function normalizeExt(ext: string | undefined): string {
  if (!ext) return ".png";
  const trimmed = ext.trim();
  if (!trimmed) return ".png";
  return trimmed.startsWith(".") ? trimmed.toLowerCase() : `.${trimmed.toLowerCase()}`;
}

export function inferMimeType(item: IImgInfo, fileName: string): string {
  const explicit = item.contentType?.trim() || item.mimeType?.trim();
  if (explicit) return explicit;
  const ext = (extname(fileName) || normalizeExt(item.extname)).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export async function extractImagePayload(
  item: IImgInfo,
): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  let buffer: Buffer | null = null;
  if (Buffer.isBuffer(item.buffer)) {
    buffer = item.buffer;
  } else if (item.buffer) {
    buffer = Buffer.from(item.buffer as Uint8Array);
  } else if (typeof item.base64Image === "string" && item.base64Image.trim()) {
    const cleanBase64 = item.base64Image.trim().replace(/^data:[^;]+;base64,/i, "");
    buffer = Buffer.from(cleanBase64, "base64");
  } else if (typeof item.filePath === "string" && item.filePath.trim()) {
    buffer = await readFile(item.filePath.trim());
  }

  if (!buffer || buffer.byteLength === 0) {
    throw new Error("Image buffer is empty or missing");
  }

  const rawName =
    (typeof item.fileName === "string" && item.fileName.trim()) ||
    (typeof item.filePath === "string" && item.filePath.trim() && basename(item.filePath.trim())) ||
    `image${normalizeExt(item.extname)}`;

  return {
    buffer,
    fileName: rawName,
    contentType: inferMimeType(item, rawName),
  };
}

function emitFileProgress(
  ctx: IPicGo,
  payload: {
    fileName: string;
    current: number;
    total: number;
    partsCompleted: number;
    totalParts: number;
  },
): void {
  const fraction = payload.total > 0 ? Math.min(1, Math.max(0, payload.current / payload.total)) : 0;
  ctx.emit("fileUploadProgress", {
    fileName: payload.fileName,
    current: payload.current,
    total: payload.total,
    fraction,
    partsCompleted: payload.partsCompleted,
    totalParts: payload.totalParts,
    resumed: false,
  });
}

function validateUploadResult(result: unknown): UploadResult {
  if (
    !result ||
    typeof result !== "object" ||
    typeof (result as UploadResult).url !== "string" ||
    !(result as UploadResult).url.trim()
  ) {
    throw new Error("Picloom server returned an invalid upload response");
  }
  return result as UploadResult;
}

async function uploadSingleFile(
  ctx: IPicGo,
  config: ResolvedPicloomConfig,
  payload: { buffer: Buffer; fileName: string; contentType: string },
): Promise<UploadResult> {
  emitFileProgress(ctx, {
    fileName: payload.fileName,
    current: 0,
    total: payload.buffer.byteLength,
    partsCompleted: -1,
    totalParts: -1,
  });

  const formData: Record<string, unknown> = {};
  if (config.profileId) {
    formData.profileId = config.profileId;
  }
  if (config.organization) {
    formData.organization = JSON.stringify(config.organization);
  }
  if (config.uploadParams) {
    formData.params = JSON.stringify(config.uploadParams);
  }
  formData.file = {
    value: payload.buffer,
    options: {
      filename: payload.fileName,
      contentType: payload.contentType,
    },
  };

  // Do not set Content-Type manually so PicGo's form-data adapter attaches the boundary header.
  const raw = await sendRequest<UploadResult>(
    ctx,
    {
      method: "POST",
      url: `${config.serverUrl}/api/files`,
      headers: authHeaders(config.token),
      formData,
    },
    "Picloom upload failed",
  );
  const result = validateUploadResult(raw);

  emitFileProgress(ctx, {
    fileName: payload.fileName,
    current: payload.buffer.byteLength,
    total: payload.buffer.byteLength,
    partsCompleted: -1,
    totalParts: -1,
  });

  return result;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function cancelChunkedSessionBestEffort(
  ctx: IPicGo,
  serverUrl: string,
  session: ChunkedUploadSession,
): Promise<void> {
  try {
    await sendRequest(
      ctx,
      {
        method: "DELETE",
        url: `${serverUrl}/api/uploads/${encodeURIComponent(session.id)}`,
        headers: {
          "User-Agent": USER_AGENT,
          "X-Upload-Key": session.uploadKey,
        },
      },
      "Failed to cancel Picloom upload session",
    );
  } catch {
    // Best-effort cleanup; expired or closed sessions clean up automatically on server.
  }
}

export interface RetryDelayOptions {
  baseDelayMs?: number;
}

async function uploadChunkedFile(
  ctx: IPicGo,
  config: ResolvedPicloomConfig,
  payload: { buffer: Buffer; fileName: string; contentType: string },
  partConcurrency: number,
  retryOptions?: RetryDelayOptions,
): Promise<UploadResult> {
  const baseDelayMs = retryOptions?.baseDelayMs ?? 500;
  const totalBytes = payload.buffer.byteLength;

  const createBody: Record<string, unknown> = {
    size: totalBytes,
    name: payload.fileName,
  };
  if (config.profileId) {
    createBody.profileId = config.profileId;
  }
  if (config.organization) {
    createBody.organization = config.organization;
  }
  if (config.uploadParams) {
    createBody.params = config.uploadParams;
  }

  const session = await sendRequest<ChunkedUploadSession>(
    ctx,
    {
      method: "POST",
      url: `${config.serverUrl}/api/uploads`,
      headers: {
        ...authHeaders(config.token),
        "Content-Type": "application/json",
      },
      data: JSON.stringify(createBody),
    },
    "Failed to create Picloom chunked upload session",
  );

  if (
    !session ||
    typeof session.id !== "string" ||
    !session.id ||
    typeof session.uploadKey !== "string" ||
    !session.uploadKey ||
    typeof session.partSize !== "number" ||
    !Number.isFinite(session.partSize) ||
    session.partSize <= 0
  ) {
    throw new Error("Picloom server returned an invalid chunked upload session");
  }

  const partCount = Math.ceil(totalBytes / session.partSize);
  const concurrency = Math.max(
    1,
    Math.min(partCount, MAX_PART_CONCURRENCY, Math.floor(partConcurrency) || DEFAULT_PART_CONCURRENCY),
  );

  let completedParts = 0;
  let completedBytes = 0;
  let nextIndex = 0;
  let fatalError: Error | null = null;
  const abortController = new AbortController();

  emitFileProgress(ctx, {
    fileName: payload.fileName,
    current: 0,
    total: totalBytes,
    partsCompleted: 0,
    totalParts: partCount,
  });

  const worker = async (): Promise<void> => {
    while (!abortController.signal.aborted) {
      const index = nextIndex++;
      if (index >= partCount) return;

      const start = index * session.partSize;
      const end = Math.min(start + session.partSize, totalBytes);
      const partBuffer = payload.buffer.subarray(start, end);

      for (let attempt = 0; attempt < MAX_PART_ATTEMPTS; attempt++) {
        if (abortController.signal.aborted) return;
        try {
          await sendRequest(
            ctx,
            {
              method: "PUT",
              url: `${config.serverUrl}/api/uploads/${encodeURIComponent(session.id)}/parts/${index}`,
              headers: {
                "User-Agent": USER_AGENT,
                "X-Upload-Key": session.uploadKey,
                "Content-Type": "application/octet-stream",
                "Content-Length": String(partBuffer.byteLength),
              },
              data: partBuffer,
              maxBodyLength: Infinity,
              maxContentLength: Infinity,
            },
            `Failed to upload chunk ${index + 1}/${partCount}`,
          );
          completedParts += 1;
          completedBytes += partBuffer.byteLength;
          emitFileProgress(ctx, {
            fileName: payload.fileName,
            current: completedBytes,
            total: totalBytes,
            partsCompleted: completedParts,
            totalParts: partCount,
          });
          break;
        } catch (err) {
          const apiErr = toPicloomApiError(err, `Failed to upload chunk ${index + 1}/${partCount}`);
          const canRetry =
            !abortController.signal.aborted &&
            attempt + 1 < MAX_PART_ATTEMPTS &&
            isRetryablePartError(apiErr);
          if (!canRetry) {
            if (!fatalError) {
              fatalError = apiErr;
              abortController.abort();
            }
            return;
          }
          await sleepAbortable(baseDelayMs * (attempt + 1), abortController.signal);
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (fatalError) {
    await cancelChunkedSessionBestEffort(ctx, config.serverUrl, session);
    throw fatalError;
  }

  let completeError: PicloomApiError | null = null;
  for (let attempt = 0; attempt < MAX_COMPLETE_ATTEMPTS; attempt++) {
    try {
      const raw = await sendRequest<UploadResult>(
        ctx,
        {
          method: "POST",
          url: `${config.serverUrl}/api/uploads/${encodeURIComponent(session.id)}/complete`,
          headers: {
            "User-Agent": USER_AGENT,
            "X-Upload-Key": session.uploadKey,
          },
        },
        "Failed to finalize Picloom chunked upload",
      );
      return validateUploadResult(raw);
    } catch (err) {
      const apiErr = toPicloomApiError(err, "Failed to finalize Picloom chunked upload");
      completeError = apiErr;
      if (attempt + 1 < MAX_COMPLETE_ATTEMPTS && isRetryableCompleteError(apiErr)) {
        await sleepAbortable(baseDelayMs * (attempt + 1), abortController.signal);
        continue;
      }
      break;
    }
  }

  await cancelChunkedSessionBestEffort(ctx, config.serverUrl, session);
  throw completeError ?? new Error("Failed to finalize Picloom chunked upload");
}

export async function uploadBatch(
  ctx: IPicGo,
  config: ResolvedPicloomConfig,
  retryOptions?: RetryDelayOptions,
): Promise<void> {
  const items = Array.isArray(ctx.output) ? ctx.output : [];
  if (items.length === 0) return;

  let cachedSettings: ClientSettingsResponse | null = null;
  const ensureSettings = async (): Promise<ClientSettingsResponse> => {
    if (!cachedSettings) {
      cachedSettings = await fetchClientSettings(ctx, config.serverUrl);
    }
    return cachedSettings;
  };

  for (const item of items) {
    const payload = await extractImagePayload(item);

    let thresholdBytes = config.chunkThresholdBytes;
    if (thresholdBytes === null) {
      const settings = await ensureSettings();
      const serverThreshold = settings.chunkedUpload?.thresholdBytes;
      thresholdBytes =
        typeof serverThreshold === "number" && Number.isFinite(serverThreshold) && serverThreshold >= 0
          ? serverThreshold
          : DEFAULT_CHUNK_THRESHOLD_BYTES;
    }

    let result: UploadResult;
    if (payload.buffer.byteLength <= thresholdBytes) {
      result = await uploadSingleFile(ctx, config, payload);
    } else {
      let concurrency = DEFAULT_PART_CONCURRENCY;
      try {
        const settings = await ensureSettings();
        if (
          typeof settings.chunkedUpload?.concurrency === "number" &&
          settings.chunkedUpload.concurrency > 0
        ) {
          concurrency = settings.chunkedUpload.concurrency;
        }
      } catch (err) {
        // When user explicitly set chunkThresholdMb, allow chunked upload to proceed with safe default concurrency
        // only if client-settings is non-critically unavailable; rethrow network/origin failures if desired.
        if (config.chunkThresholdBytes === null) throw err;
      }
      result = await uploadChunkedFile(ctx, config, payload, concurrency, retryOptions);
    }

    const finalUrl = applyUrlQuery(result.url, config.urlQuery);
    if (config.urlQuery && finalUrl !== result.url) {
      item.originImgUrl = result.url;
    }
    item.imgUrl = finalUrl;
    delete item.base64Image;
    delete item.buffer;
  }
}
