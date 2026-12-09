import type { IPicGo, IPluginConfig } from "picgo";

export const UPLOADER_ID = "picloom";
export const UPLOADER_NAME = "Picloom";

export interface PicloomUploaderConfig {
  serverUrl?: string;
  token?: string;
  profileId?: string;
  collectionIds?: string;
  tagIds?: string;
  uploadParams?: string;
  urlQuery?: string;
  chunkThresholdMb?: string | number;
}

export interface PicloomOrganization {
  tagIds: string[];
  collectionIds: string[];
}

export interface ResolvedPicloomConfig {
  serverUrl: string;
  token: string | null;
  profileId: string | null;
  organization: PicloomOrganization | null;
  uploadParams: Record<string, string | number | boolean> | null;
  urlQuery: string | null;
  chunkThresholdBytes: number | null;
}

export interface ClientSettingsResponse {
  uploadConcurrency?: number;
  chunkedUpload: {
    thresholdBytes: number;
    partBytes: number;
    concurrency: number;
  };
  maxUploadBytes: number;
}

export interface UploadProfileItem {
  id: string;
  name: string;
  enabled: boolean;
  publicPrefix: string;
  maxUploadBytes: number;
  allowedMimeTypes: string[];
  available: boolean;
  reason: string | null;
  reasonCode?: string | null;
}

export interface UploadDefaultsResponse {
  defaultProfileId: string | null;
  userDefaultProfileId: string | null;
  siteDefaultProfileId: string | null;
}

export interface ChunkedUploadSession {
  id: string;
  uploadKey: string;
  partSize: number;
  expiresAt: number;
}

export interface UploadResult {
  id: string;
  url: string;
}

export interface PicloomErrorField {
  path: string;
  message: string;
}

export interface PicloomErrorResponse {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    fields?: PicloomErrorField[];
  };
}

export interface PicGoGuiDialogOption {
  title: string;
  config: IPluginConfig[];
  tips?: string;
  confirmText?: string;
  cancelText?: string;
  width?: number;
}

export interface PicGoMessageBoxOption {
  title: string;
  message: string;
  detail?: string;
  type?: "none" | "info" | "error" | "question" | "warning";
  buttons?: string[];
  defaultId?: number;
  cancelId?: number;
  noLink?: boolean;
}

export interface PicGoMessageBoxResult {
  result: number;
  checkboxChecked?: boolean;
}

export interface PicGoGuiApi {
  showNotification?: (options: { title: string; body: string; text?: string }) => void;
  showMessageBox?: (options: PicGoMessageBoxOption) => Promise<PicGoMessageBoxResult>;
  showConfigDialog?: <T extends Record<string, unknown>>(
    options: PicGoGuiDialogOption,
  ) => Promise<T | false>;
}

export type PicloomContext = IPicGo;
