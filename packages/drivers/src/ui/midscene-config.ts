/**
 * Midscene model config — independent from case-generation LLM.
 * Resolve order: SQLite/settings first, then env (MIDSCENE_* / BAA_MIDSCENE_*).
 */

export interface MidsceneConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Model family for Midscene locate/planning (e.g. qwen3, gpt-5, doubao-vision) */
  family: string;
  source: "settings" | "env" | "mixed";
}

export interface StoredMidsceneSettings {
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string | null;
  family?: string | null;
}

function env(name: string): string | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return undefined;
  return v;
}

function trimOrEmpty(v: string | null | undefined): string {
  return (v ?? "").trim();
}

/**
 * Resolve Midscene model config. Returns null when api key or model is missing.
 * Family defaults to a conservative value when omitted so web agents can still start;
 * callers may require family explicitly in UI.
 */
export function resolveMidsceneConfig(
  stored: StoredMidsceneSettings = {},
): MidsceneConfig | null {
  const envBase =
    env("BAA_MIDSCENE_BASE_URL") ??
    env("MIDSCENE_MODEL_BASE_URL") ??
    "https://api.openai.com/v1";
  const envKey =
    env("BAA_MIDSCENE_API_KEY") ?? env("MIDSCENE_MODEL_API_KEY");
  const envModel =
    env("BAA_MIDSCENE_MODEL") ?? env("MIDSCENE_MODEL_NAME");
  const envFamily =
    env("BAA_MIDSCENE_MODEL_FAMILY") ?? env("MIDSCENE_MODEL_FAMILY");

  const storedBase = trimOrEmpty(stored.baseUrl);
  const storedKey = trimOrEmpty(stored.apiKey);
  const storedModel = trimOrEmpty(stored.model);
  const storedFamily = trimOrEmpty(stored.family);

  const baseUrl = (storedBase || envBase).replace(/\/$/, "");
  const apiKey = storedKey || envKey || "";
  const model = storedModel || envModel || "";
  const family = storedFamily || envFamily || "";

  if (!apiKey || !model) {
    return null;
  }

  let source: MidsceneConfig["source"] = "env";
  const usedStored = Boolean(storedKey || storedModel || storedBase || storedFamily);
  const usedEnv = Boolean(envKey || envModel || envFamily);
  if (usedStored && usedEnv) source = "mixed";
  else if (usedStored) source = "settings";
  else source = "env";
  if (storedKey && storedModel) {
    source = storedBase || !envKey ? "settings" : "mixed";
  }
  if (!storedKey && !storedModel) source = "env";

  return {
    baseUrl,
    apiKey,
    model,
    family,
    source,
  };
}

/** Map resolved config into Midscene agent `modelConfig` bag. */
export function midsceneModelConfigBag(
  cfg: MidsceneConfig,
): Record<string, string | number> {
  const bag: Record<string, string | number> = {
    MIDSCENE_MODEL_NAME: cfg.model,
    MIDSCENE_MODEL_BASE_URL: cfg.baseUrl,
    MIDSCENE_MODEL_API_KEY: cfg.apiKey,
  };
  if (cfg.family) {
    bag.MIDSCENE_MODEL_FAMILY = cfg.family;
  }
  return bag;
}

export function isMidsceneConfigured(
  stored: StoredMidsceneSettings = {},
): boolean {
  return resolveMidsceneConfig(stored) !== null;
}

export function maskApiKey(apiKey: string | null | undefined): string | null {
  const k = trimOrEmpty(apiKey);
  if (!k) return null;
  if (k.length <= 4) return "****";
  return `****${k.slice(-4)}`;
}
