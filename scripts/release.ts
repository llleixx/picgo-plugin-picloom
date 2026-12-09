import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";

const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const commitHeaderPattern = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/;

type ChangelogCategory =
  | "Added"
  | "Changed"
  | "Deprecated"
  | "Removed"
  | "Fixed"
  | "Security";

const categoryOrder: ChangelogCategory[] = [
  "Added",
  "Changed",
  "Deprecated",
  "Removed",
  "Fixed",
  "Security",
];

export interface CommitRecord {
  sha: string;
  subject: string;
  body?: string;
}

function capitalizeSummary(text: string): string {
  const trimmed = text.trim();
  return /^[a-z](?![A-Z])/.test(trimmed)
    ? `${trimmed[0]!.toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

function commitLink(repo: string, sha: string): string {
  return `[${sha.slice(0, 7)}](https://github.com/${repo}/commit/${sha})`;
}

function classifyCommit(
  type: string,
  scope: string | undefined,
  isBreaking: boolean,
): ChangelogCategory | null {
  if (type === "security" || (type === "fix" && scope === "security")) {
    return "Security";
  }
  if (isBreaking) return "Changed";
  if (
    scope &&
    ["ci", "test", "tests", "docs", "release", "dev", "lint", "build"].includes(scope)
  ) {
    return null;
  }
  switch (type) {
    case "feat":
      return "Added";
    case "perf":
    case "style":
      return "Changed";
    case "deprecate":
      return "Deprecated";
    case "remove":
      return "Removed";
    case "fix":
      return "Fixed";
    default:
      return null;
  }
}

export function compareSemver(a: string, b: string): number {
  assert.ok(semverPattern.test(a) && semverPattern.test(b), "Invalid SemVer");
  const left = a.split(".").map((part) => BigInt(part));
  const right = b.split(".").map((part) => BigInt(part));
  for (let i = 0; i < 3; i++) {
    const lv = left[i]!;
    const rv = right[i]!;
    if (lv !== rv) return lv > rv ? 1 : -1;
  }
  return 0;
}

export function resolveReleaseTag(name: string, version: string) {
  assert.equal(name, "@picloom/picgo-plugin-picloom", `Unexpected package name: ${name}`);
  assert.ok(semverPattern.test(version), `Expected X.Y.Z SemVer, got ${version}`);
  return {
    tag: `v${version}`,
    title: `v${version}`,
  };
}

export function selectPreviousTag(version: string, tags: string[]): string | null {
  let bestVersion: string | null = null;
  for (const tag of tags) {
    if (!tag.startsWith("v")) continue;
    const candidate = tag.slice(1);
    if (!semverPattern.test(candidate)) continue;
    if (compareSemver(candidate, version) >= 0) continue;
    if (!bestVersion || compareSemver(candidate, bestVersion) > 0) {
      bestVersion = candidate;
    }
  }
  return bestVersion ? `v${bestVersion}` : null;
}

export function parseGitLog(raw: string): CommitRecord[] {
  if (!raw) return [];
  const commits: CommitRecord[] = [];
  for (const entry of raw.split("\0")) {
    const trimmed = entry.replace(/^\n+/, "");
    if (!trimmed) continue;
    const parts = trimmed.split("\x1f");
    const sha = parts[0]?.trim();
    const subject = parts[1]?.trim();
    const body = parts[2]?.trim() ?? "";
    if (sha && subject) {
      commits.push({ sha, subject, body });
    }
  }
  return commits;
}

export function formatReleaseNotes(input: {
  repo: string;
  packageName: string;
  version: string;
  tag: string;
  sha: string;
  date?: string | null;
  previousTag?: string | null;
  commits?: CommitRecord[];
}): string {
  const buckets = new Map<ChangelogCategory, string[]>(
    categoryOrder.map((c) => [c, []]),
  );
  const breakingItems: string[] = [];
  const refactorFallback: string[] = [];

  for (const commit of [...(input.commits ?? [])].reverse()) {
    const match = commitHeaderPattern.exec(commit.subject);
    const bodyBreaking = /^BREAKING[ -]CHANGE:\s*(.+)$/m.exec(
      commit.body ?? "",
    )?.[1];
    if (!match) {
      if (bodyBreaking) {
        breakingItems.push(
          `- **Breaking:** ${capitalizeSummary(commit.subject)} — ${bodyBreaking.trim()} (${commitLink(input.repo, commit.sha)})`,
        );
      }
      continue;
    }
    const type = match[1]!;
    const scope = match[2];
    const bang = match[3];
    const summary = match[4]!;
    const isBreaking = Boolean(bang || bodyBreaking);
    if (!isBreaking && type === "chore" && summary.startsWith("bump ")) continue;

    const note =
      bodyBreaking && bodyBreaking.trim() !== summary.trim()
        ? ` — ${bodyBreaking.trim()}`
        : "";
    const breakingPrefix = isBreaking ? "**Breaking:** " : "";
    const line = `- ${breakingPrefix}${capitalizeSummary(summary)}${note} (${commitLink(input.repo, commit.sha)})`;
    const category = classifyCommit(type, scope, isBreaking);
    if (category) {
      if (isBreaking && category === "Changed") breakingItems.push(line);
      else buckets.get(category)!.push(line);
    } else if (type === "refactor") {
      refactorFallback.push(line);
    }
  }
  if (breakingItems.length) {
    buckets.set("Changed", [...breakingItems, ...buckets.get("Changed")!]);
  }
  const hasPrimary = categoryOrder.some((c) => buckets.get(c)!.length > 0);
  if (!hasPrimary && refactorFallback.length) {
    buckets.set("Changed", refactorFallback);
  }

  const versionLabel = input.previousTag
    ? `[${input.version}](https://github.com/${input.repo}/compare/${input.previousTag}...${input.tag})`
    : `[${input.version}](https://github.com/${input.repo}/releases/tag/${input.tag})`;
  const dateSuffix = input.date ? ` - ${input.date}` : "";

  const sections: string[] = [`## ${versionLabel}${dateSuffix}`];
  for (const category of categoryOrder) {
    const lines = buckets.get(category)!;
    if (lines.length) {
      sections.push(`### ${category}\n\n${lines.join("\n")}`);
    }
  }
  sections.push(
    [
      "### Package",
      "",
      `- npm: [\`${input.packageName}@${input.version}\`](https://www.npmjs.com/package/${input.packageName}/v/${encodeURIComponent(input.version)})`,
      `- Commit: ${commitLink(input.repo, input.sha)}`,
    ].join("\n"),
  );
  if (input.previousTag) {
    sections.push(
      `**Full Changelog**: https://github.com/${input.repo}/compare/${input.previousTag}...${input.tag}`,
    );
  }
  return `${sections.join("\n\n")}\n`;
}

async function run(cmd: string[]) {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  assert.equal(code, 0, `${cmd[0]} ${cmd[1] ?? ""} failed: ${err}`);
  return out.trim();
}

async function tryRun(cmd: string[]) {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);
  return code === 0 ? out : null;
}

