import { afterEach, describe, expect, it } from "vitest";
import { probeMidsceneEndpoint } from "./midscene-probe.js";
import type { MidsceneConfig } from "./midscene-config.js";

const cfg: MidsceneConfig = {
  baseUrl: "http://127.0.0.1:9/v1",
  apiKey: "sk-test",
  model: "qwen-vl-max",
  family: "qwen2.5-vl",
  source: "settings",
};

describe("probeMidsceneEndpoint", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("posts a vision chat completion and returns text", async () => {
    let body: unknown;
    globalThis.fetch = (async (_url, init) => {
      body = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    await expect(probeMidsceneEndpoint(cfg)).resolves.toBe("ok");
    const sent = body as {
      model: string;
      messages: { content: { type: string }[] }[];
    };
    expect(sent.model).toBe("qwen-vl-max");
    expect(sent.messages[0]?.content.some((p) => p.type === "image_url")).toBe(
      true,
    );
  });

  it("surfaces HTTP errors", async () => {
    globalThis.fetch = (async () =>
      new Response("nope", { status: 401 })) as typeof fetch;
    await expect(probeMidsceneEndpoint(cfg)).rejects.toThrow(/HTTP 401/);
  });
});
