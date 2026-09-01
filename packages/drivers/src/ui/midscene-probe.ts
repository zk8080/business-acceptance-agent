import type { MidsceneConfig } from "./midscene-config.js";

/** 1×1 PNG — enough to exercise a vision chat/completions path. */
const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const t = (part as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        }
        return "";
      })
      .join("");
  }
  return "";
}

export async function probeMidsceneEndpoint(
  cfg: MidsceneConfig,
  opts?: { signal?: AbortSignal },
): Promise<string> {
  const url = `${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: 16,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Reply with the single word ok and nothing else.",
              },
              {
                type: "image_url",
                image_url: {
                  url: `data:image/png;base64,${TINY_PNG}`,
                },
              },
            ],
          },
        ],
      }),
      signal: opts?.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Midscene HTTP ${res.status}: ${text.slice(0, 400)}`);
    }
    const data = JSON.parse(text) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const reply = messageText(data.choices?.[0]?.message?.content).trim();
    if (!reply) {
      throw new Error("Midscene 返回空内容");
    }
    return reply;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Midscene 请求超时");
    }
    throw err;
  }
}
