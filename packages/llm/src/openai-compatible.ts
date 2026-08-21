export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GeneratorConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
  timeoutMs?: number;
  /** where values primarily came from (for UI diagnostics) */
  source?: "settings" | "env" | "mixed";
}

export interface StoredGeneratorSettings {
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string | null;
}

export interface LlmClient {
  readonly configured: boolean;
  readonly model: string | null;
  readonly baseUrl: string | null;
  readonly source: GeneratorConfig["source"] | null;
  complete(
    messages: ChatMessage[],
    opts?: { signal?: AbortSignal },
  ): Promise<string>;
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
 * Prefer BAA_GENERATOR_* / GENERATOR_MODEL_* ; fall back to OPENAI_*.
 */
export function loadGeneratorConfigFromEnv(): GeneratorConfig | null {
  return resolveGeneratorConfig({});
}

/**
 * Resolve generator config: **Web/SQLite settings first**, then env fallback.
 */
export function resolveGeneratorConfig(
  stored: StoredGeneratorSettings = {},
): GeneratorConfig | null {
  const envBase =
    env("BAA_GENERATOR_BASE_URL") ??
    env("GENERATOR_MODEL_BASE_URL") ??
    env("OPENAI_BASE_URL") ??
    "https://api.openai.com/v1";
  const envKey =
    env("BAA_GENERATOR_API_KEY") ??
    env("GENERATOR_MODEL_API_KEY") ??
    env("OPENAI_API_KEY");
  const envModel =
    env("BAA_GENERATOR_MODEL") ??
    env("GENERATOR_MODEL_NAME") ??
    env("OPENAI_MODEL");

  const storedBase = trimOrEmpty(stored.baseUrl);
  const storedKey = trimOrEmpty(stored.apiKey);
  const storedModel = trimOrEmpty(stored.model);

  const baseUrl = (storedBase || envBase).replace(/\/$/, "");
  const apiKey = storedKey || envKey || "";
  const model = storedModel || envModel || "";

  if (!apiKey || !model) {
    return null;
  }

  let source: GeneratorConfig["source"] = "env";
  const usedStored =
    Boolean(storedKey || storedModel || storedBase) &&
    (Boolean(storedKey) || Boolean(storedModel) || Boolean(storedBase));
  const usedEnv = Boolean(envKey || envModel);
  if (usedStored && usedEnv) source = "mixed";
  else if (usedStored) source = "settings";
  else source = "env";

  // refine: if all of key+model from stored → settings; all from env → env
  if (storedKey && storedModel) source = storedBase || !envKey ? "settings" : "mixed";
  if (!storedKey && !storedModel) source = "env";

  return {
    baseUrl,
    apiKey,
    model,
    temperature: Number(env("BAA_GENERATOR_TEMPERATURE") ?? "0.2"),
    timeoutMs: Number(env("BAA_GENERATOR_TIMEOUT_MS") ?? "600000"),
    source,
  };
}

export function maskApiKey(apiKey: string | null | undefined): string | null {
  const k = trimOrEmpty(apiKey);
  if (!k) return null;
  if (k.length <= 4) return "****";
  return `****${k.slice(-4)}`;
}

export function createOpenAICompatibleClient(
  config: GeneratorConfig | null,
): LlmClient {
  if (!config) {
    return {
      configured: false,
      model: null,
      baseUrl: null,
      source: null,
      async complete() {
        throw new Error(
          "未配置生成模型。请在 Web「设置」中填写 API Key 与模型名，或设置环境变量 BAA_GENERATOR_API_KEY + BAA_GENERATOR_MODEL。",
        );
      },
    };
  }

  return {
    configured: true,
    model: config.model,
    baseUrl: config.baseUrl,
    source: config.source ?? null,
    async complete(messages, opts) {
      const url = `${config.baseUrl}/chat/completions`;
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        config.timeoutMs ?? 600_000,
      );
      const signal = opts?.signal
        ? AbortSignal.any([controller.signal, opts.signal])
        : controller.signal;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            temperature: config.temperature ?? 0.2,
            messages,
          }),
          signal,
        });
        const text = await res.text();
        if (!res.ok) {
          throw new Error(
            `生成模型 HTTP ${res.status}: ${text.slice(0, 400)}`,
          );
        }
        const data = JSON.parse(text) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = data.choices?.[0]?.message?.content;
        if (!content?.trim()) {
          throw new Error("生成模型返回空内容");
        }
        return content;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error("生成模型请求超时");
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
