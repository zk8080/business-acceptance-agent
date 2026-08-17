import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import type {
  AssertDomParams,
  AssertParams,
  InputParams,
  QueryParams,
  ScrollParams,
  UiDriver,
  UiExecPolicy,
  UiStepExecMeta,
  WaitParams,
} from "@baa/ports";
import { PlaywrightAgent } from "@midscene/web/playwright";
import type { MidsceneConfig } from "./midscene-config.js";
import { midsceneModelConfigBag } from "./midscene-config.js";
import { runAssertDom } from "./dom-assert.js";
import { STAGE_DEFAULT } from "./exec-policy.js";
import {
  resolveHighConfidenceScrollContainer,
  runScrollUntil,
  scrollByDistance,
  scrollToExtreme,
} from "./scroll-into-view.js";

export interface MidsceneUiDriverOptions {
  /** Active page from CdpAttachProvider after session_ready */
  getPage: () => Page | null;
  model: MidsceneConfig;
  execPolicy?: UiExecPolicy;
  /**
   * Absolute path for Midscene run artifacts (reports under `<runDir>/report/`).
   * Maps to MIDSCENE_RUN_DIR for the agent lifetime.
   */
  runDir: string;
  /** Optional report file base name (without path). */
  reportFileName?: string;
  /** Suppress Midscene console report spam (default true → autoPrintReportMsg false). */
  quiet?: boolean;
  /**
   * Max Midscene aiAct replan cycles (default 40, or MIDSCENE_REPLANNING_CYCLE_LIMIT / BAA_MIDSCENE_REPLANNING_CYCLE_LIMIT).
   * Complex dropdown/dialog acts may need higher values.
   */
  replanningCycleLimit?: number;
}

const DEFAULT_REPLANNING_CYCLE_LIMIT = 40;

