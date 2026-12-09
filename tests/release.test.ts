import { describe, expect, test } from "bun:test";
import { formatReleaseNotes, resolveReleaseTag, selectPreviousTag } from "../scripts/release";

describe("release metadata and notes", () => {
  test("resolves release tag and selects previous SemVer tag", () => {
    expect(resolveReleaseTag("@picloom/picgo-plugin-picloom", "0.1.0")).toEqual({
      tag: "v0.1.0",
      title: "v0.1.0",
    });
    expect(selectPreviousTag("0.2.0", ["v0.1.0", "v0.1.2", "v0.2.0"])).toBe("v0.1.2");
    expect(selectPreviousTag("0.1.0", [])).toBeNull();
  });

  test("formats Keep-a-Changelog release notes with npm link", () => {
    const notes = formatReleaseNotes({
      repo: "llleixx/picgo-plugin-picloom",
      packageName: "@picloom/picgo-plugin-picloom",
      version: "0.1.0",
      tag: "v0.1.0",
      sha: "abcdef1234567890abcdef1234567890abcdef12",
      date: "2026-12-09",
      commits: [
        {
          sha: "abcdef1234567890abcdef1234567890abcdef12",
          subject: "feat: add PicGo uploader plugin for Picloom",
        },
      ],
    });
    expect(notes).toContain("### Added");
    expect(notes).toContain("Add PicGo uploader plugin for Picloom");
    expect(notes).toContain(
      "https://www.npmjs.com/package/@picloom/picgo-plugin-picloom/v/0.1.0",
    );
  });
});
