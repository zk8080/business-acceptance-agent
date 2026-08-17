import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import type { PlaywrightAgent } from "@midscene/web/playwright";
import { describe, expect, it } from "vitest";
import { MidsceneUiDriver, type MidsceneUiDriverOptions } from "./midscene-ui-driver.js";

const model: MidsceneUiDriverOptions["model"] = {
  baseUrl: "https://example.com/v1",
  apiKey: "k",
  model: "m",
  family: "",
  source: "settings",
};

function baseOptions(
  getPage: MidsceneUiDriverOptions["getPage"],
): MidsceneUiDriverOptions {
  return {
    getPage,
    model,
    runDir: path.join(os.tmpdir(), "baa-midscene-last-exec"),
    execPolicy: "midscene_only",
  };
}

function fakePage(): Page {
  return {
    screenshot: async () => undefined,
    mouse: { click: async () => undefined },
    keyboard: {
      down: async () => undefined,
      press: async () => undefined,
      up: async () => undefined,
    },
    evaluate: async () => undefined,
  } as unknown as Page;
}

function stubAgent(
  overrides: Partial<PlaywrightAgent> = {},
): PlaywrightAgent {
  return {
    destroyed: false,
    aiAct: async () => undefined,
    aiInput: async () => undefined,
    aiAssert: async () => undefined,
    aiString: async () => "ok",
    aiWaitFor: async () => undefined,
    aiScroll: async () => undefined,
    aiLocate: async () => ({ center: [1, 1] }),
    aiClearInput: async () => undefined,
    ...overrides,
  } as unknown as PlaywrightAgent;
}

class TestDriver extends MidsceneUiDriver {
  constructor(
    private readonly agentStub: PlaywrightAgent,
    page: Page | null = fakePage(),
  ) {
    super(baseOptions(() => page));
  }

  protected override async ensureAgent(): Promise<PlaywrightAgent> {
    return this.agentStub;
  }
}

describe("MidsceneUiDriver lastExec", () => {
  it("records midscene/aiScroll when aiScroll throws, and screenshot restores it", async () => {
    const ui = new TestDriver(
      stubAgent({
        aiScroll: async () => {
          throw new Error("aiScroll boom");
        },
      }),
    );
    await expect(
      ui.scroll({ target: "弹窗", direction: "down" }),
    ).rejects.toThrow(/aiScroll boom/);
    const afterScroll = ui.getLastExec();
    expect(afterScroll).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });

    await ui.screenshot("case0-step1-fail");
    expect(ui.getLastExec()).toEqual(afterScroll);
  });

  it("keeps locate+clear meta when empty input fails after aiClearInput", async () => {
    const ui = new TestDriver(
      stubAgent({
        aiLocate: async () => {
          throw new Error("locate miss");
        },
        aiClearInput: async () => {
          throw new Error("clear miss");
        },
      }),
    );
    await expect(ui.input({ target: "名称", text: "" })).rejects.toThrow(
      /清空输入失败/,
    );
    const exec = ui.getLastExec();
    expect(exec?.backend).toBe("midscene");
    expect(exec?.modelCalls).toBe(2);
    expect(exec?.strategy).toContain("aiClearInput");
  });

  it("records playwright lastExec when assertDom throws before DOM work", async () => {
    const ui = new MidsceneUiDriver(baseOptions(() => null));
    await expect(ui.assertDom({ mustShow: ["项目"] })).rejects.toThrow();
    expect(ui.getLastExec()?.backend).toBe("playwright");
    expect(ui.getLastExec()?.modelCalls).toBe(0);
  });

  it("starts wait.for as midscene/aiWaitFor if ensureAgent throws", async () => {
    const ui = new MidsceneUiDriver(baseOptions(() => null));
    await expect(ui.wait({ for: "出现成功提示" })).rejects.toThrow();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiWaitFor",
    });
  });
});
