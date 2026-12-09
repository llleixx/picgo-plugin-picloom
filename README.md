# @picloom/picgo-plugin-picloom

**English** · [简体中文](README.zh-CN.md)

[PicGo](https://github.com/Molunerfinn/PicGo) and [PicGo-Core](https://github.com/PicGo/PicGo-Core) uploader plugin for [Picloom](https://github.com/llleixx/picloom). Supports automatic chunked uploads, upload profile switching, initial tag/collection organization, and pipeline parameters.

## Install

- **PicGo Desktop**: Open **Plugin Settings**, search `picloom`, and install `@picloom/picgo-plugin-picloom` (or use **Import Local Plugin** for local builds).
- **PicGo CLI**:

```sh
picgo install @picloom/picgo-plugin-picloom
```

- **Manual install (without Node.js)**: Download `picgo-plugin-picloom-<version>.zip` from [GitHub Releases](https://github.com/llleixx/picgo-plugin-picloom/releases), extract the `picgo-plugin-picloom` folder to `<PicGo Data Dir>/node_modules/@picloom/picgo-plugin-picloom` (on Windows: `%APPDATA%\picgo\node_modules\@picloom\picgo-plugin-picloom`), add `"@picloom/picgo-plugin-picloom": "^<version>"` under `"dependencies"` in `<PicGo Data Dir>/package.json`, and restart PicGo.

## Configure

In PicGo **PicBed Settings → Picloom** (or `picgo set uploader picloom`), fill in the fields below and set Picloom as the default uploader:

| Field | Key | Required | Description |
| --- | --- | --- | --- |
| Server URL | `serverUrl` | Yes | Base URL of your Picloom instance, e.g. `https://pic.example.com` (without `/api`). |
| Upload Token | `token` | No | Token created in Picloom **Gallery → Upload Tokens** (`Bearer ` prefix is optional). Leave empty only when guest upload is enabled on the server. |
| Upload Profile ID | `profileId` | No | Target upload profile ID. Leave empty to use the user or site default upload profile. |
| Default Collection IDs | `collectionIds` | No | Comma-separated collection IDs applied on upload. Requires an upload token. |
| Default Tag IDs | `tagIds` | No | Comma-separated tag IDs applied on upload. Requires an upload token. |
| Upload Pipeline Params | `uploadParams` | No | JSON object with scalar values passed as `params`, e.g. `{"quality":85}`. Only parameters enabled on the upload pipeline take effect. |
| Output URL Query | `urlQuery` | No | Query string appended to the returned image URL for access-pipeline parameters, e.g. `w=1600&format=webp`. |
| Chunk Threshold (MiB) | `chunkThresholdMb` | No | Positive number in MiB. Leave empty to follow `/api/client-settings` (`chunkedUpload.thresholdBytes`) automatically; set a smaller value when a reverse proxy enforces a stricter request body limit. |

### Switch upload profiles and test connection

- **PicGo Desktop**: In **Plugin Settings**, open the gear menu on `picloom` (if multiple Picloom configs exist, choose the target config first):
  - **Switch Upload Profile**: Fetches available profiles and server defaults for that config's server and token, and updates its `profileId`.
  - **Test Connection & Status**: Verifies server reachability, token permissions, effective upload profile, and chunked upload limits for that config.
- **PicGo CLI**:

```sh
picgo picloom profiles
picgo picloom profiles --use <PROFILE_ID>
picgo picloom profiles --config <CONFIG_NAME> --use <PROFILE_ID>
picgo picloom profiles --use default
```

## Upload behavior

- Images within the effective chunk threshold upload in a single `POST /api/files` request.
- Larger images create a `/api/uploads` session, upload parts concurrently with automatic retry on transient network or `503` errors, and cancel the staging session (`DELETE /api/uploads/:id`) if an unrecoverable error occurs.
- Proxy settings configured in PicGo (`picBed.proxy`) apply automatically through `ctx.request`.

## Development

Requires Bun 1.4.5+ and Node.js 18+:

```sh
bun install --frozen-lockfile
bun run typecheck
bun run build
bun run test
```
