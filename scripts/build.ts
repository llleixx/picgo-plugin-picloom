import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const distDir = resolve(root, "dist");

await rm(distDir, { recursive: true, force: true });

const buildResult = await Bun.build({
  entrypoints: [resolve(root, "src/index.ts")],
  outdir: distDir,
  target: "node",
  format: "cjs",
  external: ["electron"],
  naming: "index.cjs",
  sourcemap: "none",
  minify: false,
});

if (!buildResult.success) {
  for (const log of buildResult.logs) {
    console.error(log);
  }
  process.exit(1);
}

// Ensure PicGo's `require("picgo-plugin-picloom")(ctx)` receives a direct function export.
const outFile = resolve(distDir, "index.cjs");
const req = createRequire(import.meta.url);
let exported = req(outFile);
if (typeof exported !== "function" && typeof exported?.default === "function") {
  const raw = await Bun.file(outFile).text();
  await Bun.write(
    outFile,
    `${raw}\nif (typeof module.exports !== "function" && typeof module.exports.default === "function") {\n  const fn = Object.assign(module.exports.default, module.exports);\n  Object.defineProperty(fn, "__esModule", { value: true });\n  module.exports = fn;\n}\n`,
  );
  delete req.cache[req.resolve(outFile)];
  exported = req(outFile);
}

if (typeof exported !== "function") {
  throw new Error(`Expected CJS entry ${outFile} to export a function, got ${typeof exported}`);
}

const tsc = Bun.spawnSync(["bun", "run", "--bun", "tsc", "-p", "tsconfig.build.json"], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});
if (tsc.exitCode !== 0) {
  process.exit(tsc.exitCode);
}