async function loadPackage() {
  const root = resolve(import.meta.dir, "..");
  const pkg = (await Bun.file(resolve(root, "package.json")).json()) as {
    name: string;
    version: string;
  };
  return { pkg, ...resolveReleaseTag(pkg.name, pkg.version) };
}

async function prepare() {
  const { tag } = await loadPackage();
  const existingTag = await tryRun([
    "git",
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/tags/${tag}`,
  ]);
  assert.equal(existingTag, null, `Git tag already exists: ${tag}`);
  const sha = await run(["git", "rev-parse", "HEAD"]);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `sha=${sha}\ntag=${tag}\n`);
  }
  console.log(`Prepared ${tag} at ${sha}`);
}

async function finalize(expectedSha: string, assetPaths: string[] = []) {
  assert.ok(
    /^[0-9a-f]{40}$/i.test(expectedSha),
    `Invalid commit SHA: ${expectedSha}`,
  );
  const headSha = await run(["git", "rev-parse", "HEAD"]);
  assert.equal(
    headSha.toLowerCase(),
    expectedSha.toLowerCase(),
    "Checked out commit differs from published commit",
  );
  const { pkg, tag, title } = await loadPackage();
  const repo = JSON.parse(
    await run(["gh", "repo", "view", "--json", "nameWithOwner"]),
  ).nameWithOwner as string;

  const releases = JSON.parse(
    await run([
      "gh",
      "api",
      "--paginate",
      "--slurp",
      `repos/${repo}/releases?per_page=100`,
    ]),
  ).flat() as Array<{ tag_name: string; body?: string }>;
  const existing = releases.find((r) => r.tag_name === tag);
  if (existing) {
    assert.ok(
      existing.body?.includes(`/commit/${headSha}`),
      `Release ${tag} already exists for a different commit`,
    );
    console.log(`Release ${tag} already exists`);
    return;
  }

  const commitDate = (
    await tryRun(["git", "show", "-s", "--format=%cs", headSha])
  )?.trim();

  const rawTags = await run(["git", "tag", "-l", "v*"]);
  const tagList = rawTags ? rawTags.split("\n").map((s) => s.trim()) : [];
  let previousTag = selectPreviousTag(pkg.version, tagList);
  let commits: CommitRecord[] = [];

  if (previousTag) {
    const rawLog = await tryRun([
      "git",
      "log",
      "-z",
      "--no-merges",
      "--format=%H%x1f%s%x1f%b",
      `${previousTag}..${headSha}`,
    ]);
    if (rawLog !== null) commits = parseGitLog(rawLog);
    else previousTag = null;
  } else {
    const rawLog = await tryRun([
      "git",
      "log",
      "-z",
      "--no-merges",
      "--format=%H%x1f%s%x1f%b",
      headSha,
    ]);
    if (rawLog !== null) commits = parseGitLog(rawLog);
  }

  const notes = formatReleaseNotes({
    repo,
    packageName: pkg.name,
    version: pkg.version,
    tag,
    sha: headSha,
    date: commitDate || null,
    previousTag,
    commits,
  });

  await run([
    "gh",
    "release",
    "create",
    tag,
    "--target",
    headSha,
    "--title",
    title,
    "--notes",
    notes,
    "--latest",
    ...assetPaths,
  ]);
  console.log(`Published GitHub Release ${tag}`);
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === "prepare") {
    await prepare();
  } else if (mode === "finalize") {
    const sha = process.argv[3];
    assert.ok(sha, "Commit SHA argument is required");
    await finalize(sha, process.argv.slice(4));
  } else {
    throw new Error("Expected prepare or finalize");
  }
}
