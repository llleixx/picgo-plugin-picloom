import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PicGo } from "picgo";
import picloomPlugin, { UPLOADER_ID } from "../src/index";
import type { UploadDefaultsResponse, UploadProfileItem } from "../src/types";

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

interface MockServerState {
  thresholdBytes: number;
  partBytes: number;
  concurrency: number;
  profiles: UploadProfileItem[];
  defaults: UploadDefaultsResponse;
  singleUploads: Array<{
    auth: string | null;
    fields: Record<string, string>;
    fileName: string;
    fileType: string;
    bytes: Buffer;
  }>;
  sessions: Map<
    string,
    {
      id: string;
      uploadKey: string;
      auth: string | null;
      body: Record<string, unknown>;
      partSize: number;
      parts: Map<number, Buffer>;
      completed: boolean;
      cancelled: boolean;
    }
  >;
  failPartOnceIndex: number | null;
  failPartPermanentIndex: number | null;
}

describe("picgo-plugin-picloom integration with PicGo-Core", () => {
  let tempRoot = "";
  let serverUrl = "";
  let server: ReturnType<typeof Bun.serve>;
  let state: MockServerState;

  const resetState = () => {
    state = {
      thresholdBytes: 1024,
      partBytes: 400,
      concurrency: 2,
      profiles: [
        {
          id: "prof-default",
          name: "Blog Images",
          enabled: true,
          publicPrefix: "/i",
          maxUploadBytes: 10 * 1024 * 1024,
          allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
          available: true,
          reason: null,
        },
        {
          id: "prof-hd",
          name: "HD Archive",
          enabled: true,
          publicPrefix: "/hd",
          maxUploadBytes: 50 * 1024 * 1024,
          allowedMimeTypes: ["image/png", "image/jpeg"],
          available: true,
          reason: null,
        },
        {
          id: "prof-disabled",
          name: "Disabled Profile",
          enabled: false,
          publicPrefix: "/old",
          maxUploadBytes: 5 * 1024 * 1024,
          allowedMimeTypes: ["image/png"],
          available: false,
          reason: "Profile disabled",
        },
      ],
      defaults: {
        defaultProfileId: "prof-default",
        userDefaultProfileId: null,
        siteDefaultProfileId: "prof-default",
      },
      singleUploads: [],
      sessions: new Map(),
      failPartOnceIndex: null,
      failPartPermanentIndex: null,
    };
  };

  beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "picgo-picloom-test-"));
    resetState();

    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const url = new URL(req.url);
        const path = url.pathname;
        const method = req.method;

        if (path === "/api/client-settings" && method === "GET") {
          return Response.json({
            uploadConcurrency: 2,
            chunkedUpload: {
              thresholdBytes: state.thresholdBytes,
              partBytes: state.partBytes,
              concurrency: state.concurrency,
            },
            maxUploadBytes: 50 * 1024 * 1024,
          });
        }

        if (path === "/api/upload-profiles" && method === "GET") {
          const auth = req.headers.get("authorization");
          if (auth && auth !== "Bearer secret_token_123") {
            return Response.json(
              {
                error: {
                  code: "UNAUTHORIZED",
                  message: "Invalid upload token",
                  requestId: "req-auth-1",
                },
              },
              { status: 401 },
            );
          }
          return Response.json(state.profiles);
        }

        if (path === "/api/upload-defaults" && method === "GET") {
          return Response.json(state.defaults);
        }

        if (path === "/api/files" && method === "POST") {
          const auth = req.headers.get("authorization");
          const form = await req.formData();
          const fields: Record<string, string> = {};
          let uploadedFile: (Blob & { name?: string }) | null = null;
          for (const [k, v] of form.entries()) {
            if (typeof v === "string") {
              fields[k] = v;
            } else {
              uploadedFile = v as unknown as Blob & { name?: string };
            }
          }
          if (!uploadedFile) {
            return Response.json(
              {
                error: {
                  code: "INVALID_INPUT",
                  message: "Missing file field",
                  requestId: "req-single-err",
                },
              },
              { status: 400 },
            );
          }
          const fileName = uploadedFile.name ?? "upload.bin";
          const bytes = Buffer.from(await uploadedFile.arrayBuffer());
          state.singleUploads.push({
            auth,
            fields,
            fileName,
            fileType: uploadedFile.type,
            bytes,
          });
          return Response.json(
            {
              id: "file-single-1",
              url: `${serverUrl}/i/single-${fileName}`,
            },
            { status: 201 },
          );
        }

        if (path === "/api/uploads" && method === "POST") {
          const auth = req.headers.get("authorization");
          const body = (await req.json()) as Record<string, unknown>;
          if (body.params !== undefined && typeof body.params === "string") {
            return Response.json(
              {
                error: {
                  code: "INVALID_PARAMS",
                  message: "Expected object params in JSON body",
                  requestId: "req-params-err",
                },
              },
              { status: 400 },
            );
          }
          const id = `00000000-0000-4000-8000-${String(state.sessions.size + 1).padStart(12, "0")}`;
          const uploadKey = `ukey_secret_${state.sessions.size + 1}`;
          state.sessions.set(id, {
            id,
            uploadKey,
            auth,
            body,
            partSize: state.partBytes,
            parts: new Map(),
            completed: false,
            cancelled: false,
          });
          return Response.json(
            {
              id,
              uploadKey,
              partSize: state.partBytes,
              expiresAt: Date.now() + 3600_000,
            },
            { status: 201 },
          );
        }

        const chunkMatch = path.match(
          /^\/api\/uploads\/([a-f0-9-]{36})(?:\/(complete|parts\/(\d+)))?$/,
        );
        if (chunkMatch) {
          const sessionId = chunkMatch[1]!;
          const action = chunkMatch[2];
          const partIdxStr = chunkMatch[3];
          const session = state.sessions.get(sessionId);
          const key = req.headers.get("x-upload-key");

          if (!session || key !== session.uploadKey) {
            return Response.json(
              {
                error: {
                  code: "NOT_FOUND",
                  message: "Upload session not found",
                  requestId: "req-chunk-404",
                },
              },
              { status: 404 },
            );
          }

          if (partIdxStr !== undefined && method === "PUT") {
            const index = Number(partIdxStr);
            if (state.failPartOnceIndex === index) {
              state.failPartOnceIndex = null;
              return Response.json(
                {
                  error: {
                    code: "BUSY",
                    message: "Too many in-flight parts",
                    requestId: "req-busy-503",
                  },
                },
                { status: 503 },
              );
            }
            if (state.failPartPermanentIndex === index) {
              return Response.json(
                {
                  error: {
                    code: "TOO_LARGE",
                    message: "Upload exceeds size limit",
                    requestId: "req-413",
                  },
                },
                { status: 413 },
              );
            }
            const buf = Buffer.from(await req.arrayBuffer());
            session.parts.set(index, buf);
            return Response.json({ ok: true });
          }

          if (action === "complete" && method === "POST") {
            session.completed = true;
            const name = typeof session.body.name === "string" ? session.body.name : "chunked.png";
            return Response.json({
              id: "file-chunked-1",
              url: `${serverUrl}/hd/chunked-${name}`,
            });
          }

          if (!action && method === "DELETE") {
            session.cancelled = true;
            return Response.json({ ok: true });
          }
        }

        return Response.json(
          { error: { code: "NOT_FOUND", message: "Not found", requestId: "req-404" } },
          { status: 404 },
        );
      },
    });

    serverUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    server?.stop(true);
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    resetState();
  });

  async function createPicGoInstance(picloomConfig: Record<string, unknown>): Promise<PicGo> {
    const dir = await mkdtemp(join(tempRoot, "ctx-"));
    const configPath = join(dir, "config.json");
    const ctx = new PicGo(configPath);
    ctx.setConfig({ silent: true, debug: true });
    ctx.pluginLoader.registerPlugin("picgo-plugin-picloom", picloomPlugin);
    ctx.uploaderConfig.createOrUpdate(UPLOADER_ID, "Default", picloomConfig);
    ctx.uploaderConfig.use(UPLOADER_ID, "Default");
    return ctx;
  }

  test("uploads small image via single multipart POST /api/files with organization, params, and urlQuery", async () => {
    const imgPath = join(tempRoot, "small.png");
    await writeFile(imgPath, TINY_PNG);

    const ctx = await createPicGoInstance({
      serverUrl: `${serverUrl}/`,
      token: "Bearer secret_token_123",
      profileId: "prof-default",
      collectionIds: "col-a, col-b",
      tagIds: "tag-x",
      uploadParams: '{"quality":85,"stripMetadata":true}',
      urlQuery: "?w=1200&format=webp",
    });

    const result = await ctx.upload([imgPath]);
    expect(Array.isArray(result)).toBe(true);
    const items = result as Array<{ imgUrl?: string; originImgUrl?: string }>;
    expect(items).toHaveLength(1);
    expect(items[0]?.originImgUrl).toBe(`${serverUrl}/i/single-small.png`);
    expect(items[0]?.imgUrl).toBe(`${serverUrl}/i/single-small.png?w=1200&format=webp`);

    expect(state.singleUploads).toHaveLength(1);
    const recorded = state.singleUploads[0]!;
    expect(recorded.auth).toBe("Bearer secret_token_123");
    expect(recorded.fileName).toBe("small.png");
    expect(recorded.bytes.equals(TINY_PNG)).toBe(true);
    expect(recorded.fields.profileId).toBe("prof-default");
    expect(JSON.parse(recorded.fields.organization!)).toEqual({
      tagIds: ["tag-x"],
      collectionIds: ["col-a", "col-b"],
    });
    expect(JSON.parse(recorded.fields.params!)).toEqual({
      quality: 85,
      stripMetadata: true,
    });
  });

  test("automatically switches to chunked upload above server threshold and retries transient 503 BUSY", async () => {
    // Make a valid PNG payload larger than thresholdBytes (1024 B): 1350 B => 4 parts (400, 400, 400, 150)
    const padding = Buffer.alloc(1350 - TINY_PNG.byteLength, 0xab);
    const largeBuffer = Buffer.concat([TINY_PNG, padding]);
    const largePath = join(tempRoot, "large.png");
    await writeFile(largePath, largeBuffer);

    state.failPartOnceIndex = 1;

    const ctx = await createPicGoInstance({
      serverUrl,
      token: "secret_token_123",
      profileId: "prof-hd",
      tagIds: "tag-hd",
      uploadParams: '{"sharpen":1}',
    });

    const progressEvents: Array<{
      current: number;
      total: number;
      partsCompleted: number;
      totalParts: number;
    }> = [];
    ctx.on("fileUploadProgress", (ev) => {
      progressEvents.push(ev);
    });

    const result = await ctx.upload([largePath]);
    expect(Array.isArray(result)).toBe(true);
    const items = result as Array<{ imgUrl?: string }>;
    expect(items[0]?.imgUrl).toBe(`${serverUrl}/hd/chunked-large.png`);

    expect(state.singleUploads).toHaveLength(0);
    expect(state.sessions.size).toBe(1);

    const session = [...state.sessions.values()][0]!;
    expect(session.auth).toBe("Bearer secret_token_123");
    expect(session.completed).toBe(true);
    expect(session.cancelled).toBe(false);
    expect(session.body).toEqual({
      size: 1350,
      name: "large.png",
      profileId: "prof-hd",
      organization: { tagIds: ["tag-hd"], collectionIds: [] },
      params: { sharpen: 1 },
    });

    expect(session.parts.size).toBe(4);
    const reassembled = Buffer.concat([
      session.parts.get(0)!,
      session.parts.get(1)!,
      session.parts.get(2)!,
      session.parts.get(3)!,
    ]);
    expect(reassembled.equals(largeBuffer)).toBe(true);

    const lastProgress = progressEvents[progressEvents.length - 1];
    expect(lastProgress?.partsCompleted).toBe(4);
    expect(lastProgress?.totalParts).toBe(4);
    expect(lastProgress?.current).toBe(1350);
  });

  test("cancels chunked upload session on non-retryable part failure and does not leak credentials", async () => {
    const largeBuffer = Buffer.concat([TINY_PNG, Buffer.alloc(1200, 0xcd)]);
    const largePath = join(tempRoot, "too-big.png");
    await writeFile(largePath, largeBuffer);

    state.failPartPermanentIndex = 2;

    const ctx = await createPicGoInstance({
      serverUrl,
      token: "secret_token_123",
    });

    const notifications: Array<{ title: string; body: string }> = [];
    const failedErrors: unknown[] = [];
    ctx.on("notification", (n) => notifications.push(n));
    ctx.on("failed", (e) => failedErrors.push(e));

    let caughtError: Error | null = null;
    try {
      await ctx.upload([largePath]);
    } catch (err) {
      caughtError = err as Error;
    }

    expect(caughtError).not.toBeNull();
    expect(caughtError?.message).toContain("[TOO_LARGE]");
    expect(caughtError?.message).not.toContain("secret_token_123");
    expect(caughtError?.message).not.toContain("ukey_secret_");

    const session = [...state.sessions.values()][0]!;
    expect(session.cancelled).toBe(true);
    expect(session.completed).toBe(false);
    // Do not emit manual "notification" on throw because PicGo Desktop's Uploader catch already shows one.
    expect(notifications).toHaveLength(0);
    expect(failedErrors).toHaveLength(1);
  });

  test("guiMenu switches active upload profile and tests connection status", async () => {
    const ctx = await createPicGoInstance({
      serverUrl,
      token: "secret_token_123",
      profileId: "prof-disabled",
    });

    const plugin = ctx.pluginLoader.getPlugin("picgo-plugin-picloom")!;
    const menus = plugin.guiMenu!(ctx);
    expect(menus).toHaveLength(2);

    let capturedButtons: string[] = [];
    let capturedDetail = "";
    const toasts: Array<{ title: string; body: string }> = [];
    const boxes: Array<{ title: string; message: string; type?: string }> = [];

    // 1. Switch profile via native showMessageBox (choices: [0] default, [1] prof-default, [2] prof-hd, [3] Cancel)
    await menus[0]!.handle(ctx, {
      showNotification: (n: { title: string; body: string }) => toasts.push(n),
      showMessageBox: async (b: {
        title: string;
        message: string;
        detail?: string;
        buttons?: string[];
        cancelId?: number;
        type?: string;
      }) => {
        capturedButtons = b.buttons ?? [];
        capturedDetail = b.detail ?? "";
        expect(b.cancelId).toBe(3);
        return { result: 2 };
      },
    });

    expect(capturedDetail).toContain("prof-disabled");
    expect(capturedButtons).toHaveLength(4);
    expect(capturedButtons[2]).toContain("HD Archive");
    expect(ctx.getConfig<Record<string, unknown>>("picBed.picloom")?.profileId).toBe("prof-hd");
    expect(ctx.uploaderConfig.getActiveConfig("picloom")?.profileId).toBe("prof-hd");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.body).toContain("HD Archive");

    // 2. Test connection with valid prof-hd
    await menus[1]!.handle(ctx, {
      showMessageBox: async (b: { title: string; message: string; type?: string }) => {
        boxes.push(b);
        return { result: 0 };
      },
    });
    expect(boxes).toHaveLength(1);
    expect(boxes[0]?.type).toBe("info");
    expect(boxes[0]?.message).toContain("Default");
    expect(boxes[0]?.message).toContain("HD Archive");
  });

  test("guiMenu supports choosing a specific non-default PicGo config without hijacking defaultId or picBed.current", async () => {
    const ctx = await createPicGoInstance({
      serverUrl,
      token: "secret_token_123",
      profileId: "prof-default",
    });

    // Add a second config ("Backup") while keeping "Default" active, and switch active uploader to "smms"
    ctx.uploaderConfig.createOrUpdate(UPLOADER_ID, "Backup", {
      serverUrl,
      token: "secret_token_123",
      profileId: "",
    });
    ctx.uploaderConfig.use(UPLOADER_ID, "Default");
    ctx.saveConfig({ "picBed.current": "smms", "picBed.uploader": "smms" });

    const plugin = ctx.pluginLoader.getPlugin("picgo-plugin-picloom")!;
    const menus = plugin.guiMenu!(ctx);

    let step = 0;
    const dialogCalls: Array<{ title: string; message: string; buttons?: string[] }> = [];

    // Step 1: Select "Backup" (index 1) in Switch Upload Profile -> Step 2: Select "prof-hd" (index 2)
    await menus[0]!.handle(ctx, {
      showNotification: () => {},
      showMessageBox: async (b: { title: string; message: string; buttons?: string[] }) => {
        dialogCalls.push(b);
        step += 1;
        if (step === 1) {
          // Choosing among ["Default", "Backup", "Cancel"]
          return { result: 1 };
        }
        // Choosing among ["Follow Default", "Blog Images", "HD Archive", "Cancel"]
        return { result: 2 };
      },
    });

    expect(dialogCalls).toHaveLength(2);
    expect(dialogCalls[0]?.buttons).toHaveLength(3);
    expect(dialogCalls[0]?.buttons?.[0]).toContain("Default");
    expect(dialogCalls[0]?.buttons?.[1]).toContain("Backup");

    // Verify "Backup" was updated to prof-hd while "Default" stayed active and picBed.current stayed "smms"
    const allConfigs = ctx.uploaderConfig.getConfigList(UPLOADER_ID);
    const defaultCfg = allConfigs.find((c) => c._configName === "Default")!;
    const backupCfg = allConfigs.find((c) => c._configName === "Backup")!;
    expect(defaultCfg.profileId).toBe("prof-default");
    expect(backupCfg.profileId).toBe("prof-hd");
    expect(ctx.uploaderConfig.getActiveConfig(UPLOADER_ID)?._configName).toBe("Default");
    expect(ctx.getConfig<Record<string, unknown>>("picBed.picloom")?.profileId).toBe(
      "prof-default",
    );
    expect(ctx.getConfig<string>("picBed.current")).toBe("smms");

    // Test Connection on "Backup" (step 1: pick index 1 -> step 2: inspect status box)
    step = 0;
    let statusMessage = "";
    await menus[1]!.handle(ctx, {
      showMessageBox: async (b: { message: string }) => {
        step += 1;
        if (step === 1) return { result: 1 };
        statusMessage = b.message;
        return { result: 0 };
      },
    });
    expect(statusMessage).toContain("Backup");
    expect(statusMessage).toContain("HD Archive");
  });

  test("compiled CJS bundle loads cleanly as @picloom/picgo-plugin-picloom through PicGo disk PluginLoader.load()", async () => {
    const projectRoot = resolve(import.meta.dir, "..");
    const baseDir = await mkdtemp(join(tempRoot, "loader-"));
    const scopeDir = join(baseDir, "node_modules", "@picloom");
    await mkdir(scopeDir, { recursive: true });
    await writeFile(
      join(baseDir, "package.json"),
      JSON.stringify({
        name: "picgo-plugins",
        dependencies: {
          "@picloom/picgo-plugin-picloom": "0.1.0",
        },
      }),
    );
    await symlink(projectRoot, join(scopeDir, "picgo-plugin-picloom"), "dir");

    const ctx = new PicGo(join(baseDir, "config.json"));
    ctx.setConfig({ silent: true });
    expect(ctx.pluginLoader.hasPlugin("@picloom/picgo-plugin-picloom")).toBe(true);
    expect(ctx.helper.uploader.get("picloom")?.name).toBe("Picloom");
  });

  test("compiled CJS bundle executes single and chunked uploads under Node.js runtime", async () => {
    const projectRoot = resolve(import.meta.dir, "..");
    const nodeBaseDir = await mkdtemp(join(tempRoot, "node-rt-"));
    const smallPath = join(nodeBaseDir, "node-small.png");
    const largePath = join(nodeBaseDir, "node-large.png");
    await writeFile(smallPath, TINY_PNG);
    await writeFile(largePath, Buffer.concat([TINY_PNG, Buffer.alloc(1200, 0xef)]));

    const scriptPath = join(nodeBaseDir, "run.cjs");
    await writeFile(
      scriptPath,
      [
        'const assert = require("node:assert/strict");',
        'const path = require("node:path");',
        `const { PicGo } = require(${JSON.stringify(join(projectRoot, "node_modules/picgo"))});`,
        `const plugin = require(${JSON.stringify(join(projectRoot, "dist/index.cjs"))});`,
        "(async () => {",
        '  assert.equal(typeof plugin, "function");',
        `  const ctx = new PicGo(path.join(${JSON.stringify(nodeBaseDir)}, "config.json"));`,
        "  ctx.setConfig({ silent: true, debug: true });",
        '  ctx.pluginLoader.registerPlugin("picgo-plugin-picloom", plugin);',
        '  ctx.uploaderConfig.createOrUpdate("picloom", "Default", {',
        `    serverUrl: ${JSON.stringify(serverUrl)},`,
        '    token: "secret_token_123",',
        '    profileId: "prof-hd",',
        '    urlQuery: "rt=node"',
        "  });",
        '  ctx.uploaderConfig.use("picloom", "Default");',
        `  const out = await ctx.upload([${JSON.stringify(smallPath)}, ${JSON.stringify(largePath)}]);`,
        "  assert.equal(Array.isArray(out), true);",
        "  assert.equal(out.length, 2);",
        "  console.log(JSON.stringify(out.map((i) => i.imgUrl)));",
        "  process.exit(0);",
        "})().catch((e) => { console.error(e); process.exit(1); });",
      ].join("\n"),
    );

    const proc = Bun.spawn(["node", scriptPath], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) {
      throw new Error(`Node runtime test failed (${code}): ${stderr}\n${stdout}`);
    }
    const urls = JSON.parse(stdout.trim()) as string[];
    expect(urls).toEqual([
      `${serverUrl}/i/single-node-small.png?rt=node`,
      `${serverUrl}/hd/chunked-node-large.png?rt=node`,
    ]);
    expect(state.singleUploads).toHaveLength(1);
    expect(state.sessions.size).toBe(1);
  });
});