function resolveReplanningCycleLimit(
  explicit?: number,
): number {
  if (typeof explicit === "number" && explicit > 0) return Math.floor(explicit);
  const fromEnv =
    process.env.MIDSCENE_REPLANNING_CYCLE_LIMIT ||
    process.env.BAA_MIDSCENE_REPLANNING_CYCLE_LIMIT;
  if (fromEnv) {
    const n = Number(fromEnv);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return DEFAULT_REPLANNING_CYCLE_LIMIT;
}

/**
 * Real UiDriver backed by Midscene PlaywrightAgent on a CDP-attached page.
 */
export class MidsceneUiDriver implements UiDriver {
  private agent: PlaywrightAgent | null = null;
  private previousRunDir: string | undefined;
  private reportPath: string | null = null;
  private lastExec: UiStepExecMeta | null = null;
  private readonly options: MidsceneUiDriverOptions;

  constructor(options: MidsceneUiDriverOptions) {
    this.options = options;
  }

  /** Relative or absolute path to the Midscene HTML report, if generated. */
  getReportPath(): string | null {
    if (this.reportPath) return this.reportPath;
    if (this.agent?.reportFile) return this.agent.reportFile;
    return this.findLatestReport();
  }

  getLastExec(): UiStepExecMeta | null {
    return this.lastExec;
  }

  async act(instruction: string): Promise<void> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiAct",
    };
    try {
      const agent = await this.ensureAgent();
      exec = { backend: "midscene", modelCalls: 1, strategy: "aiAct" };
      try {
        await agent.aiAct(instruction);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (/replann|replanningCycleLimit|REPLANNING_CYCLE_LIMIT/i.test(message)) {
          throw new Error(
            `${message}\n` +
              `提示：单步 act 过复杂或控件难定位时会反复重规划。可 (1) 把 act 拆成更短的单动作；` +
              `(2) 提高 MIDSCENE_REPLANNING_CYCLE_LIMIT / BAA_MIDSCENE_REPLANNING_CYCLE_LIMIT（当前默认 ${DEFAULT_REPLANNING_CYCLE_LIMIT}）。\n` +
              `失败步骤文案：${instruction.slice(0, 200)}`,
          );
        }
        throw err;
      }
    } finally {
      this.lastExec = exec;
    }
  }

  async input(params: InputParams): Promise<void> {
    const holder: { exec: UiStepExecMeta } = {
      exec: { backend: "midscene", modelCalls: 0, strategy: "aiInput" },
    };
    try {
      const agent = await this.ensureAgent();
      const page = this.requirePage();

      // Empty text = clear field. Midscene aiInput('') is unreliable → DOM fallback.
      if (params.text === "") {
        await this.clearInputDom(page, agent, params.target, holder);
        return;
      }

      holder.exec = { backend: "midscene", modelCalls: 1, strategy: "aiInput" };
      await agent.aiInput(params.target, { value: params.text, mode: "replace" });
    } finally {
      this.lastExec = holder.exec;
    }
  }

  async assert(params: AssertParams): Promise<void> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiAssert",
    };
    try {
      const agent = await this.ensureAgent();
      exec = { backend: "midscene", modelCalls: 1, strategy: "aiAssert" };
      await agent.aiAssert(params.instruction);
    } finally {
      this.lastExec = exec;
    }
  }

  async assertDom(params: AssertDomParams): Promise<void> {
    let exec: UiStepExecMeta = { backend: "playwright", modelCalls: 0 };
    try {
      const page = this.requirePage();
      await runAssertDom(page, params);
    } finally {
      this.lastExec = exec;
    }
  }

  async query(params: QueryParams): Promise<string | null> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiString",
    };
    try {
      const agent = await this.ensureAgent();
      exec = { backend: "midscene", modelCalls: 1, strategy: "aiString" };
      const value = await agent.aiString(params.prompt);
      if (value === undefined || value === null) return null;
      const text = String(value).trim();
      return text.length ? text : null;
    } finally {
      this.lastExec = exec;
    }
  }

  async wait(params: WaitParams): Promise<void> {
    let exec: UiStepExecMeta = params.for
      ? { backend: "midscene", modelCalls: 0, strategy: "aiWaitFor" }
      : { backend: "playwright", modelCalls: 0 };
    try {
      if (params.for) {
        const agent = await this.ensureAgent();
        exec = { backend: "midscene", modelCalls: 1, strategy: "aiWaitFor" };
        await agent.aiWaitFor(params.for, {
          timeoutMs: params.ms && params.ms > 0 ? params.ms : 15_000,
        });
        return;
      }
      const ms = params.ms ?? 0;
      if (ms > 0) {
        await new Promise((r) => setTimeout(r, Math.min(ms, 120_000)));
      }
    } finally {
      this.lastExec = exec;
    }
  }

  async scroll(params: ScrollParams): Promise<void> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiScroll",
    };
    try {
      if (this.execPolicy !== "playwright_first") {
        exec = await this.scrollMidsceneOnly(params, exec);
        return;
      }
      exec = await this.scrollPlaywrightFirst(params, exec);
    } finally {
      this.lastExec = exec;
    }
  }

  async screenshot(label?: string): Promise<string | null> {
    const prev = this.lastExec;
    try {
      const page = this.requirePage();
      fs.mkdirSync(this.options.runDir, { recursive: true });
      const evidenceDir = path.join(this.options.runDir, "screenshots");
      fs.mkdirSync(evidenceDir, { recursive: true });
      const safe =
        (label ?? "shot")
          .replace(/[^\w.-]+/g, "_")
          .slice(0, 64) || "shot";
      const file = path.join(evidenceDir, `${Date.now()}-${safe}.png`);
      await page.screenshot({ path: file, type: "png", fullPage: false });
      return file;
    } finally {
      this.lastExec = prev;
    }
  }

  /**
   * Flush Midscene report and tear down agent. Safe to call multiple times.
   * Returns absolute path to HTML report when available.
   */
  async finalize(): Promise<string | null> {
    try {
      if (this.agent && !this.agent.destroyed) {
        // reportFile is updated as the agent runs; capture before destroy
        if (this.agent.reportFile) {
          this.reportPath = this.agent.reportFile;
        }
        await this.agent.destroy();
      }
    } catch {
      /* ignore destroy errors */
    } finally {
      this.agent = null;
      this.restoreRunDir();
    }

    if (!this.reportPath) {
      this.reportPath = this.findLatestReport();
    }
    return this.reportPath;
  }

  private get execPolicy(): UiExecPolicy {
    return this.options.execPolicy ?? STAGE_DEFAULT;
  }

  protected canEnsureAgent(): boolean {
    return this.options.getPage() != null;
  }

  protected async scrollMidsceneOnly(
    params: ScrollParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const agent = await this.ensureAgent();
    const direction = params.direction ?? "down";
    const scrollType = params.scrollType ?? "singleAction";
    const locate = params.target?.trim() || undefined;

    // Mutate the caller's object so a throw still lands this step in public finally.
    exec.backend = "midscene";
    exec.modelCalls = 1;
    exec.strategy = "aiScroll";
    await agent.aiScroll(locate, {
      direction,
      scrollType,
      distance: params.distance ?? null,
    });

    if (params.until?.trim()) {
      exec.modelCalls = 2;
      exec.strategy = "aiScroll+aiWaitFor";
      await agent.aiWaitFor(params.until.trim(), { timeoutMs: 15_000 });
    }
    return exec;
  }

  protected async scrollPlaywrightFirst(
    params: ScrollParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const until = params.until?.trim();
    const noDistance = !(params.distance && params.distance > 0);
    const single = !params.scrollType || params.scrollType === "singleAction";
    if (!until && single && noDistance) {
      return this.scrollMidsceneOnly(params, exec);
    }
    if (!until) {
      return this.runLegacyScroll(params, exec);
    }
    return runScrollUntil(this.requirePage(), params, exec, {
      fallbackMidscene: (current) => this.scrollMidsceneOnly(params, current),
      canEnsureAgent: () => this.canEnsureAgent(),
    });
  }

  protected async runLegacyScroll(
    params: ScrollParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const page = this.requirePage();
    const container = await resolveHighConfidenceScrollContainer(
      page,
      params.target,
    );
    if (!container) {
      return this.scrollMidsceneOnly(params, exec);
    }
    try {
      const type = params.scrollType;
      if (type && type !== "singleAction") {
        await scrollToExtreme(container, type);
        return { backend: "playwright", modelCalls: 0, strategy: type };
      }
      if (params.distance && params.distance > 0) {
        await scrollByDistance(
          container,
          params.direction ?? "down",
          params.distance,
        );
        return { backend: "playwright", modelCalls: 0, strategy: "distance" };
      }
    } catch {
      /* container write failed — same VL fallback as until-exhausted */
    }
    exec = await this.scrollMidsceneOnly(params, exec);
    return {
      ...exec,
      backend: "playwright_then_midscene",
      fallbackReason: "legacy-scroll-failed",
    };
  }

  protected async ensureAgent(): Promise<PlaywrightAgent> {
    if (this.agent && !this.agent.destroyed) {
      return this.agent;
    }

    const page = this.requirePage();
    fs.mkdirSync(this.options.runDir, { recursive: true });
    this.previousRunDir = process.env.MIDSCENE_RUN_DIR;
    process.env.MIDSCENE_RUN_DIR = this.options.runDir;

    const reportName =
      this.options.reportFileName ??
      `baa-${new Date().toISOString().replace(/[:.]/g, "-")}`;

    const replanningCycleLimit = resolveReplanningCycleLimit(
      this.options.replanningCycleLimit,
    );
    // Also set env for Midscene internal fallbacks
    if (!process.env.MIDSCENE_REPLANNING_CYCLE_LIMIT) {
      process.env.MIDSCENE_REPLANNING_CYCLE_LIMIT = String(replanningCycleLimit);
    }

    // PlaywrightAgent types Page from 'playwright'; CDP page from playwright-core is runtime-compatible.
    this.agent = new PlaywrightAgent(page as never, {
      modelConfig: midsceneModelConfigBag(this.options.model),
      generateReport: true,
      reportFileName: reportName,
      autoPrintReportMsg: this.options.quiet === false,
      replanningCycleLimit,
    });

    return this.agent;
  }

  private requirePage(): Page {
    const page = this.options.getPage();
    if (!page) {
      throw new Error(
        "MidsceneUiDriver: 无 active page。请先完成 session_ready（CDP 附着并选中业务页）。",
      );
    }
    return page;
  }

  private restoreRunDir(): void {
    if (this.previousRunDir === undefined) {
      delete process.env.MIDSCENE_RUN_DIR;
    } else {
      process.env.MIDSCENE_RUN_DIR = this.previousRunDir;
    }
    this.previousRunDir = undefined;
  }

  private findLatestReport(): string | null {
    const reportDir = path.join(this.options.runDir, "report");
    if (!fs.existsSync(reportDir)) return null;
    try {
      const htmls = fs
        .readdirSync(reportDir)
        .filter((f) => f.endsWith(".html"))
        .map((f) => {
          const full = path.join(reportDir, f);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      return htmls[0]?.full ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Clear input via locate + DOM, with Midscene aiClearInput as secondary path.
   */
  private async clearInputDom(
    page: Page,
    agent: PlaywrightAgent,
    target: string,
    holder: { exec: UiStepExecMeta },
  ): Promise<void> {
    holder.exec = {
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiLocate",
    };
    try {
      const locate = await agent.aiLocate(target);
      const [x, y] = locate.center;
      await page.mouse.click(x, y);
      await page.evaluate(`(() => {
        const el = document.activeElement;
        if (!el) return;
        if ("value" in el) {
          el.focus();
          if (typeof el.select === "function") el.select();
          el.value = "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      })()`);
      // Cross-platform select-all + delete as belt-and-suspenders
      const mod = process.platform === "darwin" ? "Meta" : "Control";
      await page.keyboard.down(mod);
      await page.keyboard.press("KeyA");
      await page.keyboard.up(mod);
      await page.keyboard.press("Backspace");
    } catch {
      holder.exec = {
        backend: "midscene",
        modelCalls: 2,
        strategy: "aiLocate+aiClearInput",
      };
      try {
        await agent.aiClearInput(target);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`清空输入失败（target=${target}）: ${message}`);
      }
    }
  }
}
