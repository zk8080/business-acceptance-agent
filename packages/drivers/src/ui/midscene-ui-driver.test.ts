import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import type { PlaywrightAgent } from "@midscene/web/playwright";
import type { ScrollParams, UiExecPolicy, UiStepExecMeta } from "@baa/ports";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MidsceneUiDriver, type MidsceneUiDriverOptions } from "./midscene-ui-driver.js";
import * as scrollIntoView from "./scroll-into-view.js";

const model: MidsceneUiDriverOptions["model"] = {
  baseUrl: "https://example.com/v1",
  apiKey: "k",
  model: "m",
  family: "",
  source: "settings",
};

function baseOptions(
  getPage: MidsceneUiDriverOptions["getPage"],
  execPolicy: UiExecPolicy = "midscene_only",
): MidsceneUiDriverOptions {
  return {
    getPage,
    model,
    runDir: path.join(os.tmpdir(), "baa-midscene-last-exec"),
    execPolicy,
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
    execPolicy: UiExecPolicy = "midscene_only",
  ) {
    super(baseOptions(() => page, execPolicy));
  }

  protected override async ensureAgent(): Promise<PlaywrightAgent> {
    return this.agentStub;
  }

  async callScrollMidsceneOnly(
    params: ScrollParams,
    exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiScroll",
    },
  ): Promise<UiStepExecMeta> {
    return this.scrollMidsceneOnly(params, exec);
  }

  async callScrollPlaywrightFirst(
    params: ScrollParams,
    exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiScroll",
    },
  ): Promise<UiStepExecMeta> {
    return this.scrollPlaywrightFirst(params, exec);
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

describe("MidsceneUiDriver scroll policy split", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("midscene_only + until never calls increment/resolve/findUntilCheap", async () => {
    const increment = vi.spyOn(scrollIntoView, "incrementScroll");
    const resolve = vi.spyOn(scrollIntoView, "resolveScrollContainer");
    const find = vi.spyOn(scrollIntoView, "findUntilCheap");
    const runUntil = vi.spyOn(scrollIntoView, "runScrollUntil");
    const aiScroll = vi.fn(async () => undefined);
    const aiWaitFor = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiScroll, aiWaitFor }),
      fakePage(),
      "midscene_only",
    );
    await ui.scroll({ target: "弹窗表单区域", until: "合同编号字段可见" });
    expect(increment).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    expect(runUntil).not.toHaveBeenCalled();
    expect(aiScroll).toHaveBeenCalledOnce();
    expect(aiWaitFor).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 2,
      strategy: "aiScroll+aiWaitFor",
    });
  });

  it("playwright_first + no-until singleAction does not increment first", async () => {
    const increment = vi.spyOn(scrollIntoView, "incrementScroll");
    const resolve = vi.spyOn(scrollIntoView, "resolveScrollContainer");
    const find = vi.spyOn(scrollIntoView, "findUntilCheap");
    const runUntil = vi.spyOn(scrollIntoView, "runScrollUntil");
    const aiScroll = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiScroll }),
      fakePage(),
      "playwright_first",
    );
    await ui.scroll({
      target: "弹窗表单区域",
      scrollType: "singleAction",
      direction: "down",
    });
    expect(increment).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    expect(runUntil).not.toHaveBeenCalled();
    expect(aiScroll).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });
  });

  it("public scroll writes lastExec from a playwright-only subpath return", async () => {
    vi.spyOn(scrollIntoView, "runScrollUntil").mockResolvedValue({
      backend: "playwright",
      modelCalls: 0,
      strategy: "already-visible",
    });
    const aiScroll = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiScroll }),
      fakePage(),
      "playwright_first",
    );
    await ui.scroll({ until: "合同编号", target: "弹窗" });
    expect(aiScroll).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "already-visible",
    });
  });

  it("scrollMidsceneOnly / scrollPlaywrightFirst return meta and do not write lastExec", async () => {
    const ui = new TestDriver(stubAgent(), fakePage(), "playwright_first");
    const mid = await ui.callScrollMidsceneOnly({ target: "弹窗" });
    expect(ui.getLastExec()).toBeNull();
    expect(mid).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });

    const first = await ui.callScrollPlaywrightFirst({
      scrollType: "singleAction",
    });
    expect(ui.getLastExec()).toBeNull();
    expect(first).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });
  });

  it("subpath helpers in source do not assign lastExec or setExec", () => {
    const src = fs.readFileSync(
      fileURLToPath(new URL("./midscene-ui-driver.ts", import.meta.url)),
      "utf8",
    );
    const start = src.indexOf("protected async scrollMidsceneOnly");
    const end = src.indexOf("protected async ensureAgent");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const helpers = src.slice(start, end);
    expect(helpers).not.toMatch(/this\.lastExec\s*=/);
    expect(helpers).not.toMatch(/setExec/);
    expect(helpers).toMatch(/Promise<UiStepExecMeta>/);
  });

  it("records lastExec after VL throw on playwright_first until fallback", async () => {
    vi.spyOn(scrollIntoView, "runScrollUntil").mockImplementation(
      async (_page, _params, exec, deps) => {
        return deps.fallbackMidscene(exec);
      },
    );
    const ui = new TestDriver(
      stubAgent({
        aiScroll: async () => {
          throw new Error("aiScroll boom");
        },
      }),
      fakePage(),
      "playwright_first",
    );
    await expect(
      ui.scroll({ until: "合同编号", target: "弹窗" }),
    ).rejects.toThrow(/aiScroll boom/);
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });
  });
});
