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
}

export interface LlmClient {
  readonly configured: boolean;
  readonly model: string | null;
  complete(messages: ChatMessage[]): Promise<string>;
}

function env(name: string): string | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return undefined;
  return v;
}

/**
 * Prefer BAA_GENERATOR_* / GENERATOR_MODEL_* ; fall back to OPENAI_*.
 */
export function loadGeneratorConfigFromEnv(): GeneratorConfig | null {
  const baseUrl = (
    env("BAA_GENERATOR_BASE_URL") ??
    env("GENERATOR_MODEL_BASE_URL") ??
    env("OPENAI_BASE_URL") ??
    "https://api.openai.com/v1"
  ).replace(/\/$/, "");

  const apiKey =
    env("BAA_GENERATOR_API_KEY") ??
    env("GENERATOR_MODEL_API_KEY") ??
    env("OPENAI_API_KEY");

  const model =
    env("BAA_GENERATOR_MODEL") ??
    env("GENERATOR_MODEL_NAME") ??
    env("OPENAI_MODEL");

  if (!apiKey || !model) {
    return null;
  }

  return {
    baseUrl,
    apiKey,
    model,
    temperature: Number(env("BAA_GENERATOR_TEMPERATURE") ?? "0.2"),
    timeoutMs: Number(env("BAA_GENERATOR_TIMEOUT_MS") ?? "60000"),
  };
}

export function createOpenAICompatibleClient(
  config: GeneratorConfig | null,
): LlmClient {
  if (!config) {
    return {
      configured: false,
      model: null,
      async complete() {
        throw new Error(
          "未配置生成模型。请设置 BAA_GENERATOR_API_KEY + BAA_GENERATOR_MODEL（或 OPENAI_API_KEY + OPENAI_MODEL）。",
        );
      },
    };
  }

  return {
    configured: true,
    model: config.model,
    async complete(messages) {
      const url = `${config.baseUrl}/chat/completions`;
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        config.timeoutMs ?? 60_000,
      );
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
          signal: controller.signal,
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
