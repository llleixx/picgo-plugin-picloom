# @picloom/picgo-plugin-picloom

[English](README.md) · **简体中文**

面向 [Picloom](https://github.com/llleixx/picloom) 的 [PicGo](https://github.com/Molunerfinn/PicGo) 与 [PicGo-Core](https://github.com/PicGo/PicGo-Core) 图床上传插件，支持自动分片上传、切换上传配置、初始标签／集合归类及处理链参数。

## 安装

- **PicGo 桌面端**：打开 **插件设置**，搜索 `picloom` 安装 `@picloom/picgo-plugin-picloom`（本地构建可通过「导入本地插件」加载目录）。
- **PicGo CLI**：

```sh
picgo install @picloom/picgo-plugin-picloom
```

- **免 Node.js 手动安装**：从 [GitHub Releases](https://github.com/llleixx/picgo-plugin-picloom/releases) 下载 `picgo-plugin-picloom-<版本>.zip`，将解压出的 `picgo-plugin-picloom` 目录放到 `<PicGo 数据目录>/node_modules/@picloom/picgo-plugin-picloom`（Windows 为 `%APPDATA%\picgo\node_modules\@picloom\picgo-plugin-picloom`），在 `<PicGo 数据目录>/package.json` 的 `"dependencies"` 中加入 `"@picloom/picgo-plugin-picloom": "^<版本>"` 后重启 PicGo。

## 配置

在 PicGo **图床设置 → Picloom**（或执行 `picgo set uploader picloom`）填写以下配置并设为默认图床：

| 配置项 | 键名 | 必填 | 说明 |
| --- | --- | --- | --- |
| 站点地址 | `serverUrl` | 是 | Picloom 站点根地址，如 `https://pic.example.com`（不含 `/api`）。 |
| 上传令牌 | `token` | 否 | 在 Picloom **图库 → 上传令牌** 创建的令牌（带不带 `Bearer ` 前缀均可）；仅在站点开启游客上传时可留空。 |
| 上传配置 ID | `profileId` | 否 | 目标上传配置 ID；留空时按服务端用户默认或站点默认上传配置解析。 |
| 默认集合 ID | `collectionIds` | 否 | 多个集合 ID 用逗号分隔，上传时自动归入对应集合（仅令牌上传有效）。 |
| 默认标签 ID | `tagIds` | 否 | 多个标签 ID 用逗号分隔，上传时自动添加对应标签（仅令牌上传有效）。 |
| 上传处理参数 | `uploadParams` | 否 | 标量 JSON 对象（如 `{"quality":85}`），作为 `params` 传入；仅对上传处理链已勾选开放的参数生效。 |
| 返回链接查询参数 | `urlQuery` | 否 | 自动附加到返回图片 URL 末尾的访问处理参数，如 `w=1600&format=webp`。 |
| 分片触发阈值 (MiB) | `chunkThresholdMb` | 否 | 正数（单位 MiB）。留空自动跟随站点 `/api/client-settings` 的 `chunkedUpload.thresholdBytes`；反向代理请求体限制更严时可填更小值。 |

### 切换上传配置与连接检测

- **PicGo 桌面端**：在 **插件设置** 中点击 `picloom` 右侧齿轮菜单（当存在多份 Picloom 图床配置时，会先提示选择目标配置）：
  - **切换上传配置**：按所选配置的站点地址与凭证拉取可用上传配置与默认项，仅更新该配置的 `profileId`。
  - **测试连接与配额状态**：检查所选配置的站点连通性、令牌权限、当前生效上传配置及分片参数。
- **PicGo CLI**：

```sh
picgo picloom profiles
picgo picloom profiles --use <PROFILE_ID>
picgo picloom profiles --config <CONFIG_NAME> --use <PROFILE_ID>
picgo picloom profiles --use default
```

## 上传行为

- 文件大小不超过分片阈值时，使用单请求 `POST /api/files` 上传。
- 超过阈值时自动创建 `/api/uploads` 会话并发上传分片，对临时网络波动或 `503` 自动退避重试；遇到不可恢复错误时自动调用 `DELETE /api/uploads/:id` 释放服务端暂存空间。
- 通过 `ctx.request` 发送请求，自动继承 PicGo 中配置的 `picBed.proxy` 代理。

## 开发与验证

需安装 Bun 1.4.5+ 与 Node.js 18+：

```sh
bun install --frozen-lockfile
bun run typecheck
bun run build
bun run test
```
