import type { IPicGo } from "picgo";

const zhCN = {
  PICLOOM_SERVER_URL: "站点地址",
  PICLOOM_SERVER_URL_MSG: "例如 https://pic.example.com（不含 /api）",
  PICLOOM_TOKEN: "上传令牌",
  PICLOOM_TOKEN_MSG: "留空则以游客身份上传（需站点开启游客上传）",
  PICLOOM_PROFILE_ID: "上传配置 ID",
  PICLOOM_PROFILE_ID_MSG: "留空则使用当前用户或站点的默认上传配置",
  PICLOOM_COLLECTION_IDS: "默认集合 ID",
  PICLOOM_COLLECTION_IDS_MSG: "可选，多个集合 ID 用英文逗号分隔（仅令牌上传有效）",
  PICLOOM_TAG_IDS: "默认标签 ID",
  PICLOOM_TAG_IDS_MSG: "可选，多个标签 ID 用英文逗号分隔（仅令牌上传有效）",
  PICLOOM_UPLOAD_PARAMS: "上传处理参数",
  PICLOOM_UPLOAD_PARAMS_MSG: "可选 JSON 对象，如 {\"quality\":85}",
  PICLOOM_URL_QUERY: "返回链接查询参数",
  PICLOOM_URL_QUERY_MSG: "可选访问处理参数，如 w=1600&format=webp",
  PICLOOM_CHUNK_THRESHOLD: "分片触发阈值 (MiB)",
  PICLOOM_CHUNK_THRESHOLD_MSG: "留空自动跟随站点设置；反代限制较严时可填正数（如 5）",
  PICLOOM_UPLOAD_FAILED: "Picloom 上传失败",
  PICLOOM_MENU_SWITCH_PROFILE: "切换上传配置",
  PICLOOM_MENU_TEST_CONNECTION: "测试连接与配额状态",
  PICLOOM_NEED_SERVER_URL: "请先在图床设置中配置 Picloom 站点地址。",
  PICLOOM_SELECT_CONFIG_TITLE: "选择要操作的 PicGo 图床配置",
  PICLOOM_SELECT_CONFIG_MSG: "检测到 ${count} 份 Picloom 图床配置，请选择要操作的目标：",
  PICLOOM_CONFIG_BADGE_DEFAULT: "默认",
  PICLOOM_CONFIG_UNCONFIGURED: "未填写站点地址",
  PICLOOM_TARGET_CONFIG_LINE: "目标图床配置：${configName}",
  PICLOOM_FOLLOW_DEFAULT_WITH_NAME: "跟随默认配置（当前：${name}）",
  PICLOOM_FOLLOW_DEFAULT_UNSET: "跟随默认配置（服务端未设置可用默认项）",
  PICLOOM_SWITCH_DIALOG_TITLE: "选择 Picloom 上传配置",
  PICLOOM_SWITCH_FIELD_ALIAS: "目标上传配置",
  PICLOOM_SWITCH_TIPS_SUMMARY: "可用配置 ${available} 个（共 ${total} 个）。",
  PICLOOM_SWITCH_TIPS_CURRENT_INVALID: "警告：当前填写的上传配置 ID（${profileId}）不可用或不存在。",
  PICLOOM_SWITCH_SAVED_TITLE: "Picloom 上传配置已更新",
  PICLOOM_SWITCH_SAVED_DEFAULT: "已切换为跟随服务端默认上传配置。",
  PICLOOM_SWITCH_SAVED_DEFAULT_FOR: "配置「${configName}」已切换为跟随服务端默认上传配置。",
  PICLOOM_SWITCH_SAVED_PROFILE: "已切换至上传配置：${name} (${id})",
  PICLOOM_SWITCH_SAVED_PROFILE_FOR: "配置「${configName}」已切换至上传配置：${name} (${id})",
  PICLOOM_NO_AVAILABLE_PROFILES: "当前凭证下没有可用的上传配置，请检查令牌权限或站点配置。",
  PICLOOM_TEST_TITLE: "Picloom 连接状态",
  PICLOOM_TEST_OK: "连接正常，当前配置可直接上传。",
  PICLOOM_TEST_WARN_NO_DEFAULT: "连接成功，但未指定上传配置 ID 且服务端无可用默认上传配置（上传将返回 DEFAULT_PROFILE_REQUIRED）。",
  PICLOOM_TEST_WARN_PROFILE_UNAVAILABLE: "连接成功，但当前指定的上传配置（${profileId}）不可用：${reason}",
  PICLOOM_TEST_DETAIL_AUTH_TOKEN: "认证方式：上传令牌",
  PICLOOM_TEST_DETAIL_AUTH_GUEST: "认证方式：未配置令牌（游客模式）",
  PICLOOM_TEST_DETAIL_ACTIVE_PROFILE: "生效上传配置：${name} (${id}，上限 ${maxSize})",
  PICLOOM_TEST_DETAIL_CHUNK: "分片策略：超过 ${threshold} 时启用（单分片 ${partSize}，并发 ${concurrency}）",
  PICLOOM_TEST_DETAIL_PROFILES: "可用上传配置：${available} / ${total}",
  PICLOOM_BTN_OK: "确定",
  PICLOOM_BTN_CANCEL: "取消",
} as const;

