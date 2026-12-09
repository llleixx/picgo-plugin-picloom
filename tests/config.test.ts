import { describe, expect, test } from "bun:test";
import {
  applyUrlQuery,
  normalizeServerUrl,
  normalizeToken,
  normalizeUrlQuery,
  parseChunkThresholdBytes,
  parseCsvIds,
  parseUploadParamsField,
  resolvePicloomConfig,
} from "../src/config";

describe("config normalization and validation", () => {
  test("normalizes valid serverUrl and strips trailing slashes", () => {
    expect(normalizeServerUrl("  https://pic.example.com/// ")).toBe("https://pic.example.com");
    expect(normalizeServerUrl("http://127.0.0.1:38177/subpath/")).toBe(
      "http://127.0.0.1:38177/subpath",
    );
  });

  test("rejects invalid serverUrl values and accidental /api suffixes", () => {
    expect(() => normalizeServerUrl("")).toThrow(/required/i);
    expect(() => normalizeServerUrl("pic.example.com")).toThrow(/Invalid Picloom serverUrl/i);
    expect(() => normalizeServerUrl("ftp://pic.example.com")).toThrow(/http/i);
    expect(() => normalizeServerUrl("https://user:pass@pic.example.com")).toThrow(/credentials/i);
    expect(() => normalizeServerUrl("https://pic.example.com?foo=1")).toThrow(/query/i);
    expect(() => normalizeServerUrl("https://pic.example.com/api")).toThrow(/without \/api/i);
    expect(() => normalizeServerUrl("https://pic.example.com/api/files")).toThrow(
      /without \/api/i,
    );
  });

  test("normalizes token and strips optional Bearer prefix", () => {
    expect(normalizeToken(undefined)).toBeNull();
    expect(normalizeToken("   ")).toBeNull();
    expect(normalizeToken("  plm_abc123  ")).toBe("plm_abc123");
    expect(normalizeToken("Bearer   plm_abc123")).toBe("plm_abc123");
    expect(normalizeToken("bearer\tplm_abc123")).toBe("plm_abc123");
    expect(() => normalizeToken("bad\ntoken")).toThrow(/control characters/i);
  });

  test("parses comma-separated collection and tag IDs with deduplication", () => {
    expect(parseCsvIds("", "tagIds")).toEqual([]);
    expect(parseCsvIds(" tag-1, tag-2 ， tag-1 , ", "tagIds")).toEqual(["tag-1", "tag-2"]);
  });

  test("requires upload token when organization IDs are configured", () => {
    expect(() =>
      resolvePicloomConfig({
        serverUrl: "https://pic.example.com",
        tagIds: "tag-1",
      }),
    ).toThrow(/require an upload token/i);

    const resolved = resolvePicloomConfig({
      serverUrl: "https://pic.example.com/",
      token: "Bearer tok_1",
      tagIds: "tag-1",
      collectionIds: "col-1, col-2",
    });
    expect(resolved.organization).toEqual({
      tagIds: ["tag-1"],
      collectionIds: ["col-1", "col-2"],
    });
  });

  test("validates uploadParams as JSON object with scalar values", () => {
    expect(parseUploadParamsField("")).toBeNull();
    expect(parseUploadParamsField("{}")).toBeNull();
    expect(parseUploadParamsField('{"w":1600,"webp":true,"fit":"cover"}')).toEqual({
      w: 1600,
      webp: true,
      fit: "cover",
    });

    expect(() => parseUploadParamsField("not-json")).toThrow(/valid JSON/i);
    expect(() => parseUploadParamsField("[1,2]")).toThrow(/JSON object/i);
    expect(() => parseUploadParamsField('{"nested":{"a":1}}')).toThrow(/strings, finite numbers/i);
  });

  test("normalizes and appends urlQuery cleanly", () => {
    expect(normalizeUrlQuery("  ?w=1600&format=webp ")).toBe("w=1600&format=webp");
    expect(applyUrlQuery("https://img.example.com/i/a.jpg", "w=1600")).toBe(
      "https://img.example.com/i/a.jpg?w=1600",
    );
    expect(applyUrlQuery("https://img.example.com/i/a.jpg?v=1", "w=1600")).toBe(
      "https://img.example.com/i/a.jpg?v=1&w=1600",
    );
    expect(applyUrlQuery("https://img.example.com/i/a.jpg#preview", "w=1600")).toBe(
      "https://img.example.com/i/a.jpg?w=1600#preview",
    );
    expect(() => normalizeUrlQuery("w=1600#bad")).toThrow(/fragments/i);
  });

  test("parses chunkThresholdMb into bytes", () => {
    expect(parseChunkThresholdBytes("")).toBeNull();
    expect(parseChunkThresholdBytes(undefined)).toBeNull();
    expect(parseChunkThresholdBytes("2")).toBe(2 * 1024 * 1024);
    expect(parseChunkThresholdBytes("0.5")).toBe(512 * 1024);
    expect(() => parseChunkThresholdBytes("0")).toThrow(/positive number/i);
    expect(() => parseChunkThresholdBytes("-1")).toThrow(/positive number/i);
    expect(() => parseChunkThresholdBytes("abc")).toThrow(/positive number/i);
  });
});
