import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { chromium } from "playwright-core";
import type { PlaywrightAgent } from "@midscene/web/playwright";
import type { UiExecPolicy } from "@baa/ports";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MidsceneUiDriver, type MidsceneUiDriverOptions } from "./midscene-ui-driver.js";
import {
  runScrollUntil,
  scrollFailMessage,
} from "./scroll-into-view.js";

const SRC = fs.readFileSync(
  fileURLToPath(new URL("./scroll-into-view.ts", import.meta.url)),
  "utf8",
);

function canLaunchChromium(): boolean {
  try {
    const exe = chromium.executablePath();
    return Boolean(exe && fs.existsSync(exe));
  } catch {
    return false;
  }
}

const canLaunch = canLaunchChromium();

describe("scroll-into-view helpers (unit)", () => {
  it("does not write lastExec or setExec", () => {
    expect(SRC).not.toMatch(/\blastExec\b/);
    expect(SRC).not.toMatch(/\bsetExec\b/);
    expect(SRC).toMatch(/export async function runScrollUntil/);
    expect(SRC).toMatch(/Promise<UiStepExecMeta>/);
  });

  it("imports extractors from locators instead of copying them", () => {
    expect(SRC).toMatch(/from "\.\/locators\.js"/);
    expect(SRC).not.toMatch(/extractQuotedName/);
    expect(SRC).toMatch(/extractUntilRef/);
    expect(SRC).toMatch(/visibleCount/);
  });

  it("builds harvest-only failure text", () => {
    expect(
      scrollFailMessage({ until: "合同编号", target: "弹窗" }, "名称"),
    ).toMatch(/合同编号/);
    expect(
      scrollFailMessage({ until: "合同编号", target: "弹窗" }, "名称"),
    ).toMatch(/名称/);
  });
});

const model: MidsceneUiDriverOptions["model"] = {
  baseUrl: "https://example.com/v1",
  apiKey: "k",
  model: "m",
  family: "",
  source: "settings",
};

function stubAgent(overrides: Partial<PlaywrightAgent> = {}): PlaywrightAgent {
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

async function pageScrollTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    const document = (globalThis as unknown as { document: any }).document;
    return (document.scrollingElement || document.documentElement).scrollTop;
  });
}

function makeDriver(
  page: Page,
  execPolicy: UiExecPolicy,
  agent: PlaywrightAgent = stubAgent(),
): MidsceneUiDriver {
  class BrowserDriver extends MidsceneUiDriver {
    constructor() {
      super({
        getPage: () => page,
        model,
        runDir: path.join(os.tmpdir(), "baa-scroll-until"),
        execPolicy,
      });
    }
    protected override async ensureAgent(): Promise<PlaywrightAgent> {
      return agent;
    }
  }
  return new BrowserDriver();
}

const MODAL_CSS = `
  html, body { margin: 0; }
  .page-long { height: 4000px; background: #eee; }
  .ant-modal-wrap { position: fixed; inset: 0; overflow: hidden; background: rgba(0,0,0,.35); }
  .ant-modal { width: 420px; margin: 24px auto; background: #fff; }
  .ant-modal-body { height: 180px; overflow: auto; }
`;

function modalHtml(opts: {
  spacerPx?: number;
  wrapScroll?: boolean;
  field?: string;
  extraPage?: boolean;
}): string {
  const spacer = opts.spacerPx ?? 0;
  const field = opts.field ?? "合同编号";
  const wrapStyle = opts.wrapScroll
    ? "position:fixed;inset:0;overflow:auto;background:rgba(0,0,0,.35);"
    : "";
  const bodyStyle = opts.wrapScroll
    ? "overflow:visible;height:auto;"
    : "";
  return `<!doctype html><html><head><style>${MODAL_CSS}</style></head><body>
    ${opts.extraPage !== false ? `<div class="page-long" id="page-long">page behind</div>` : ""}
    <div class="ant-modal-wrap" style="${wrapStyle}">
      <div class="ant-modal" role="dialog" aria-modal="true">
        <div class="ant-modal-body" style="${bodyStyle}">
          ${spacer ? `<div id="pad" style="height:${spacer}px">pad</div>` : ""}
          <div>
            <label for="cno">${field}</label>
            <input id="cno" />
          </div>
        </div>
      </div>
    </div>
  </body></html>`;
}

