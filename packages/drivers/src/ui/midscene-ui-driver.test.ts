import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { chromium } from "playwright-core";
import type { PlaywrightAgent } from "@midscene/web/playwright";
import type {
  InputParams,
  ScrollParams,
  UiExecPolicy,
  UiStepExecMeta,
} from "@baa/ports";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MidsceneUiDriver, type MidsceneUiDriverOptions } from "./midscene-ui-driver.js";
import * as locators from "./locators.js";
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

  async callActPlaywrightFirst(
    instruction: string,
    exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiAct",
    },
  ): Promise<UiStepExecMeta> {
    return this.actPlaywrightFirst(instruction, exec);
  }

  async callInputPlaywrightFirst(
    params: InputParams,
    exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiInput",
    },
  ): Promise<UiStepExecMeta> {
    return this.inputPlaywrightFirst(params, exec);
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

function canLaunchChromium(): boolean {
  try {
    const exe = chromium.executablePath();
    return Boolean(exe && fs.existsSync(exe));
  } catch {
    return false;
  }
}

const canLaunch = canLaunchChromium();

describe("MidsceneUiDriver act/input/assert/wait routing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("midscene_only skips PW for act (spy)", async () => {
    const tryClick = vi.spyOn(locators, "tryQuotedClick");
    const route = vi.spyOn(locators, "routeAct");
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "midscene_only",
    );
    await ui.act("点击「保存」");
    expect(tryClick).not.toHaveBeenCalled();
    expect(route).not.toHaveBeenCalled();
    expect(aiAct).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiAct",
    });
  });

  it("midscene_only skips PW for input/assert/wait.for", async () => {
    const tryFill = vi.spyOn(locators, "tryFillTarget");
    const tryVis = vi.spyOn(locators, "tryVisibilityWait");
    const tryUrl = vi.spyOn(locators, "tryUrlWait");
    const aiInput = vi.fn(async () => undefined);
    const aiAssert = vi.fn(async () => undefined);
    const aiWaitFor = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiInput, aiAssert, aiWaitFor }),
      fakePage(),
      "midscene_only",
    );
    await ui.input({ target: "名称", text: "x" });
    await ui.assert({ instruction: "「合同编号」可见" });
    await ui.wait({ for: "地址包含 /tasks" });
    expect(tryFill).not.toHaveBeenCalled();
    expect(tryVis).not.toHaveBeenCalled();
    expect(tryUrl).not.toHaveBeenCalled();
    expect(aiInput).toHaveBeenCalledOnce();
    expect(aiAssert).toHaveBeenCalledOnce();
    expect(aiWaitFor).toHaveBeenCalledOnce();
  });

  it("input(\"\") tries DOM clear before aiLocate under playwright_first", async () => {
    const tryFill = vi
      .spyOn(locators, "tryFillTarget")
      .mockResolvedValue("ok");
    const aiLocate = vi.fn(async () => {
      throw new Error("should not locate");
    });
    const ui = new TestDriver(
      stubAgent({ aiLocate }),
      fakePage(),
      "playwright_first",
    );
    await ui.input({ target: "名称", text: "" });
    expect(tryFill).toHaveBeenCalledWith(expect.anything(), "名称", "");
    expect(aiLocate).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "clear",
    });
  });

  it("lastExec after PW miss + VL throw is playwright_then_midscene (act)", async () => {
    vi.spyOn(locators, "tryQuotedClick").mockResolvedValue("miss");
    const aiAct = vi.fn(async () => {
      throw new Error("aiAct boom");
    });
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(ui.act("点击「保存」")).rejects.toThrow(/aiAct boom/);
    expect(aiAct).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright_then_midscene",
      modelCalls: 1,
      strategy: "aiAct",
      fallbackReason: "locator-miss",
    });
  });

  it("helper throw then VL throw still records lastExec after the VL call", async () => {
    vi.spyOn(locators, "tryQuotedClick").mockRejectedValue(
      new Error("strict mode"),
    );
    const aiAct = vi.fn(async () => {
      throw new Error("aiAct after helper");
    });
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(ui.act("点击「保存」")).rejects.toThrow(/aiAct after helper/);
    expect(aiAct).toHaveBeenCalledOnce();
    expect(ui.getLastExec()?.backend).toBe("playwright_then_midscene");
    expect(ui.getLastExec()?.modelCalls).toBe(1);
    expect(ui.getLastExec()?.strategy).toBe("aiAct");
  });

  it("veto act never tries DOM and lastExec is midscene", async () => {
    const tryClick = vi.spyOn(locators, "tryQuotedClick");
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await ui.act("点击保存");
    expect(tryClick).not.toHaveBeenCalled();
    expect(aiAct).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiAct",
    });
  });

  it("assert/wait lastExec after PW miss + VL throw is playwright_then_midscene", async () => {
    vi.spyOn(locators, "tryVisibilityWait").mockResolvedValue("miss");
    const aiAssert = vi.fn(async () => {
      throw new Error("aiAssert boom");
    });
    const aiWaitFor = vi.fn(async () => {
      throw new Error("aiWaitFor boom");
    });
    const ui = new TestDriver(
      stubAgent({ aiAssert, aiWaitFor }),
      fakePage(),
      "playwright_first",
    );
    await expect(
      ui.assert({ instruction: "「合同编号」可见" }),
    ).rejects.toThrow(/aiAssert boom/);
    expect(aiAssert).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toMatchObject({
      backend: "playwright_then_midscene",
      modelCalls: 1,
      strategy: "aiAssert",
    });

    await expect(ui.wait({ for: "「合同编号」可见" })).rejects.toThrow(
      /aiWaitFor boom/,
    );
    expect(aiWaitFor).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toMatchObject({
      backend: "playwright_then_midscene",
      modelCalls: 1,
      strategy: "aiWaitFor",
    });
  });

  it("wait.for that is not URL/visibility stays midscene (not initialized as playwright)", async () => {
    const tryVis = vi.spyOn(locators, "tryVisibilityWait");
    const tryUrl = vi.spyOn(locators, "tryUrlWait");
    const aiWaitFor = vi.fn(async () => {
      throw new Error("aiWaitFor boom");
    });
    const ui = new TestDriver(
      stubAgent({ aiWaitFor }),
      fakePage(),
      "playwright_first",
    );
    await expect(ui.wait({ for: "出现成功提示" })).rejects.toThrow(
      /aiWaitFor boom/,
    );
    expect(tryVis).not.toHaveBeenCalled();
    expect(tryUrl).not.toHaveBeenCalled();
    expect(aiWaitFor).toHaveBeenCalledOnce();
    expect(ui.getLastExec()).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiWaitFor",
    });
  });

  it("subpath act/input return meta and do not write lastExec", async () => {
    vi.spyOn(locators, "tryQuotedClick").mockResolvedValue("ok");
    vi.spyOn(locators, "tryFillTarget").mockResolvedValue("ok");
    const ui = new TestDriver(stubAgent(), fakePage(), "playwright_first");
    const act = await ui.callActPlaywrightFirst("点击「保存」");
    expect(ui.getLastExec()).toBeNull();
    expect(act).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "quoted-click",
    });
    const input = await ui.callInputPlaywrightFirst({
      target: "名称",
      text: "",
    });
    expect(ui.getLastExec()).toBeNull();
    expect(input).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "clear",
    });
  });

  it("public act/input/assert/wait do not call ensureAgent before routing", () => {
    const src = fs.readFileSync(
      fileURLToPath(new URL("./midscene-ui-driver.ts", import.meta.url)),
      "utf8",
    );
    for (const name of ["act", "input", "assert", "wait"] as const) {
      const start = src.indexOf(`async ${name}(`);
      expect(start).toBeGreaterThan(0);
      const brace = src.indexOf("{", start);
      const nextAsync = src.indexOf("\n  async ", brace + 1);
      const body = src.slice(brace, nextAsync);
      expect(body).not.toMatch(/await this\.ensureAgent\(\)/);
    }
    expect(src).not.toMatch(/STAGE_DEFAULT\s*=\s*"playwright_first"/);
  });
});

