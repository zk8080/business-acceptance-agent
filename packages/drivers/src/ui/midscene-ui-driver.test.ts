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
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "midscene_only",
    );
    await ui.act("点击「保存」");
    expect(tryClick).not.toHaveBeenCalled();
    expect(aiAct).toHaveBeenCalledOnce();
    expect(aiAct).toHaveBeenCalledWith(expect.stringMatching(/只点击/));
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

  it("text input miss does not fall back to aiAct", async () => {
    vi.spyOn(locators, "tryTextInputFill").mockResolvedValue("miss");
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(
      ui.act("将「名称」输入为「自动化测试-周度」"),
    ).rejects.toThrow(/未找到可编辑的「名称」输入框/);
    expect(aiAct).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "text-input",
      fallbackReason: "locator-miss",
    });
  });

  it("act 等待 N 毫秒 sleeps and does not call aiAct", async () => {
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await ui.act("等待 1 毫秒");
    expect(aiAct).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "wait-ms",
    });
  });

  it("quoted click miss does not fall back to aiAct", async () => {
    vi.spyOn(locators, "tryQuotedClick").mockResolvedValue("miss");
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(ui.act("点击「保存」")).rejects.toThrow(/未找到可点击的「保存」/);
    expect(aiAct).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "quoted-click",
      fallbackReason: "locator-miss",
    });
  });

  it("row-action click miss does not fall back to aiAct", async () => {
    vi.spyOn(locators, "tryRowActionClick").mockResolvedValue("miss");
    const tryClick = vi.spyOn(locators, "tryQuotedClick");
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(
      ui.act("点击「名称」为「自动化测试-周度」的「删除」"),
    ).rejects.toThrow(/未找到「名称」为「自动化测试-周度」的行/);
    expect(tryClick).not.toHaveBeenCalled();
    expect(aiAct).not.toHaveBeenCalled();
    expect(ui.getLastExec()).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "row-action",
      fallbackReason: "locator-miss",
    });
  });

  it("quoted click helper throw does not fall back to aiAct", async () => {
    vi.spyOn(locators, "tryQuotedClick").mockRejectedValue(
      new Error("strict mode"),
    );
    const aiAct = vi.fn(async () => undefined);
    const ui = new TestDriver(
      stubAgent({ aiAct }),
      fakePage(),
      "playwright_first",
    );
    await expect(ui.act("点击「保存」")).rejects.toThrow(/未找到可点击的「保存」/);
    expect(aiAct).not.toHaveBeenCalled();
    expect(ui.getLastExec()?.backend).toBe("playwright");
    expect(ui.getLastExec()?.modelCalls).toBe(0);
    expect(ui.getLastExec()?.strategy).toBe("quoted-click");
    expect(ui.getLastExec()?.fallbackReason).toBe("locator-miss");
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
    expect(src).not.toMatch(/STAGE_DEFAULT\s*=\s*"/);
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
      "quoted click hits antd spaced 「保 存」 in modal footer, not Midscene",
      async () => {
        await withHtml(
          `<!doctype html>
           <button type="button">页面保存</button>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-modal-body">表单</div>
             <div class="susar-modal-footer">
               <button type="button">取 消</button>
               <button type="button" id="ok"><span>保 存</span></button>
             </div>
           </div>
           <script>
             document.getElementById("ok").onclick = () => {
               document.body.dataset.saved = "1";
             };
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「保存」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "quoted-click",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("body").getAttribute("data-saved")).toBe(
              "1",
            );
          },
        );
      },
      30_000,
    );

    it(
      "勾选「邮件」 checks the unique checkbox in a susar group",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>汇总文件要求</label></div>
               <div class="susar-form-item-control">
                 <label class="susar-checkbox-wrapper">
                   <input type="checkbox" class="susar-checkbox-input" />
                   <span>递交信</span>
                 </label>
                 <label class="susar-checkbox-wrapper">
                   <input type="checkbox" class="susar-checkbox-input" id="mail" />
                   <span>邮件</span>
                 </label>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("在「汇总文件要求」中勾选「邮件」和「递交信」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "checkbox",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#mail").isChecked()).toBe(true);
            expect(
              await page.locator("input.susar-checkbox-input").first().isChecked(),
            ).toBe(true);
          },
        );
      },
      30_000,
    );

    it(
      "将「名称」输入为 fills susar-input and does not call Midscene",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="新增">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>名称</label></div>
               <div class="susar-form-item-control">
                 <input id="name" class="susar-input" />
               </div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>化合物</label></div>
               <div class="susar-select">
                 <input type="search" class="susar-select-selection-search-input" />
               </div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>开始时间</label></div>
               <div class="susar-picker">
                 <input readonly class="susar-picker-input" value="" />
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("将「名称」输入为「自动化测试-周度」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "text-input",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#name").inputValue()).toBe(
              "自动化测试-周度",
            );

            await ui.act("将「名称」清空");
            expect(ui.getLastExec()?.strategy).toBe("text-clear");
            expect(await page.locator("#name").inputValue()).toBe("");

            await expect(
              ui.act("将「化合物」输入为「A1」"),
            ).rejects.toThrow(/不会回退视觉模型/);
            await expect(
              ui.act("将「开始时间」输入为「2026-08-20 10:00:00」"),
            ).rejects.toThrow(/不会回退视觉模型/);
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "scoped 勾选 does not wait 30s on unlabeled form-items",
      async () => {
        const extras = Array.from(
          { length: 12 },
          () => `<div class="susar-form-item"><div class="susar-form-item-control"></div></div>`,
        ).join("");
        await withHtml(
          `<!doctype html>
           <div role="dialog">
             ${extras}
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>汇总文件要求</label></div>
               <label class="susar-checkbox-wrapper">
                 <input type="checkbox" id="mail" />
                 <span>邮件</span>
               </label>
             </div>
           </div>`,
          async (page) => {
            const t0 = Date.now();
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({}),
            );
            await ui.act("在「汇总文件要求」中勾选「邮件」");
            expect(Date.now() - t0).toBeLessThan(4_000);
            expect(await page.locator("#mail").isChecked()).toBe(true);
          },
        );
      },
      15_000,
    );

    it(
      "勾选 prefers label.susar-checkbox-wrapper over stray text",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>汇总文件要求</label></div>
               <a href="#mail">邮件</a>
               <div class="not-a-box">邮件</div>
               <label class="susar-checkbox-wrapper">
                 <input type="checkbox" id="mail" />
                 <span>邮件</span>
               </label>
             </div>
           </div>`,
          async (page) => {
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({}),
            );
            await ui.act("在「汇总文件要求」中勾选「邮件」");
            expect(await page.locator("#mail").isChecked()).toBe(true);
            expect(page.url()).not.toMatch(/#mail/);
          },
        );
      },
      15_000,
    );

    it(
      "after a titled dialog, 点击「生成任务」 hits the page toolbar not the title",
      async () => {
        await withHtml(
          `<!doctype html>
           <button type="button" id="open">生成任务</button>
           <div role="dialog" aria-label="生成任务" id="dlg">
             <h2>生成任务</h2>
             <div class="susar-modal-footer">
               <button type="button" id="ok">保 存</button>
             </div>
           </div>
           <script>
             document.getElementById("ok").onclick = () => {
               document.getElementById("dlg").remove();
               document.body.dataset.closed = "1";
             };
             document.getElementById("open").onclick = () => {
               document.body.dataset.reopened = "1";
             };
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「保存」");
            await ui.assert({ instruction: "「保存」消失" });
            await ui.act("点击「生成任务」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "quoted-click",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("body").getAttribute("data-reopened")).toBe(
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
                   <div class="susar-select-selector" id="type-sel">
                     <input type="search" class="susar-select-selection-search-input"
                       style="opacity:0;width:0;height:0;border:0;padding:0" />
                     请选择
                   </div>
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
             document.addEventListener('keydown', (e) => {
               if (e.key === 'Escape') {
                 const dlg = document.querySelector('[role=dialog]');
                 if (dlg) dlg.remove();
               }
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
            expect(await page.getByRole("dialog").count()).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "exact multi dropdown clicks both unique options with modelCalls=0",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>化合物</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select susar-select-multiple">
                   <div class="susar-select-selector" id="comp-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <span id="tags"></span>
                     <span class="susar-select-selection-placeholder">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div class="susar-select-item" role="option" data-name="甲">甲</div>
             <div class="susar-select-item" role="option" data-name="乙">乙</div>
             <div class="susar-select-item" role="option" data-name="丙">丙</div>
           </div>
           <script>
             const selected = [];
             const dd = document.getElementById('dd');
             const tags = document.getElementById('tags');
             document.getElementById('comp-sel').onclick = () => {
               dd.style.display = dd.style.display === 'none' ? 'block' : 'none';
             };
             document.querySelectorAll('.susar-select-item').forEach((el) => {
               el.addEventListener('click', (e) => {
                 e.stopPropagation();
                 const name = el.getAttribute('data-name');
                 if (!name || selected.indexOf(name) >= 0) return;
                 selected.push(name);
                 const span = document.createElement('span');
                 span.className = 'susar-select-selection-item';
                 span.setAttribute('title', name);
                 span.textContent = name;
                 tags.appendChild(span);
               });
             });
             document.addEventListener('keydown', (e) => {
               if (e.key === 'Escape') dd.style.display = 'none';
             });
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("将「化合物」选择为「甲」和「乙」");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
            });
            expect(aiAct).not.toHaveBeenCalled();
            const titles = await page
              .locator(".susar-select-selection-item")
              .evaluateAll((els) => els.map((el) => el.getAttribute("title")));
            expect(titles).toEqual(["甲", "乙"]);
            expect(await page.locator("#dd").isVisible()).toBe(false);
          },
        );
      },
      30_000,
    );

    it(
      "dropdown types filter then picks unique virtual option",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <input id="proj-search" type="search"
                       class="susar-select-selection-search-input"
                       style="min-width:48px;min-height:20px" />
                     <span id="proj-shown">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div id="opts"></div>
           </div>
           <script>
             const all = [
               { id: 'CES01', label: 'CES01' },
               { id: 'CES02', label: 'CES02' },
               { id: '219606', label: '219606 项目A' },
             ];
             let q = '';
             const render = () => {
               const list = q
                 ? all.filter((x) => x.label.indexOf(q) >= 0)
                 : all.slice(0, 2);
               document.getElementById('opts').innerHTML = list.map((x) =>
                 '<div class="susar-select-item" role="option" data-id="' +
                 x.id + '">' + x.label + '</div>'
               ).join('');
               document.querySelectorAll('.susar-select-item').forEach((el) => {
                 el.onclick = () => {
                   document.getElementById('proj-shown').textContent = el.textContent;
                   document.getElementById('dd').style.display = 'none';
                 };
               });
             };
             // rc-select/antd opens on mousedown, not HTMLElement.click().
             document.getElementById('proj-sel').addEventListener('mousedown', () => {
               document.getElementById('dd').style.display = 'block';
               render();
             });
             document.getElementById('proj-search').addEventListener('input', (e) => {
               q = e.target.value;
               render();
             });
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act(
              "在弹窗中操作「项目」选择框：打开选项并明确选择试验编号 219606",
            );
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#proj-shown").innerText()).toBe(
              "219606 项目A",
            );
          },
        );
      },
      30_000,
    );

    it(
      "does not type the option into search when the list never opens",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <input id="proj-search" type="search"
                       class="susar-select-selection-search-input"
                       style="min-width:48px;min-height:20px" />
                     <span id="proj-shown">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act(
                "在弹窗中操作「项目」选择框：打开选项并明确选择试验编号 219606",
              ),
            ).rejects.toThrow(/未找到下拉字段「项目」或选项/);
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#proj-search").inputValue()).toBe("");
            expect(await page.locator("#proj-shown").innerText()).toBe("请选择");
          },
        );
      },
      30_000,
    );

    it(
      "does not pick 类型 option that covers the 项目 selector",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务" style="position:relative;padding:16px">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>类型</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="type-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <span class="susar-select-selection-item" id="type-shown"
                       title="按项目生成中心任务">按项目生成中心任务</span>
                   </div>
                 </div>
               </div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:32px;padding:4px;border:1px solid #ccc">
                     <span id="proj-shown">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="type-dd"
             style="position:fixed;z-index:10000;background:#fff;border:1px solid #999">
             <div class="susar-select-item" role="option" id="opt-comp">按化合物生成中心任务</div>
             <div class="susar-select-item" role="option">按项目生成中心任务</div>
           </div>
           <div class="susar-select-dropdown" id="proj-dd" style="display:none">
             <div class="susar-select-item" role="option" title="219606">219606</div>
           </div>
           <script>
             const cover = () => {
               const r = document.getElementById('proj-sel').getBoundingClientRect();
               const dd = document.getElementById('type-dd');
               dd.style.left = r.left + 'px';
               dd.style.top = r.top + 'px';
               dd.style.width = Math.max(r.width, 200) + 'px';
             };
             cover();
             document.getElementById('opt-comp').onclick = () => {
               document.getElementById('type-shown').textContent = '按化合物生成中心任务';
               document.getElementById('type-shown').setAttribute('title', '按化合物生成中心任务');
             };
             document.getElementById('proj-sel').addEventListener('mousedown', () => {
               document.getElementById('type-dd').style.display = 'none';
               document.getElementById('proj-dd').style.display = 'block';
             });
             document.querySelectorAll('#proj-dd .susar-select-item').forEach((el) => {
               el.onclick = () => {
                 document.getElementById('proj-shown').textContent = el.getAttribute('title');
                 document.getElementById('proj-dd').style.display = 'none';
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
            await ui.act(
              "在弹窗中操作「项目」选择框：打开选项并明确选择试验编号 219606",
            );
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#type-shown").innerText()).toBe(
              "按项目生成中心任务",
            );
            expect(await page.locator("#proj-shown").innerText()).toBe("219606");
          },
        );
      },
      30_000,
    );

    it(
      "nested listbox + option-content is still one unique option (212358)",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务的项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <input type="search" class="susar-select-selection-search-input"
                       style="opacity:0;width:0;height:0;border:0;padding:0" />
                     <span id="proj-shown">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div role="listbox">
               <div class="susar-select-item susar-select-item-option" role="option" title="224295">
                 <div class="susar-select-item-option-content">224295</div>
               </div>
               <div class="susar-select-item susar-select-item-option" role="option" title="212358">
                 <div class="susar-select-item-option-content">212358</div>
               </div>
               <div class="susar-select-item susar-select-item-option" role="option" title="300383">
                 <div class="susar-select-item-option-content">300383</div>
               </div>
             </div>
           </div>
           <div role="listbox" id="proj_list" style="width:0;height:0;overflow:hidden">
             <div role="option" aria-label="224295">p224295</div>
             <div role="option" aria-label="212358">p212358</div>
             <div role="option" aria-label="300383">p300383</div>
           </div>
           <script>
             document.getElementById('proj-sel').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
             document.querySelectorAll('#dd [role=option]').forEach((el) => {
               el.onclick = (e) => {
                 e.stopPropagation();
                 document.getElementById('proj-shown').textContent =
                   el.getAttribute('title') || '';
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
            await ui.act(
              "在弹窗中操作「生成任务的项目」选择框：打开选项并明确选择试验编号 212358",
            );
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#proj-shown").innerText()).toBe("212358");
            expect(await page.getByRole("dialog").count()).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "project option without role=option is clicked by title (212358 on first page)",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务的项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">
                     <input type="search" class="susar-select-selection-search-input"
                       style="opacity:0;width:0;height:0;border:0;padding:0" />
                     <span id="proj-shown">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div class="susar-select-item susar-select-item-option" title="8ac08253">
               <div class="susar-select-item-option-content">8ac08253</div>
             </div>
             <div class="susar-select-item susar-select-item-option" title="224295">
               <div class="susar-select-item-option-content">224295</div>
             </div>
             <div class="susar-select-item susar-select-item-option" title="212358">
               <div class="susar-select-item-option-content">212358</div>
             </div>
             <div class="susar-select-item susar-select-item-option" title="300383">
               <div class="susar-select-item-option-content">300383</div>
             </div>
           </div>
           <script>
             document.getElementById('proj-sel').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
             document.querySelectorAll('#dd .susar-select-item-option').forEach((el) => {
               el.onclick = (e) => {
                 e.stopPropagation();
                 document.getElementById('proj-shown').textContent =
                   el.getAttribute('title') || '';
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
            const started = Date.now();
            await ui.act(
              "在弹窗中操作「生成任务的项目」选择框：打开选项并明确选择试验编号 212358",
            );
            expect(Date.now() - started).toBeLessThan(5000);
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#proj-shown").innerText()).toBe("212358");
          },
        );
      },
      30_000,
    );

    it(
      "two sibling options with the same name stay ambiguous (no .first())",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务的项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="proj-sel"
                     style="min-height:24px;padding:4px;border:1px solid #ccc">请选择</div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div role="listbox">
               <div class="susar-select-item" role="option">212358 项目A</div>
               <div class="susar-select-item" role="option">212358 项目B</div>
             </div>
           </div>
           <script>
             document.getElementById('proj-sel').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act(
                "在弹窗中操作「生成任务的项目」选择框：打开选项并明确选择试验编号 212358",
              ),
            ).rejects.toThrow(/匹配到多个下拉选项|不会回退视觉模型/);
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
              fallbackReason: "ambiguous-locator",
            });
          },
        );
      },
      30_000,
    );

    it(
      "date range picker clicks unique calendar cells with modelCalls=0",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>个例任务分发时间</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker susar-picker-range" id="range">
                   <div class="susar-picker-input">
                     <input id="start" readonly placeholder="开始日期" />
                   </div>
                   <div class="susar-picker-input">
                     <input id="end" readonly placeholder="结束日期" />
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-picker-dropdown" id="dd" style="display:none">
             <div class="susar-picker-header">
               <button type="button" class="susar-picker-header-prev-btn" id="prev">‹</button>
               <span id="hdr">2026年 8月</span>
               <button type="button" class="susar-picker-header-next-btn" id="next">›</button>
             </div>
             <table><tbody><tr id="cells"></tr></tbody></table>
           </div>
           <script>
             let month = 8;
             const render = () => {
               document.getElementById('hdr').textContent = '2026年 ' + month + '月';
               const mm = String(month).padStart(2, '0');
               document.getElementById('cells').innerHTML =
                 '<td class="susar-picker-cell susar-picker-cell-in-view" title="2026-' + mm + '-01">1</td>' +
                 '<td class="susar-picker-cell susar-picker-cell-in-view" title="2026-' + mm + '-10">10</td>';
             };
             render();
             const open = () => { document.getElementById('dd').style.display = 'block'; };
             document.getElementById('start').onclick = open;
             document.getElementById('end').onclick = open;
             document.getElementById('prev').onclick = () => { month = Math.max(1, month - 1); render(); };
             document.getElementById('next').onclick = () => { month = Math.min(12, month + 1); render(); };
             document.getElementById('cells').addEventListener('click', (e) => {
               const td = e.target.closest('td');
               if (!td || !td.getAttribute('title')) return;
               const start = document.getElementById('start');
               const end = document.getElementById('end');
               if (!start.value) start.value = td.getAttribute('title');
               else {
                 end.value = td.getAttribute('title');
                 document.getElementById('dd').style.display = 'none';
               }
             });
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act(
              "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10（开始早于结束）",
            );
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "date-range",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#start").inputValue()).toBe("2026-07-01");
            expect(await page.locator("#end").inputValue()).toBe("2026-07-10");
            expect(await page.getByRole("dialog").count()).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "date range miss does not fall back to aiAct",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>个例任务分发时间</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker susar-picker-range">
                   <div class="susar-picker-input"><input readonly placeholder="开始日期" /></div>
                   <div class="susar-picker-input"><input readonly placeholder="结束日期" /></div>
                 </div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act(
                "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10",
              ),
            ).rejects.toThrow(/未找到日期|不会回退视觉模型/);
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "date-range",
              fallbackReason: "locator-miss",
            });
          },
        );
      },
      30_000,
    );

    it(
      "single DatePicker clicks unique calendar cell with modelCalls=0",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>报告日期</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker">
                   <div class="susar-picker-input">
                     <input id="day" readonly placeholder="请选择日期" />
                   </div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-picker-dropdown" id="dd" style="display:none">
             <div class="susar-picker-header">
               <button type="button" class="susar-picker-header-prev-btn" id="prev">‹</button>
               <span id="hdr">2026年 8月</span>
               <button type="button" class="susar-picker-header-next-btn" id="next">›</button>
             </div>
             <table><tbody><tr id="cells"></tr></tbody></table>
           </div>
           <script>
             let month = 8;
             const render = () => {
               document.getElementById('hdr').textContent = '2026年 ' + month + '月';
               const mm = String(month).padStart(2, '0');
               document.getElementById('cells').innerHTML =
                 '<td class="susar-picker-cell susar-picker-cell-in-view" title="2026-' + mm + '-01">1</td>';
             };
             render();
             document.getElementById('day').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
             document.getElementById('prev').onclick = () => { month = Math.max(1, month - 1); render(); };
             document.getElementById('next').onclick = () => { month = Math.min(12, month + 1); render(); };
             document.getElementById('cells').addEventListener('click', (e) => {
               const td = e.target.closest('td');
               if (!td || !td.getAttribute('title')) return;
               document.getElementById('day').value = td.getAttribute('title');
               document.getElementById('dd').style.display = 'none';
             });
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("将「报告日期」填 2026-07-01");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "date-picker",
            });
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#day").inputValue()).toBe("2026-07-01");
            expect(await page.getByRole("dialog").count()).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "DateTime picker clicks date + time columns + 确定, modelCalls=0",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="新增导出任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>开始时间</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker">
                   <div class="susar-picker-input">
                     <input id="start" readonly placeholder="请选择日期时间" />
                   </div>
                 </div>
               </div>
             </div>
             <button type="button" id="page-ok">确定</button>
           </div>
           <div class="susar-picker-dropdown" id="dd" style="display:none">
             <div class="susar-picker-datetime-panel">
               <table><tbody><tr id="cells"></tr></tbody></table>
               <div class="susar-picker-time-panel">
                 <ul class="susar-picker-time-panel-column" id="hours" style="height:80px;overflow:auto"></ul>
                 <ul class="susar-picker-time-panel-column" id="mins" style="height:80px;overflow:auto"></ul>
                 <ul class="susar-picker-time-panel-column" id="secs" style="height:80px;overflow:auto"></ul>
               </div>
             </div>
             <div class="susar-picker-footer">
               <span class="susar-picker-ok"><button type="button" id="ok">确 定</button></span>
             </div>
           </div>
           <script>
             window.__pageOk = 0;
             let pickedDate = '';
             let hh = '', mm = '', ss = '';
             const pad = (n) => String(n).padStart(2, '0');
             const fillCol = (id, max) => {
               const ul = document.getElementById(id);
               ul.innerHTML = '';
               for (let i = 0; i <= max; i++) {
                 const li = document.createElement('li');
                 li.textContent = pad(i);
                 li.style.height = '24px';
                 li.addEventListener('click', () => {
                   if (id === 'hours') hh = pad(i);
                   if (id === 'mins') mm = pad(i);
                   if (id === 'secs') ss = pad(i);
                 });
                 ul.appendChild(li);
               }
             };
             fillCol('hours', 23);
             fillCol('mins', 59);
             fillCol('secs', 59);
             document.getElementById('cells').innerHTML =
               '<td class="susar-picker-cell susar-picker-cell-in-view" title="2026-08-24">24</td>';
             document.getElementById('start').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
             document.getElementById('cells').addEventListener('click', (e) => {
               const td = e.target.closest('td');
               if (td && td.getAttribute('title')) pickedDate = td.getAttribute('title');
             });
             document.getElementById('ok').onclick = () => {
               if (pickedDate && hh && mm && ss) {
                 document.getElementById('start').value = pickedDate + ' ' + hh + ':' + mm + ':' + ss;
                 document.getElementById('dd').style.display = 'none';
               }
             };
             document.getElementById('page-ok').onclick = () => { window.__pageOk += 1; };
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("将「开始时间」填 2026-08-24 10:00:00");
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "date-time",
            });
            expect(await page.locator("#start").inputValue()).toBe(
              "2026-08-24 10:00:00",
            );
            expect(await page.evaluate("window.__pageOk")).toBe(0);
            expect(await page.getByRole("dialog").count()).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "DateTime miss does not fall back to aiAct",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>开始时间</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker">
                   <div class="susar-picker-input">
                     <input readonly placeholder="请选择日期时间" />
                   </div>
                 </div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act("将「开始时间」填 2026-08-24 10:00:00"),
            ).rejects.toThrow(/不会回退视觉模型/);
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("date-time");
          },
        );
      },
      30_000,
    );

    it(
      "single DatePicker miss does not fall back to aiAct",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>报告日期</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-picker">
                   <div class="susar-picker-input">
                     <input readonly placeholder="请选择日期" />
                   </div>
                 </div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(ui.act("将「报告日期」填 2026-07-01")).rejects.toThrow(
              /未找到日期|不会回退视觉模型/,
            );
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "date-picker",
              fallbackReason: "locator-miss",
            });
          },
        );
      },
      30_000,
    );

    it(
      "exact dropdown miss does not fall back to aiAct",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>化合物</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector" id="comp-sel">请选择</div>
                 </div>
               </div>
             </div>
           </div>
           <div class="susar-select-dropdown" id="dd" style="display:none">
             <div class="susar-select-item" role="option">丙</div>
           </div>
           <script>
             document.getElementById('comp-sel').onclick = () => {
               document.getElementById('dd').style.display = 'block';
             };
           </script>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act("将「化合物」选择为「甲」和「乙」"),
            ).rejects.toThrow(/未找到下拉|不会回退视觉模型/);
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dropdown-select",
              fallbackReason: "locator-miss",
            });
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

    it(
      "assertDom fields.error reads form-item-explain even when scrolled out",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务"
             style="height:80px;overflow:auto">
             <div class="susar-form-item susar-form-item-has-error">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <div class="susar-select"><div class="susar-select-selector">请选择</div></div>
                 <div class="susar-form-item-explain susar-form-item-explain-error" role="alert">请选择项目</div>
               </div>
             </div>
             <div class="susar-form-item" style="margin-top:200px">
               <div class="susar-form-item-label"><label>类型</label></div>
               <div class="susar-form-item-control">
                 <input class="susar-input" value="按项目生成中心任务" />
               </div>
             </div>
             <div class="susar-form-item susar-form-item-has-error" style="margin-top:200px">
               <div class="susar-form-item-label"><label>汇总文件要求</label></div>
               <div class="susar-form-item-control">
                 <label class="susar-checkbox-wrapper">邮件</label>
                 <div class="susar-form-item-explain susar-form-item-explain-error">必填</div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assertDom({
              scope: "生成任务",
              fields: [
                { name: "项目", error: true },
                { name: "汇总文件要求", error: true },
                { name: "类型", error: false },
              ],
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toMatchObject({
              backend: "playwright",
              modelCalls: 0,
            });
            await expect(
              ui.assertDom({
                fields: [{ name: "类型", error: true }],
              }),
            ).rejects.toThrow(/类型.*校验失败/);
          },
        );
      },
      30_000,
    );

    it(
      "assert 弹出弹窗字段清单 uses required class, not aiAssert",
      async () => {
        const html = `<!doctype html>
           <div role="dialog" aria-label="新增">
             <div class="susar-form-item">
               <div class="susar-form-item-label">
                 <label class="susar-form-item-required">名称</label>
               </div>
               <input class="susar-input" />
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label">
                 <label class="susar-form-item-required">导出类型</label>
               </div>
               <div class="susar-select"><div class="susar-select-selector">请选择</div></div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>化合物</label></div>
               <div class="susar-select"><div class="susar-select-selector">请选择</div></div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>描述</label></div>
               <textarea class="susar-input"></textarea>
             </div>
           </div>`;
        await withHtml(html, async (page) => {
          const aiAssert = vi.fn(async () => undefined);
          const ui = makeDriver(
            page,
            "playwright_first",
            stubAgent({ aiAssert }),
          );
          const sentence =
            "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填";
          await expect(ui.assert({ instruction: sentence })).rejects.toThrow(
            /化合物.*必填/,
          );
          expect(aiAssert).not.toHaveBeenCalled();
          expect(ui.getLastExec()).toEqual({
            backend: "playwright",
            modelCalls: 0,
            strategy: "dialog-fields",
          });
        });
        await withHtml(
          html.replace(
            "<label>化合物</label>",
            '<label class="susar-form-item-required">化合物</label>',
          ),
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assert({
              instruction:
                "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("dialog-fields");
          },
        );
      },
      30_000,
    );

    it(
      "assert 弹窗关闭 waits for dialog gone and toast, not a screenshot",
      async () => {
        await withHtml(
          `<!doctype html>
           <div id="root">
             <div role="dialog" aria-label="新增" class="susar-modal">弹窗</div>
             <div class="susar-modal-wrap" style="display:block">mask</div>
           </div>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            const pending = ui.assert({
              instruction: "弹窗关闭，提示「新增成功」",
            });
            await new Promise((r) => setTimeout(r, 80));
            await page.evaluate(`(() => {
              document.querySelector("[role='dialog']")?.remove();
              document.querySelector(".susar-modal-wrap")?.remove();
              const toast = document.createElement("div");
              toast.className = "susar-message-notice";
              toast.textContent = "新增成功";
              document.body.appendChild(toast);
            })()`);
            await pending;
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "dismiss-result",
            });
          },
        );
      },
      30_000,
    );

    it(
      "act 将「搜索框」输入为 fills Input.Search and does not press Enter",
      async () => {
        await withHtml(
          `<!doctype html>
           <span class="susar-input-search susar-input-affix-wrapper">
             <input class="susar-input" placeholder="请输入名称" value="" />
             <button type="button" class="susar-input-search-button">搜</button>
           </span>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__enter = 0;
              document.querySelector("input")?.addEventListener("keydown", (e) => {
                if (e.key === "Enter") window.__enter += 1;
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("将「搜索框」输入为「自动化测试-周度」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("text-input");
            const value = await page.locator("input.susar-input").inputValue();
            expect(value).toBe("自动化测试-周度");
            expect(await page.evaluate("window.__enter")).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「搜索图标」 clicks the Input.Search button, not a named 搜索图标",
      async () => {
        await withHtml(
          `<!doctype html>
           <span class="susar-input-search susar-input-affix-wrapper">
             <input class="susar-input" placeholder="请输入名称" value="自动化测试-周度" />
             <button type="button" class="susar-input-search-button" id="search-btn">
               <span class="anticon anticon-search" aria-label="search"></span>
             </button>
           </span>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__clicked = 0;
              document.getElementById("search-btn")?.addEventListener("click", () => {
                window.__clicked += 1;
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「搜索图标」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("quoted-click");
            expect(await page.evaluate("window.__clicked")).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「搜索图标」 with no button presses Enter in the search input",
      async () => {
        await withHtml(
          `<!doctype html>
           <span class="susar-input-search">
             <input class="susar-input" placeholder="请输入名称" />
           </span>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__enter = 0;
              document.querySelector("input")?.addEventListener("keydown", (e) => {
                if (e.key === "Enter") window.__enter += 1;
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「搜索图标」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.evaluate("window.__enter")).toBe(1);
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「导出类型」列筛选 clicks the column trigger, not 漏斗图标 text",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">名称</span>
                       </th>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">导出类型</span>
                         <span role="button" class="susar-table-filter-trigger" id="type-filter" title="筛选" style="display:inline-block;width:16px;height:16px"></span>
                       </th>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">化合物</span>
                         <span role="button" class="susar-table-filter-trigger" id="compound-filter" title="筛选" style="display:inline-block;width:16px;height:16px"></span>
                       </th>
                     </tr>
                   </thead>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row">
                       <td>自动化测试-周度</td>
                       <td>周度存档</td>
                       <td>A1</td>
                     </tr>
                     <tr class="susar-table-row">
                       <td>自动化测试-月度</td>
                       <td>月度存档</td>
                       <td>A10</td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>
           <div class="susar-dropdown">
             <div class="susar-table-filter-dropdown" id="filter-panel" style="display:none;position:relative;z-index:20;padding:8px;background:#fff">
               <label class="susar-checkbox-wrapper">
                 <input type="checkbox" />周度存档
               </label>
               <label class="susar-checkbox-wrapper">
                 <input type="checkbox" />月度存档
               </label>
               <div class="susar-table-filter-dropdown-btns">
                 <button type="button" id="reset-btn">重置</button>
                 <button type="button" id="ok-btn">确定</button>
               </div>
             </div>
           </div>
           <button type="button" id="page-ok">确定</button>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__type = 0;
              window.__compound = 0;
              window.__ok = 0;
              window.__pageOk = 0;
              const trigger = document.getElementById("type-filter");
              const panel = document.getElementById("filter-panel");
              trigger?.addEventListener("click", () => {
                window.__type += 1;
                trigger.classList.add("susar-dropdown-open");
                trigger.setAttribute("aria-expanded", "true");
                if (panel) panel.style.display = "block";
              });
              document.getElementById("compound-filter")?.addEventListener("click", () => {
                window.__compound += 1;
              });
              document.getElementById("ok-btn")?.addEventListener("click", () => {
                window.__ok += 1;
                trigger?.classList.remove("susar-dropdown-open");
                trigger?.setAttribute("aria-expanded", "false");
                if (panel) panel.style.display = "none";
              });
              document.getElementById("page-ok")?.addEventListener("click", () => {
                window.__pageOk += 1;
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「导出类型」列筛选");
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("column-filter");
            expect(await page.evaluate("window.__type")).toBe(1);
            expect(await page.evaluate("window.__compound")).toBe(0);
            await ui.act("点击「导出类型」列筛选");
            expect(await page.evaluate("window.__type")).toBe(1);
            await ui.act("勾选「周度存档」");
            expect(ui.getLastExec()?.strategy).toBe("checkbox");
            await ui.act("点击「确定」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.evaluate("window.__ok")).toBe(1);
            expect(await page.evaluate("window.__pageOk")).toBe(0);
            await ui.act("点击「导出类型」列筛选");
            expect(await page.evaluate("window.__type")).toBe(2);
            await ui.act("勾选「月度存档」");
            expect(ui.getLastExec()?.strategy).toBe("checkbox");
            await expect(ui.act("点击「漏斗图标」")).rejects.toThrow(/列筛选/);
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "act 将「筛选项搜索」输入为 fills the filter panel, not the list search",
      async () => {
        await withHtml(
          `<!doctype html>
           <span class="susar-input-search">
             <input class="susar-input" id="list-search" placeholder="请输入名称" />
           </span>
           <div class="susar-table-filter-dropdown" id="filter-panel" style="padding:8px">
             <div class="susar-table-filter-dropdown-search">
               <input id="filter-search" placeholder="在筛选项中搜索" />
             </div>
             <label class="susar-checkbox-wrapper"><input type="checkbox" />A10</label>
             <button type="button">确定</button>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__enter = 0;
              document.getElementById("filter-search")?.addEventListener("keydown", (e) => {
                if (e.key === "Enter") window.__enter += 1;
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("在「在筛选项中搜索」输入「A10」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.locator("#filter-search").inputValue()).toBe("A10");
            expect(await page.locator("#list-search").inputValue()).toBe("");
            expect(await page.evaluate("window.__enter")).toBe(0);
            await ui.act("将「筛选项搜索」清空");
            expect(await page.locator("#filter-search").inputValue()).toBe("");
          },
        );
      },
      30_000,
    );

    it(
      "act 将「筛选项搜索」输入为 throws if the filter panel is closed",
      async () => {
        await withHtml(
          `<!doctype html>
           <span class="susar-input-search">
             <input class="susar-input" placeholder="请输入名称" />
           </span>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act("将「筛选项搜索」输入为「A10」"),
            ).rejects.toThrow(/列筛选/);
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「导出类型」列筛选 still opens when the trigger looks open but the panel is gone",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table-container">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th>
                     <span class="susar-table-column-title">导出类型</span>
                     <span role="button" class="susar-table-filter-trigger susar-dropdown-open susar-table-filter-trigger-active" id="type-filter" aria-expanded="true" title="筛选" style="display:inline-block;width:16px;height:16px"></span>
                   </th>
                 </tr>
               </thead>
             </table>
           </div>
           <div class="susar-dropdown">
             <div class="susar-table-filter-dropdown" id="filter-panel" style="display:none;padding:8px">
               <label class="susar-checkbox-wrapper"><input type="checkbox" />月度存档</label>
               <div class="susar-table-filter-dropdown-btns">
                 <button type="button">确定</button>
               </div>
             </div>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__type = 0;
              const trigger = document.getElementById("type-filter");
              const panel = document.getElementById("filter-panel");
              trigger?.addEventListener("click", () => {
                window.__type += 1;
                if (panel) panel.style.display = "block";
              });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「导出类型」列筛选");
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.evaluate("window.__type")).toBe(1);
            await ui.act("勾选「月度存档」");
            expect(ui.getLastExec()?.strategy).toBe("checkbox");
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「导出类型」列筛选 throws on two tables, does not fall back to VL",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table-container">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th>
                     <span class="susar-table-column-title">导出类型</span>
                     <span class="susar-table-filter-trigger" style="display:inline-block;width:16px;height:16px"></span>
                   </th>
                 </tr>
               </thead>
             </table>
           </div>
           <div class="susar-table-container">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th>
                     <span class="susar-table-column-title">导出类型</span>
                     <span class="susar-table-filter-trigger" style="display:inline-block;width:16px;height:16px"></span>
                   </th>
                 </tr>
               </thead>
             </table>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(ui.act("点击「导出类型」列筛选")).rejects.toThrow(
              /多个/,
            );
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "assert 列表均为 matches exact column values, not substring",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">导出类型</span>
                         <span class="susar-table-filter-trigger" title="筛选"></span>
                       </th>
                     </tr>
                   </thead>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">周度存档</td>
                     </tr>
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">月度存档</td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assert({
              instruction:
                "列表「导出类型」均为「周度存档」或「月度存档」",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("list-filter");
            await page.evaluate(`(() => {
              const cell = document.querySelector(".susar-table-body td");
              if (cell) cell.textContent = "年度存档";
            })()`);
            await expect(
              ui.assert({
                instruction:
                  "列表「导出类型」均为「周度存档」或「月度存档」",
              }),
            ).rejects.toThrow(/年度存档/);
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "assert 列表第一行 reads the header cell, not the second row",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell">名称</th>
                       <th class="susar-table-cell">任务列表</th>
                     </tr>
                   </thead>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-measure-row">
                       <td></td><td>2</td>
                     </tr>
                   </tbody>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">自动化测试-周度</td>
                       <td class="susar-table-cell">0</td>
                     </tr>
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">测试周度</td>
                       <td class="susar-table-cell">2</td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assert({
              instruction: "列表第一行「任务列表」为 0",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("first-row");
            await expect(
              ui.assert({ instruction: "列表第一行「任务列表」为 4" }),
            ).rejects.toThrow(/实际为「0」/);
            expect(aiAssert).not.toHaveBeenCalled();
            await page.evaluate(`(() => {
              const toast = document.createElement("div");
              toast.className = "susar-message-notice";
              toast.textContent = "新增成功";
              document.body.appendChild(toast);
            })()`);
            await ui.assert({
              instruction:
                "弹窗关闭，提示「新增成功」，列表第一行出现该数据，任务列表数字为 0",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("first-row");
          },
        );
      },
      30_000,
    );

    it(
      "assert row-cell 加 1 uses the pre-click snapshot, not a form field",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell"><span class="susar-table-column-title">名称</span></th>
                       <th class="susar-table-cell"><span class="susar-table-column-title">任务列表</span></th>
                       <th class="susar-table-cell"><span class="susar-table-column-title">操作</span></th>
                     </tr>
                   </thead>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row" data-row-key="week">
                       <td class="susar-table-cell">自动化测试-周度</td>
                       <td class="susar-table-cell">9</td>
                       <td class="susar-table-cell"></td>
                     </tr>
                     <tr class="susar-table-row" data-row-key="month">
                       <td class="susar-table-cell">自动化测试-月度</td>
                       <td class="susar-table-cell" id="month-count">0</td>
                       <td class="susar-table-cell">
                         <button type="button" class="susar-btn" id="plus"
                           aria-label="新增导出任务" style="width:16px;height:16px"></button>
                       </td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              document.getElementById("plus")?.addEventListener("click", () => {
                const cell = document.getElementById("month-count");
                if (cell) cell.textContent = String(Number(cell.textContent || "0") + 1);
              });
            })()`);
            const aiAssert = vi.fn(async () => undefined);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert, aiAct }),
            );
            await expect(
              ui.assert({
                instruction:
                  "「名称」为「自动化测试-月度」的任务列表数字加1",
              }),
            ).rejects.toThrow(/没有上一次/);
            expect(aiAssert).not.toHaveBeenCalled();
            await ui.assert({
              instruction: "「名称」为「自动化测试-月度」的「任务列表」为 0",
            });
            expect(ui.getLastExec()?.strategy).toBe("row-cell");
            await ui.act(
              "点击「名称」为「自动化测试-月度」的「新增导出任务」",
            );
            expect(aiAct).not.toHaveBeenCalled();
            await ui.assert({
              instruction: "「名称」为「自动化测试-月度」的「任务列表」加 1",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("row-cell");
            await page.evaluate(`(() => {
              const toast = document.createElement("div");
              toast.className = "susar-message-notice";
              toast.textContent = "保存成功";
              document.body.appendChild(toast);
            })()`);
            await ui.act(
              "点击「名称」为「自动化测试-月度」的「新增导出任务」",
            );
            await ui.assert({
              instruction:
                "弹窗关闭，提示「保存成功」，「名称」为「自动化测试-月度」的任务列表数字加1",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("row-cell");
          },
        );
      },
      30_000,
    );

    it(
      "assert 列表均含 / 不只含 reads name cells and pagination, not VL",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell">名称</th>
                       <th class="susar-table-cell">任务列表</th>
                     </tr>
                   </thead>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">自动化测试-月度</td>
                       <td class="susar-table-cell">0</td>
                     </tr>
                     <tr class="susar-table-row">
                       <td class="susar-table-cell">自动化测试-周度</td>
                       <td class="susar-table-cell">0</td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>
           <ul class="susar-pagination">
             <li class="susar-pagination-item susar-pagination-item-1 susar-pagination-item-active">1</li>
           </ul>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await ui.assert({
              instruction: "列表「名称」不只含「自动化测试-周度」",
            });
            expect(aiAssert).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("list-filter");
            await ui.assert({ instruction: "分页在第 1 页" });
            await expect(
              ui.assert({
                instruction: "列表「名称」均含「自动化测试-周度」",
              }),
            ).rejects.toThrow(/均应含/);
            expect(aiAssert).not.toHaveBeenCalled();
            await page.evaluate(`(() => {
              const first = document.querySelector(".susar-table-body td");
              if (first) first.textContent = "自动化测试-周度-2";
            })()`);
            await ui.assert({
              instruction:
                "列表「名称」均含「自动化测试-周度」；分页在第 1 页",
            });
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "assert 弹窗关闭 throws if the dialog stays open",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="新增">仍开着</div>
           <div class="susar-modal-wrap">mask</div>`,
          async (page) => {
            const aiAssert = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAssert }),
            );
            await expect(
              ui.assert({ instruction: "弹窗关闭" }),
            ).rejects.toThrow(/弹窗应关闭/);
            expect(aiAssert).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "act DOM断言 leftover runs assertDom not aiAct",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务的中心名称</label></div>
               <div class="susar-form-item-control">
                 <input class="susar-input susar-input-disabled" disabled value="中心A" />
               </div>
             </div>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("DOM断言 scope=生成任务 field=生成任务的中心名称");
            expect(ui.getLastExec()).toEqual({
              backend: "playwright",
              modelCalls: 0,
              strategy: "assertDom",
            });
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "assertDom fields ignores nested form-item-row/control (antd) for 生成任务类型",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item susar-form-item-horizontal">
               <div class="susar-row susar-form-item-row">
                 <div class="susar-col susar-form-item-label">
                   <label title="类型">类型</label>
                 </div>
                 <div class="susar-col susar-form-item-control">
                   <div class="susar-form-item-control-input">
                     <div class="susar-select susar-select-single">
                       <div class="susar-select-selector">
                         <span class="susar-select-selection-item">按项目生成中心任务</span>
                       </div>
                     </div>
                   </div>
                 </div>
               </div>
             </div>
             <div class="susar-form-item susar-form-item-horizontal">
               <div class="susar-row susar-form-item-row">
                 <div class="susar-col susar-form-item-label">
                   <label title="生成任务类型">生成任务类型</label>
                 </div>
                 <div class="susar-col susar-form-item-control">
                   <div class="susar-form-item-control-input">
                     <div class="susar-form-item-control-input-content">
                       <input class="susar-input susar-input-disabled"
                         disabled value="汇总分发" />
                     </div>
                   </div>
                 </div>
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
          },
        );
      },
      30_000,
    );

    it(
      "assertDom fields still refuses two real fields with the same label",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog">
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务类型</label></div>
               <input class="susar-input" value="汇总分发" />
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>生成任务类型</label></div>
               <input class="susar-input" value="个例分发" />
             </div>
           </div>`,
          async (page) => {
            const ui = makeDriver(page, "midscene_only", stubAgent({}));
            await expect(
              ui.assertDom({
                fields: [{ name: "生成任务类型", value: "汇总分发" }],
              }),
            ).rejects.toThrow(/匹配到多个控件/);
          },
        );
      },
      30_000,
    );

    it(
      "assertDom fields reads susar-select selection-item, not empty search input",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog" aria-label="生成任务">
             <div class="susar-form-item">
               <div class="susar-form-item-label">
                 <label for="type-search">类型</label>
               </div>
               <div class="susar-form-item-control">
                 <div class="susar-select susar-select-single">
                   <div class="susar-select-selector">
                     <span class="susar-select-selection-search">
                       <input id="type-search" type="search"
                         class="susar-select-selection-search-input"
                         role="combobox" value="" />
                     </span>
                     <span class="susar-select-selection-item"
                       title="按项目生成中心任务">按项目生成中心任务</span>
                   </div>
                 </div>
               </div>
             </div>
             <div class="susar-form-item">
               <div class="susar-form-item-label"><label>项目</label></div>
               <div class="susar-form-item-control">
                 <input class="susar-input" value="219606" />
               </div>
             </div>
           </div>`,
          async (page) => {
            const ui = makeDriver(page, "midscene_only", stubAgent({}));
            await ui.assertDom({
              scope: "生成任务",
              mustShow: ["类型"],
              fields: [
                { name: "类型", value: "按项目生成中心任务" },
              ],
            });
            expect(ui.getLastExec()?.backend).toBe("playwright");
            expect(ui.getLastExec()?.modelCalls).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "assertDom fields treats select placeholder as empty",
      async () => {
        await withHtml(
          `<!doctype html>
           <div role="dialog">
             <div class="susar-form-item">
               <div class="susar-form-item-label">
                 <label for="type-search">类型</label>
               </div>
               <div class="susar-form-item-control">
                 <div class="susar-select">
                   <div class="susar-select-selector">
                     <input id="type-search" type="search"
                       class="susar-select-selection-search-input" value="" />
                     <span class="susar-select-selection-placeholder">请选择</span>
                   </div>
                 </div>
               </div>
             </div>
           </div>`,
          async (page) => {
            const ui = makeDriver(page, "midscene_only", stubAgent({}));
            await expect(
              ui.assertDom({
                fields: [{ name: "类型", value: "按项目生成中心任务" }],
              }),
            ).rejects.toThrow(/实际为「\(空\)」/);
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「名称」为「…」的「删除」 clicks that row, not the first",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table">
             <div class="susar-table-container">
               <div class="susar-table-header">
                 <table>
                   <thead class="susar-table-thead">
                     <tr>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">名称</span>
                       </th>
                       <th class="susar-table-cell">
                         <span class="susar-table-column-title">操作</span>
                       </th>
                     </tr>
                   </thead>
                 </table>
               </div>
               <div class="susar-table-body">
                 <table>
                   <tbody class="susar-table-tbody">
                     <tr class="susar-table-row">
                       <td>自动化测试-周度-副本</td>
                       <td>
                         <button type="button" class="susar-btn susar-btn-icon-only" id="del-copy" aria-label="删除" style="width:16px;height:16px"></button>
                       </td>
                     </tr>
                     <tr class="susar-table-row">
                       <td>自动化测试-周度</td>
                       <td>
                         <button type="button" class="susar-btn susar-btn-icon-only" id="del-week" aria-label="删除" style="width:16px;height:16px"></button>
                         <button type="button" class="susar-btn susar-btn-icon-only" id="dl-week" title="下载" style="width:16px;height:16px"></button>
                       </td>
                     </tr>
                   </tbody>
                 </table>
               </div>
             </div>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__delCopy = 0;
              window.__delWeek = 0;
              window.__dlWeek = 0;
              document.getElementById("del-copy")?.addEventListener("click", () => { window.__delCopy += 1; });
              document.getElementById("del-week")?.addEventListener("click", () => { window.__delWeek += 1; });
              document.getElementById("dl-week")?.addEventListener("click", () => { window.__dlWeek += 1; });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act("点击「名称」为「自动化测试-周度」的「删除」");
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("row-action");
            expect(await page.evaluate("window.__delWeek")).toBe(1);
            expect(await page.evaluate("window.__delCopy")).toBe(0);
            expect(await page.evaluate("window.__dlWeek")).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "act row-action clicks a Tooltip-only icon after hover",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table-container">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th><span class="susar-table-column-title">名称</span></th>
                   <th><span class="susar-table-column-title">操作</span></th>
                 </tr>
               </thead>
               <tbody class="susar-table-tbody">
                 <tr class="susar-table-row">
                   <td>自动化测试-周度</td>
                   <td>
                     <button type="button" class="susar-btn susar-btn-icon-only" id="edit" style="display:inline-block;width:24px;height:24px"></button>
                     <button type="button" class="susar-btn susar-btn-icon-only" id="plus" style="display:inline-block;width:24px;height:24px"></button>
                     <button type="button" class="susar-btn susar-btn-icon-only" id="del" style="display:inline-block;width:24px;height:24px"></button>
                   </td>
                 </tr>
               </tbody>
             </table>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__del = 0;
              window.__edit = 0;
              window.__plus = 0;
              const tipFor = (el, title) => {
                let tip = document.getElementById("baa-tip");
                if (!tip) {
                  tip = document.createElement("div");
                  tip.id = "baa-tip";
                  tip.className = "susar-tooltip";
                  tip.innerHTML = '<div class="susar-tooltip-inner" style="width:96px;height:20px"></div>';
                  document.body.appendChild(tip);
                }
                const inner = tip.querySelector(".susar-tooltip-inner");
                if (inner) inner.textContent = title;
                const r = el.getBoundingClientRect();
                tip.style.cssText =
                  "display:block;position:absolute;width:96px;height:20px;left:" +
                  Math.max(0, r.left + r.width / 2 - 48) + "px;top:" +
                  Math.max(0, r.top - 24) + "px";
                el.setAttribute("aria-describedby", "baa-tip");
              };
              const hide = (el) => {
                const tip = document.getElementById("baa-tip");
                if (tip) tip.style.display = "none";
                el?.removeAttribute("aria-describedby");
              };
              const bind = (id, title, key) => {
                const el = document.getElementById(id);
                el?.addEventListener("mouseenter", () => tipFor(el, title));
                el?.addEventListener("mouseleave", () => hide(el));
                el?.addEventListener("click", () => { window[key] += 1; });
              };
              bind("edit", "编辑", "__edit");
              bind("plus", "新增导出任务", "__plus");
              bind("del", "删除", "__del");
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act(
              "点击「名称」为「自动化测试-周度」的「新增导出任务」",
            );
            expect(aiAct).not.toHaveBeenCalled();
            expect(await page.evaluate("window.__plus")).toBe(1);
            expect(await page.evaluate("window.__edit")).toBe(0);
            expect(await page.evaluate("window.__del")).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "act row-action merges fixed-column clone rows of the same key",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table-container" id="main">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th><span class="susar-table-column-title">名称</span></th>
                   <th><span class="susar-table-column-title">操作</span></th>
                 </tr>
               </thead>
               <tbody class="susar-table-tbody">
                 <tr class="susar-table-row" data-row-key="week">
                   <td style="width:120px;height:32px">自动化测试-周度</td>
                   <td class="susar-table-cell" style="width:80px;height:32px">
                     <button type="button" id="plus-main" aria-label="新增导出任务" style="width:16px;height:16px"></button>
                   </td>
                 </tr>
               </tbody>
             </table>
           </div>
           <div class="susar-table-container" id="fixed">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th><span class="susar-table-column-title">名称</span></th>
                   <th><span class="susar-table-column-title">操作</span></th>
                 </tr>
               </thead>
               <tbody class="susar-table-tbody">
                 <tr class="susar-table-row" data-row-key="week">
                   <td style="width:120px;height:32px">自动化测试-周度</td>
                   <td class="susar-table-cell-fix-right" style="width:80px;height:32px">
                     <button type="button" id="plus-fixed" aria-label="新增导出任务" style="width:16px;height:16px"></button>
                   </td>
                 </tr>
               </tbody>
             </table>
           </div>`,
          async (page) => {
            await page.evaluate(`(() => {
              window.__main = 0;
              window.__fixed = 0;
              document.getElementById("plus-main")?.addEventListener("click", () => { window.__main += 1; });
              document.getElementById("plus-fixed")?.addEventListener("click", () => { window.__fixed += 1; });
            })()`);
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await ui.act(
              "点击「名称」为「自动化测试-周度」的「新增导出任务」",
            );
            expect(aiAct).not.toHaveBeenCalled();
            expect(ui.getLastExec()?.strategy).toBe("row-action");
            expect(await page.evaluate("window.__fixed")).toBe(1);
            expect(await page.evaluate("window.__main")).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "act row-action throws on two matching rows, does not fall back to VL",
      async () => {
        await withHtml(
          `<!doctype html>
           <div class="susar-table-container">
             <table>
               <thead class="susar-table-thead">
                 <tr>
                   <th><span class="susar-table-column-title">名称</span></th>
                   <th><span class="susar-table-column-title">操作</span></th>
                 </tr>
               </thead>
               <tbody class="susar-table-tbody">
                 <tr class="susar-table-row">
                   <td>自动化测试-周度</td>
                   <td>
                     <button type="button" aria-label="删除" style="width:16px;height:16px"></button>
                   </td>
                 </tr>
                 <tr class="susar-table-row">
                   <td>自动化测试-周度</td>
                   <td>
                     <button type="button" aria-label="删除" style="width:16px;height:16px"></button>
                   </td>
                 </tr>
               </tbody>
             </table>
           </div>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(
              ui.act("点击「名称」为「自动化测试-周度」的「删除」"),
            ).rejects.toThrow(/多行/);
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );

    it(
      "act 点击「删除」 hints at column-value row action",
      async () => {
        await withHtml(
          `<!doctype html>
           <button type="button">删除</button>
           <button type="button">删除</button>`,
          async (page) => {
            const aiAct = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiAct }),
            );
            await expect(ui.act("点击「删除」")).rejects.toThrow(
              /点击「名称」为/,
            );
            expect(aiAct).not.toHaveBeenCalled();
          },
        );
      },
      30_000,
    );
  },
);