function drawerHtml(spacerPx: number): string {
  return `<!doctype html><html><head><style>
    html, body { margin: 0; }
    .page-long { height: 4000px; }
    .ant-drawer.ant-drawer-open .ant-drawer-content {
      position: fixed; right: 0; top: 0; width: 400px; height: 100%; background: #fff;
    }
    .ant-drawer-body { height: 100%; overflow: auto; }
  </style></head><body>
    <div class="page-long">page behind</div>
    <div class="ant-drawer ant-drawer-open">
      <div class="ant-drawer-content">
        <div class="ant-drawer-body">
          <div style="height:${spacerPx}px">pad</div>
          <label for="cno">合同编号</label>
          <input id="cno" />
        </div>
      </div>
    </div>
  </body></html>`;
}

/** Default antd wrap (`overflow: auto`, not overflowing) + max-height body. */
function defaultAntdBodyScrollHtml(opts: {
  spacerPx: number;
  hiddenDuplicate?: boolean;
}): string {
  const hidden = opts.hiddenDuplicate
    ? `<div class="tab-pane" style="display:none">
         <label for="hidden-cno">合同编号</label>
         <input id="hidden-cno" />
       </div>`
    : "";
  return `<!doctype html><html><head><style>
    html, body { margin: 0; }
    .page-long { height: 4000px; background: #eee; }
    .ant-modal-wrap {
      position: fixed; inset: 0; overflow: auto;
      background: rgba(0,0,0,.35);
    }
    .ant-modal { width: 420px; margin: 24px auto; background: #fff; }
    .ant-modal-body { max-height: 180px; overflow: auto; }
  </style></head><body>
    <div class="page-long">page behind</div>
    <div class="ant-modal-wrap">
      <div class="ant-modal" role="dialog" aria-modal="true">
        <div class="ant-modal-body">
          ${hidden}
          ${opts.spacerPx ? `<div id="pad" style="height:${opts.spacerPx}px">pad</div>` : ""}
          <div class="tab-pane">
            <label for="cno">合同编号</label>
            <input id="cno" />
          </div>
        </div>
      </div>
    </div>
  </body></html>`;
}

function virtualHtml(): string {
  return `<!doctype html><html><head><style>
    html, body { margin: 0; }
    .ant-modal-wrap { position: fixed; inset: 0; overflow: hidden; }
    .ant-modal { width: 420px; margin: 24px auto; background: #fff; }
    .ant-modal-body { height: 200px; overflow: auto; }
    #list { height: 2000px; position: relative; }
    .row { height: 40px; line-height: 40px; }
  </style></head><body>
    <div class="ant-modal-wrap">
      <div class="ant-modal" role="dialog" aria-modal="true">
        <div class="ant-modal-body" id="scroller">
          <div id="list"></div>
        </div>
      </div>
    </div>
    <script>
      const scroller = document.getElementById("scroller");
      const list = document.getElementById("list");
      const ROW = 40;
      const TOTAL = 50;
      const TARGET = 40;
      function render() {
        const top = scroller.scrollTop;
        const start = Math.max(0, Math.floor(top / ROW) - 2);
        const end = Math.min(TOTAL, start + 12);
        list.innerHTML = "";
        for (let i = start; i < end; i++) {
          const row = document.createElement("div");
          row.className = "row";
          row.style.position = "absolute";
          row.style.top = (i * ROW) + "px";
          row.style.left = "0";
          row.style.right = "0";
          if (i === TARGET) {
            row.innerHTML = '<label for="cno">合同编号</label><input id="cno" />';
          } else {
            row.textContent = "row " + i;
          }
          list.appendChild(row);
        }
      }
      scroller.addEventListener("scroll", function () {
        requestAnimationFrame(render);
      });
      render();
    </script>
  </body></html>`;
}