describe.skipIf(!process.env.BAA_PW_BROWSER && !canLaunch)(
  "MidsceneUiDriver playwright-first browser",
  () => {
    let browser: Browser;

    beforeAll(async () => {
      browser = await chromium.launch({ headless: true });
    }, 30_000);

    afterAll(async () => {
      await browser?.close();
    });

    async function withHtml(
      html: string,
      fn: (page: Page) => Promise<void>,
    ): Promise<void> {
      const page = await browser.newPage({
        viewport: { width: 800, height: 600 },
      });
      try {
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        await fn(page);
      } finally {
        await page.close();
      }
    }

    function makeDriver(
      page: Page,
      execPolicy: UiExecPolicy,
      agent: PlaywrightAgent,
    ): MidsceneUiDriver {
      class BrowserDriver extends MidsceneUiDriver {
        constructor() {
          super({
            getPage: () => page,
            model,
            runDir: path.join(os.tmpdir(), "baa-pr4-pw"),
            execPolicy,
          });
        }
        protected override async ensureAgent(): Promise<PlaywrightAgent> {
          return agent;
        }
      }
      return new BrowserDriver();
    }

    it(
      "quoted click unique button → backend playwright modelCalls 0",
      async () => {
        await withHtml(
          `<!doctype html><button type="button" id="save">保存</button>
           <script>document.getElementById("save").addEventListener("click", () => {
             document.body.dataset.clicked = "1";
           });</script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(page, "playwright_first", stubAgent({ aiAct }));
            await ui.act("点击「保存」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "quoted-click",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("body").getAttribute("data-clicked")).toBe(
              "1",
            );
          },
        );
      },
      30_000,
    );

    it(
      "input empty clears the unique labeled field before aiLocate",
      async () => {
        await withHtml(
          `<!doctype html><label for="name">名称</label>
           <input id="name" value="old" />`,
          async (page) => {
            const aiLocate = vi.fn(async () => {
              throw new Error("should not locate");
            });
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiLocate }),
            );
            await ui.input({ target: "名称", text: "" });
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "clear",
            });
            expect(aiLocate).not.toHaveBeenCalled();
            expect(await page.locator("#name").inputValue()).toBe("");
          },
        );
      },
      30_000,
    );

    it(
      "assert quoted visible unique label is playwright",
      async () => {
        await withHtml(
          `<!doctype html><label for="cno">合同编号</label><input id="cno" />`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assert({ instruction: "「合同编号」可见" });
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "visible",
            });
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "quoted visible unique button with no label is playwright (skips empty getByLabel)",
      async () => {
        await withHtml(
          `<!doctype html><button type="button">保存</button>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            const started = Date.now();
            await ui.assert({ instruction: "「保存」可见" });
            expect(Date.now() - started).toBeLessThan(2000);
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "visible",
            });
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "wait.for quoted visible uses timeout when the node appears later",
      async () => {
        await withHtml(
          `<!doctype html><div id="host"></div>
           <script>
             setTimeout(() => {
               document.getElementById("host").innerHTML =
                 '<label for="cno">合同编号</label><input id="cno" />';
             }, 200);
           </script>`,
          async (page) => {
            const aiWaitFor = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiWaitFor }),
            );
            await ui.wait({ for: "「合同编号」可见" });
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "wait-visible",
            });
            expect(aiWaitFor).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "quoted hidden when already gone stays playwright (no VL)",
      async () => {
        await withHtml(
          `<!doctype html><p>empty</p>`,
          async (page) => {
            const aiWaitFor = vi.fn(async () => undefined);
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiWaitFor, aiAssert }),
            );
            await ui.wait({ for: "「保存」消失" });
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "wait-hidden",
            });
            expect(aiWaitFor).not.toHaveBeenCalled();

            await ui.assert({ instruction: "「保存」消失" });
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "hidden",
            });
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "dropdown select unique susar option is playwright",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>类型</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="type-sel">请选择</div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div class="susar-select-item" role="option">按项目生成中心任务</div>
             <div class="susar-select-item" role="option">按化合物生成中心任务</div>
           </div>
           <script>
             document.getElementById('type-sel').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
             document.querySelectorAll('.susar-select-item').forEach((el) => {
               el.onclick = () => {
                 document.getElementById('type-sel').textContent = el.textContent;
                 document.getElementById('dd').style.display = 'none';
               };
             });
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("在弹框中将类型选择为「按项目生成中心任务」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#type-sel").innerText()).toBe(
              "按项目生成中心任务",
            );
          },
        );
      },
      30_000,
    );

    it(
      "assertDom fields finds susar-input by exact form label (disabled + value)",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <input class="susar-input" value="219606" />
               </div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务类型</label></div>
               <div class="susar-form-item-control">
                 <input class="susar-input susar-input-disabled" disabled value="汇总分发" />
               </div>
             </div>
           </div>`,
          async (page) => {
            const ui = makeDriver(page, "midscene_only", stubAgent({}));
            await ui.assertDom({
              scope: "生成任务",
              mustShow: ["生成任务类型"],
              fields: [
                {
                  name: "生成任务类型",
                  value: "汇总分发",
                  disabled: true,
                },
              ],
            });
            expect(ui.getLastExec()?.backend).toBe("playwright");
            expect(ui.getLastExec()?.modelCalls).toBe(0);
          },
        );
      },
      30_000,
    );
  },
);
