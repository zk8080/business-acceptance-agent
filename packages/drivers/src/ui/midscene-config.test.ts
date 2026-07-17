import { afterEach, describe, expect, it } from "vitest";
import {
  isMidsceneConfigured,
  midsceneModelConfigBag,
  resolveMidsceneConfig,
} from "./midscene-config.js";

const KEYS = [
  "BAA_MIDSCENE_BASE_URL",
  "BAA_MIDSCENE_API_KEY",
  "BAA_MIDSCENE_MODEL",
  "BAA_MIDSCENE_MODEL_FAMILY",
  "MIDSCENE_MODEL_BASE_URL",
  "MIDSCENE_MODEL_API_KEY",
  "MIDSCENE_MODEL_NAME",
  "MIDSCENE_MODEL_FAMILY",
] as const;

describe("resolveMidsceneConfig", () => {
  const backup: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  afterEach(() => {
    for (const k of KEYS) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
      delete backup[k];
    }
  });

  function clearEnv() {
    for (const k of KEYS) {
      backup[k] = process.env[k];
      delete process.env[k];
    }
  }

  it("returns null when api key or model missing", () => {
    clearEnv();
    expect(resolveMidsceneConfig({})).toBeNull();
    expect(isMidsceneConfigured({})).toBe(false);
  });

  it("prefers settings over env", () => {
    clearEnv();
    process.env.MIDSCENE_MODEL_API_KEY = "env-key";
    process.env.MIDSCENE_MODEL_NAME = "env-model";
    process.env.MIDSCENE_MODEL_FAMILY = "env-family";

    const cfg = resolveMidsceneConfig({
      apiKey: "set-key",
      model: "set-model",
      family: "set-family",
      baseUrl: "https://example.com/v1",
    });
    expect(cfg).not.toBeNull();
    expect(cfg!.apiKey).toBe("set-key");
    expect(cfg!.model).toBe("set-model");
    expect(cfg!.family).toBe("set-family");
    expect(cfg!.baseUrl).toBe("https://example.com/v1");
    expect(cfg!.source).toBe("settings");
  });

  it("falls back to env when settings empty", () => {
    clearEnv();
    process.env.MIDSCENE_MODEL_API_KEY = "env-key";
    process.env.MIDSCENE_MODEL_NAME = "env-model";
    process.env.MIDSCENE_MODEL_FAMILY = "qwen3";
    process.env.MIDSCENE_MODEL_BASE_URL = "https://api.example/v1";

    const cfg = resolveMidsceneConfig({});
    expect(cfg?.apiKey).toBe("env-key");
    expect(cfg?.model).toBe("env-model");
    expect(cfg?.family).toBe("qwen3");
    expect(cfg?.source).toBe("env");

    const bag = midsceneModelConfigBag(cfg!);
    expect(bag.MIDSCENE_MODEL_NAME).toBe("env-model");
    expect(bag.MIDSCENE_MODEL_API_KEY).toBe("env-key");
    expect(bag.MIDSCENE_MODEL_FAMILY).toBe("qwen3");
  });
});
