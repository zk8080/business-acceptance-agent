import { afterEach, describe, expect, it } from "vitest";
import { createOpenAICompatibleClient } from "./openai-compatible.js";

describe("LlmClient.complete signal", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("outer abort fires before the 600s inner timer", async () => {
    globalThis.fetch = (async (_url, init) => {
      await new Promise<never>((_, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error("missing signal"));
          return;
        }
        const fail = () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        };
        if (signal.aborted) fail();
        else signal.addEventListener("abort", fail, { once: true });
      });
      throw new Error("unreachable");
    }) as typeof fetch;

    const client = createOpenAICompatibleClient({
      baseUrl: "http://127.0.0.1:9",
      apiKey: "k",
      model: "m",
      timeoutMs: 600_000,
    });
    const ac = new AbortController();
    const pending = client.complete(
      [{ role: "user", content: "hi" }],
      { signal: ac.signal },
    );
    ac.abort();
    await expect(pending).rejects.toThrow(/超时|aborted|AbortError/i);
  });
});