const en: Record<PicloomLocaleKey, string> = {
  PICLOOM_SERVER_URL: "Server URL",
  PICLOOM_SERVER_URL_MSG: "e.g. https://pic.example.com (without /api)",
  PICLOOM_TOKEN: "Upload Token",
  PICLOOM_TOKEN_MSG: "Leave empty for guest uploads (if enabled on server)",
  PICLOOM_PROFILE_ID: "Upload Profile ID",
  PICLOOM_PROFILE_ID_MSG: "Leave empty to use user or site default profile",
  PICLOOM_COLLECTION_IDS: "Default Collection IDs",
  PICLOOM_COLLECTION_IDS_MSG: "Optional comma-separated IDs (token uploads only)",
  PICLOOM_TAG_IDS: "Default Tag IDs",
  PICLOOM_TAG_IDS_MSG: "Optional comma-separated IDs (token uploads only)",
  PICLOOM_UPLOAD_PARAMS: "Upload Pipeline Params",
  PICLOOM_UPLOAD_PARAMS_MSG: "Optional JSON object, e.g. {\"quality\":85}",
  PICLOOM_URL_QUERY: "Output URL Query",
  PICLOOM_URL_QUERY_MSG: "Optional access parameters, e.g. w=1600&format=webp",
  PICLOOM_CHUNK_THRESHOLD: "Chunk Threshold (MiB)",
  PICLOOM_CHUNK_THRESHOLD_MSG: "Leave empty to follow server settings, or enter a positive number (e.g. 5)",
  PICLOOM_UPLOAD_FAILED: "Picloom Upload Failed",
  PICLOOM_MENU_SWITCH_PROFILE: "Switch Upload Profile",
  PICLOOM_MENU_TEST_CONNECTION: "Test Connection & Status",
  PICLOOM_NEED_SERVER_URL: "Please configure the Picloom Server URL in uploader settings first.",
  PICLOOM_SELECT_CONFIG_TITLE: "Select PicGo Uploader Config",
  PICLOOM_SELECT_CONFIG_MSG: "Found ${count} Picloom configs. Choose which config to inspect or update:",
  PICLOOM_CONFIG_BADGE_DEFAULT: "default",
  PICLOOM_CONFIG_UNCONFIGURED: "serverUrl not set",
  PICLOOM_TARGET_CONFIG_LINE: "PicGo Config: ${configName}",
  PICLOOM_FOLLOW_DEFAULT_WITH_NAME: "Follow Default Profile (current: ${name})",
  PICLOOM_FOLLOW_DEFAULT_UNSET: "Follow Default Profile (no default configured on server)",
  PICLOOM_SWITCH_DIALOG_TITLE: "Select Picloom Upload Profile",
  PICLOOM_SWITCH_FIELD_ALIAS: "Upload Profile",
  PICLOOM_SWITCH_TIPS_SUMMARY: "${available} of ${total} upload profiles available.",
  PICLOOM_SWITCH_TIPS_CURRENT_INVALID: "Warning: Current Profile ID (${profileId}) is unavailable or not found.",
  PICLOOM_SWITCH_SAVED_TITLE: "Picloom Profile Updated",
  PICLOOM_SWITCH_SAVED_DEFAULT: "Switched to follow the server default upload profile.",
  PICLOOM_SWITCH_SAVED_DEFAULT_FOR: "Config \"${configName}\" set to follow the server default upload profile.",
  PICLOOM_SWITCH_SAVED_PROFILE: "Switched to upload profile: ${name} (${id})",
  PICLOOM_SWITCH_SAVED_PROFILE_FOR: "Config \"${configName}\" switched to upload profile: ${name} (${id})",
  PICLOOM_NO_AVAILABLE_PROFILES: "No available upload profiles for the current credentials.",
  PICLOOM_TEST_TITLE: "Picloom Connection Status",
  PICLOOM_TEST_OK: "Connection succeeded. Current configuration is ready for uploads.",
  PICLOOM_TEST_WARN_NO_DEFAULT: "Connected, but no Profile ID is set and the server has no available default profile (DEFAULT_PROFILE_REQUIRED).",
  PICLOOM_TEST_WARN_PROFILE_UNAVAILABLE: "Connected, but configured Profile ID (${profileId}) is unavailable: ${reason}",
  PICLOOM_TEST_DETAIL_AUTH_TOKEN: "Auth: Upload Token",
  PICLOOM_TEST_DETAIL_AUTH_GUEST: "Auth: Guest (no token configured)",
  PICLOOM_TEST_DETAIL_ACTIVE_PROFILE: "Effective Profile: ${name} (${id}, max ${maxSize})",
  PICLOOM_TEST_DETAIL_CHUNK: "Chunked Upload: enabled above ${threshold} (${partSize} parts, concurrency ${concurrency})",
  PICLOOM_TEST_DETAIL_PROFILES: "Available Profiles: ${available} / ${total}",
  PICLOOM_BTN_OK: "OK",
  PICLOOM_BTN_CANCEL: "Cancel",
};

export type PicloomLocaleKey = keyof typeof zhCN;

function interpolate(template: string, args?: Record<string, string>): string {
  if (!args) return template;
  return template.replace(/\$\{(\w+)\}/g, (_match, key: string) => args[key] ?? "");
}

export function registerLocales(ctx: IPicGo): void {
  try {
    ctx.i18n?.addLocale("zh-CN", { ...zhCN });
    ctx.i18n?.addLocale("zh-TW", { ...zhCN });
    ctx.i18n?.addLocale("en", { ...en });
  } catch {
    // Ignore when running on older PicGo versions without i18n manager.
  }
}

export function t(
  ctx: IPicGo | undefined,
  key: PicloomLocaleKey,
  args?: Record<string, string>,
): string {
  try {
    const translated = ctx?.i18n?.translate(key, args);
    if (translated && translated !== key) return translated;
  } catch {
    // Fall through to built-in table.
  }
  const lang = String(ctx?.getConfig?.("settings.language") ?? "zh-CN");
  const table = lang.toLowerCase().startsWith("en") ? en : zhCN;
  return interpolate(table[key], args);
}