describe.skipIf(!process.env.BAA_PW_BROWSER && !canLaunch)(
  "scroll-into-view browser",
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
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      try {
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        await fn(page);
      } finally {
        await page.close();
      }
    }

    it(
      "already in container viewport → already-visible and no VL",
      async () => {
        await withHtml(modalHtml({ spacerPx: 0 }), async (page) => {
          const aiScroll = vi.fn(async () => undefined);
          const ui = makeDriver(page, "playwright_first", stubAgent({ aiScroll }));
          await ui.scroll({
            target: "弹窗表单区域",
            until: "合同编号字段可见",
          });
          expect(ui.getLastExec()).toEqual({
            backend: "playwright",
            modelCalls: 0,
            strategy: "already-visible",
          });
          expect(aiScroll).not.toHaveBeenCalled();
          expect(
            await page.locator(".ant-modal-body").evaluate((el) => el.scrollTop),
          ).toBeLessThan(20);
        });
      },
      30_000,
    );

    it(
      "scrolls container scrollTop when content is taller than the modal body",
      async () => {
        await withHtml(modalHtml({ spacerPx: 900 }), async (page) => {
          const aiScroll = vi.fn(async () => undefined);
          const ui = makeDriver(page, "playwright_first", stubAgent({ aiScroll }));
          await ui.scroll({ target: "弹窗", until: "合同编号" });
          const exec = ui.getLastExec();
          expect(exec?.backend).toBe("playwright");
          expect(exec?.modelCalls).toBe(0);
          expect(aiScroll).not.toHaveBeenCalled();
          expect(
            await page.locator(".ant-modal-body").evaluate((el) => el.scrollTop),
          ).toBeGreaterThan(100);
        });
      },
      30_000,
    );

    it(
      "after rAF, virtual rows mount then become visible",
      async () => {
        await withHtml(virtualHtml(), async (page) => {
          const aiScroll = vi.fn(async () => undefined);
          const ui = makeDriver(page, "playwright_first", stubAgent({ aiScroll }));
          await ui.scroll({ target: "弹窗", until: "合同编号" });
          const exec = ui.getLastExec();
          expect(exec?.backend).toBe("playwright");
          expect(exec?.modelCalls).toBe(0);
          expect(exec?.strategy).toBe("incremental");
          expect(aiScroll).not.toHaveBeenCalled();
          expect(await page.locator("#cno").count()).toBe(1);
        });
      },
      30_000,
    );

    it(
      "dialog must not scroll the page behind",
      async () => {
        await withHtml(modalHtml({ spacerPx: 900, extraPage: true }), async (page) => {
          const ui = makeDriver(page, "playwright_first");
          await ui.scroll({ target: "弹窗", until: "合同编号" });
          expect(ui.getLastExec()?.backend).toBe("playwright");
          expect(await pageScrollTop(page)).toBe(0);
          expect(
            await page.locator(".ant-modal-body").evaluate((el) => el.scrollTop),
          ).toBeGreaterThan(100);
        });
      },
      30_000,
    );

    it(
      "default wrap overflow:auto loses to an overflowing max-height modal body",
      async () => {
        await withHtml(
          defaultAntdBodyScrollHtml({ spacerPx: 900 }),
          async (page) => {
            const aiScroll = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiScroll }),
            );
            await ui.scroll({ target: "弹窗", until: "合同编号" });
            expect(ui.getLastExec()?.backend).toBe("playwright");
            expect(ui.getLastExec()?.modelCalls).toBe(0);
            expect(aiScroll).not.toHaveBeenCalled();
            expect(
              await page.locator(".ant-modal-body").evaluate((el) => el.scrollTop),
            ).toBeGreaterThan(100);
            expect(
              await page.locator(".ant-modal-wrap").evaluate((el) => el.scrollTop),
            ).toBe(0);
            expect(await pageScrollTop(page)).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "hidden+visible duplicate uses the visible locator (no strict elementHandle throw)",
      async () => {
        await withHtml(
          defaultAntdBodyScrollHtml({ spacerPx: 0, hiddenDuplicate: true }),
          async (page) => {
            const aiScroll = vi.fn(async () => undefined);
            const ui = makeDriver(
              page,
              "playwright_first",
              stubAgent({ aiScroll }),
            );
            await ui.scroll({ target: "弹窗", until: "合同编号" });
            expect(ui.getLastExec()?.backend).toBe("playwright");
            expect(ui.getLastExec()?.modelCalls).toBe(0);
            expect(ui.getLastExec()?.strategy).toMatch(/already-visible|incremental/);
            expect(aiScroll).not.toHaveBeenCalled();
            expect(await page.locator("#cno").isVisible()).toBe(true);
          },
        );
      },
      30_000,
    );

    it(
      "uses .ant-modal-wrap as the scroller",
      async () => {
        await withHtml(
          modalHtml({ spacerPx: 1600, wrapScroll: true, extraPage: true }),
          async (page) => {
            const ui = makeDriver(page, "playwright_first");
            await ui.scroll({ target: "弹窗", until: "合同编号" });
            expect(ui.getLastExec()?.backend).toBe("playwright");
            expect(
              await page.locator(".ant-modal-wrap").evaluate((el) => el.scrollTop),
            ).toBeGreaterThan(100);
            expect(
              await page.locator(".ant-modal-body").evaluate((el) => el.scrollTop),
            ).toBe(0);
            expect(await pageScrollTop(page)).toBe(0);
          },
        );
      },
      30_000,
    );

    it(
      "scrolls a drawer shell without moving the page",
      async () => {
        await withHtml(drawerHtml(1600), async (page) => {
          const ui = makeDriver(page, "playwright_first");
          await ui.scroll({ target: "抽屉", until: "合同编号" });
          expect(ui.getLastExec()?.backend).toBe("playwright");
          expect(ui.getLastExec()?.modelCalls).toBe(0);
          expect(
            await page.locator(".ant-drawer-body").evaluate((el) => el.scrollTop),
          ).toBeGreaterThan(100);
          expect(await pageScrollTop(page)).toBe(0);
        });
      },
      30_000,
    );

    it(
      "runScrollUntil returns meta without writing driver lastExec",
      async () => {
        await withHtml(modalHtml({ spacerPx: 0 }), async (page) => {
          const ui = makeDriver(page, "playwright_first");
          const fallback = vi.fn(async (exec) => exec);
          const meta = await runScrollUntil(
            page,
            { target: "弹窗", until: "合同编号" },
            { backend: "midscene", modelCalls: 0, strategy: "aiScroll" },
            { fallbackMidscene: fallback, canEnsureAgent: () => true },
          );
          expect(ui.getLastExec()).toBeNull();
          expect(meta).toEqual({
            backend: "playwright",
            modelCalls: 0,
            strategy: "already-visible",
          });
          expect(fallback).not.toHaveBeenCalled();
        });
      },
      30_000,
    );

    it(
      "exhausted until falls back to midscene and returns playwright_then_midscene",
      async () => {
        await withHtml(modalHtml({ spacerPx: 0 }), async (page) => {
          const aiScroll = vi.fn(async () => undefined);
          const aiWaitFor = vi.fn(async () => undefined);
          const ui = makeDriver(
            page,
            "playwright_first",
            stubAgent({ aiScroll, aiWaitFor }),
          );
          await ui.scroll({ target: "弹窗", until: "不存在的字段XYZ" });
          expect(aiScroll).toHaveBeenCalledOnce();
          expect(ui.getLastExec()).toMatchObject({
            backend: "playwright_then_midscene",
            strategy: "aiScroll+aiWaitFor",
            fallbackReason: "until-not-in-dom-or-not-visible",
          });
        });
      },
      30_000,
    );
  },
);
