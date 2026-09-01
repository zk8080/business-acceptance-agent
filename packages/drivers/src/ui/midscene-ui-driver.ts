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
import {
  parseCheckboxAct,
  parseDateAct,
  parseDomAssertAct,
  parseDropdownAct,
  parseDialogFieldsAssert,
  parseDismissResultAssert,
  parseFirstRowAssert,
  parseFieldStateAssert,
  parseInputAct,
  parseListFilterAssert,
  parseColumnFilterAct,
  parseRowActionClick,
  parseRowCellAssert,
  parseWaitSleep,
  isSearchSubmitRef,
  isFilterSearchField,
} from "@baa/schema";
import { runAssertDom } from "./dom-assert.js";
import { STAGE_DEFAULT } from "./exec-policy.js";
import {
  isDismissControlRef,
  literalClickInstruction,
  routeAct,
  routeAssert,
  routeInputTarget,
  routeWaitFor,
  tryFillTarget,
  tryTextInputFill,
  tryDropdownSelect,
  tryDateFill,
  tryDateRangeFill,
  tryCheckboxCheck,
  tryColumnFilterClick,
  tryRowActionClick,
  tryQuotedClick,
  tryUrlWait,
  tryVisibilityWait,
  waitModalClosed,
  waitModalOverlayGone,
  waitToastVisible,
  assertFirstRowCell,
  assertKeyedRowCell,
  assertListFilter,
} from "./locators.js";
import {
  resolveHighConfidenceScrollContainer,
  runScrollUntil,
  scrollByDistance,
  scrollToExtreme,
} from "./scroll-into-view.js";

const ASSERT_TIMEOUT_MS = 5_000;
const WAIT_FOR_DEFAULT_MS = 15_000;
const WAIT_MS_CAP = 120_000;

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
  /** Pre-click cells for 「列」为「值」的「任务列表」加 N. */
  private rowCellSnapshots = new Map<string, Record<string, string>>();
  private readonly options: MidsceneUiDriverOptions;

  private rowSnapshotKey(column: string, value: string): string {
    return `${column.replace(/\s+/g, "")}\0${value.replace(/\s+/g, "")}`;
  }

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
      const sleep = parseWaitSleep(instruction);
      if (sleep) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "wait-ms",
        };
        await new Promise((r) =>
          setTimeout(r, Math.min(sleep.ms, WAIT_MS_CAP)),
        );
        return;
      }
      const encoded = parseDomAssertAct(instruction);
      if (encoded) {
        exec = { backend: "playwright", modelCalls: 0, strategy: "assertDom" };
        const params = {
          ...(encoded.scope ? { scope: encoded.scope } : {}),
          ...(encoded.fields && encoded.fields.length > 0
            ? { fields: encoded.fields }
            : {}),
        };
        await runAssertDom(this.requirePage(), params);
        return;
      }
      if (this.execPolicy !== "playwright_first") {
        exec = await this.actMidsceneOnly(instruction, exec);
        return;
      }
      exec = await this.actPlaywrightFirst(instruction, exec);
    } finally {
      this.lastExec = exec;
    }
  }

  async input(params: InputParams): Promise<void> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiInput",
    };
    try {
      if (this.execPolicy !== "playwright_first") {
        exec = await this.inputMidsceneOnly(params, exec);
        return;
      }
      exec = await this.inputPlaywrightFirst(params, exec);
    } finally {
      this.lastExec = exec;
    }
  }

  async assert(params: AssertParams): Promise<void> {
    let exec: UiStepExecMeta = {
      backend: "midscene",
      modelCalls: 0,
      strategy: "aiAssert",
    };
    try {
      const rowCell = parseRowCellAssert(params.instruction);
      if (rowCell) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "row-cell",
        };
        const page = this.requirePage();
        await waitModalClosed(page);
        const baseline = this.rowCellSnapshots.get(
          this.rowSnapshotKey(rowCell.column, rowCell.value),
        );
        await assertKeyedRowCell(page, rowCell, baseline);
        return;
      }
      const field = parseFieldStateAssert(params.instruction);
      if (field?.name) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "field-state",
        };
        await runAssertDom(this.requirePage(), {
          mustShow: [field.name],
          fields: [field],
        });
        return;
      }
      const dialog = parseDialogFieldsAssert(params.instruction);
      if (dialog) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "dialog-fields",
        };
        await runAssertDom(this.requirePage(), {
          ...(dialog.scope ? { scope: dialog.scope } : {}),
          mustShow: dialog.fields.map((f) => f.name),
          fields: dialog.fields,
        });
        return;
      }
      const dismiss = parseDismissResultAssert(params.instruction);
      if (dismiss) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "dismiss-result",
        };
        const page = this.requirePage();
        const waits: Promise<void>[] = [];
        if (dismiss.closeDialog) waits.push(waitModalClosed(page));
        if (dismiss.toast) waits.push(waitToastVisible(page, dismiss.toast));
        await Promise.all(waits);
        if (dismiss.remainder) {
          const row = parseFirstRowAssert(dismiss.remainder);
          if (row) {
            exec = {
              backend: "playwright",
              modelCalls: 0,
              strategy: "first-row",
            };
            await assertFirstRowCell(page, row.column, row.value);
            return;
          }
          const cell = parseRowCellAssert(dismiss.remainder);
          if (cell) {
            exec = {
              backend: "playwright",
              modelCalls: 0,
              strategy: "row-cell",
            };
            const baseline = this.rowCellSnapshots.get(
              this.rowSnapshotKey(cell.column, cell.value),
            );
            await assertKeyedRowCell(page, cell, baseline);
            return;
          }
          exec = {
            backend: "playwright_then_midscene",
            modelCalls: 0,
            strategy: "dismiss-result",
          };
          if (this.execPolicy !== "playwright_first") {
            exec = await this.assertMidsceneOnly(
              { instruction: dismiss.remainder },
              exec,
            );
            return;
          }
          exec = await this.assertPlaywrightFirst(
            { instruction: dismiss.remainder },
            exec,
          );
        }
        return;
      }
      const firstRow = parseFirstRowAssert(params.instruction);
      if (firstRow) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "first-row",
        };
        const page = this.requirePage();
        await waitModalClosed(page);
        await assertFirstRowCell(page, firstRow.column, firstRow.value);
        return;
      }
      const listFilter = parseListFilterAssert(params.instruction);
      if (listFilter) {
        exec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "list-filter",
        };
        await assertListFilter(this.requirePage(), listFilter);
        return;
      }
      if (this.execPolicy !== "playwright_first") {
        exec = await this.assertMidsceneOnly(params, exec);
        return;
      }
      exec = await this.assertPlaywrightFirst(params, exec);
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
    // wait.for is VL unless a URL / visibility sentence hits; never start it as playwright.
    let exec: UiStepExecMeta = params.for
      ? { backend: "midscene", modelCalls: 0, strategy: "aiWaitFor" }
      : { backend: "playwright", modelCalls: 0 };
    try {
      if (!params.for) {
        const ms = params.ms ?? 0;
        if (ms > 0) {
          await new Promise((r) => setTimeout(r, Math.min(ms, WAIT_MS_CAP)));
        }
        return;
      }
      if (this.execPolicy !== "playwright_first") {
        exec = await this.waitMidsceneOnly(params, exec);
        return;
      }
      exec = await this.waitPlaywrightFirst(params, exec);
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

  protected async actMidsceneOnly(
    instruction: string,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const agent = await this.ensureAgent();
    this.markVl(exec, "aiAct", 1);
    const routed = routeAct(instruction);
    const prompt = routed.tryDom
      ? literalClickInstruction(routed.ref)
      : instruction;
    await this.runAiAct(agent, prompt);
    return exec;
  }

  protected async actPlaywrightFirst(
    instruction: string,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const dropdown = parseDropdownAct(instruction);
    if (dropdown) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      try {
        attempt = await tryDropdownSelect(
          this.requirePage(),
          dropdown.field,
          dropdown.options,
        );
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: "dropdown-select",
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = "dropdown-select";
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      const names = dropdown.options.map((n) => `「${n}」`).join("、");
      const why =
        attempt === "ambiguous"
          ? `匹配到多个下拉选项（${names}），未猜测`
          : `未找到下拉字段「${dropdown.field}」或选项 ${names}`;
      throw new Error(
        `${why}。写成「将「化合物」选择为「甲」和「乙」」；找不到或重名不会回退视觉模型。`,
      );
    }

    const checkbox = parseCheckboxAct(instruction);
    if (checkbox) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      let failed = checkbox.options[0] ?? "";
      try {
        for (const option of checkbox.options) {
          failed = option;
          attempt = await tryCheckboxCheck(this.requirePage(), option, {
            group: checkbox.group,
            checked: checkbox.checked,
          });
          if (attempt !== "ok") break;
        }
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: "checkbox",
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = "checkbox";
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      const why =
        attempt === "ambiguous"
          ? `匹配到多个勾选项「${failed}」，未猜测`
          : `未找到勾选项「${failed}」`;
      throw new Error(
        `${why}。多个选项写成「勾选「邮件」和「递交信」」或拆成多步；不要写「至少两个」。` +
          `表头漏斗里的勾选要先「点击「导出类型」列筛选」打开面板。`,
      );
    }

    const dates = parseDateAct(instruction);
    if (dates) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      const withTime =
        dates.kind === "range" ? Boolean(dates.startTime) : Boolean(dates.time);
      const strategy =
        dates.kind === "range"
          ? withTime
            ? "date-time-range"
            : "date-range"
          : withTime
            ? "date-time"
            : "date-picker";
      const names =
        dates.kind === "range"
          ? `${dates.start}${dates.startTime ? ` ${dates.startTime}` : ""} / ${dates.end}${dates.endTime ? ` ${dates.endTime}` : ""}`
          : `${dates.date}${dates.time ? ` ${dates.time}` : ""}`;
      try {
        attempt =
          dates.kind === "range"
            ? await tryDateRangeFill(
                this.requirePage(),
                dates.field,
                dates.start,
                dates.end,
                dates.startTime,
                dates.endTime,
              )
            : await tryDateFill(
                this.requirePage(),
                dates.field,
                dates.date,
                dates.time,
              );
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy,
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = strategy;
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      const why =
        attempt === "ambiguous"
          ? `匹配到多个日期格（${names}），未猜测`
          : `未找到日期字段「${dates.field}」或日历格 ${names}`;
      throw new Error(
        `${why}。单日写成「将「报告日期」填 2026-07-01」，日期时间写成「将「开始时间」填 2026-08-24 10:00:00」，区间写成「将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10」；点日历格和时分秒列，面板里点确定，不用 Esc/Enter。找不到或重名不会回退视觉模型。`,
      );
    }

    const typed = parseInputAct(instruction);
    if (typed) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      const strategy = typed.text === "" ? "text-clear" : "text-input";
      try {
        attempt = await tryTextInputFill(
          this.requirePage(),
          typed.field,
          typed.text,
        );
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy,
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = strategy;
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      const why =
        attempt === "ambiguous"
          ? `匹配到多个「${typed.field}」输入框，未猜测`
          : `未找到可编辑的「${typed.field}」输入框（下拉/日期请用选择为或填 YYYY-MM-DD）`;
      if (isFilterSearchField(typed.field)) {
        throw new Error(
          `${why}。写成「将「筛选项搜索」输入为「A10」」会填漏斗面板里的「在筛选项中搜索」，` +
            `不要用「将「搜索框」输入为」（那是列表顶栏）；先「点击「化合物」列筛选」打开面板。` +
            `只填不回车。找不到或重名不会回退视觉模型。`,
        );
      }
      throw new Error(
        `${why}。写成「将「名称」输入为「文案」」、「将「搜索框」输入为「文案」」或「将「描述」清空」；找不到或重名不会回退视觉模型。`,
      );
    }

    const colFilter = parseColumnFilterAct(instruction);
    if (colFilter) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      try {
        attempt = await tryColumnFilterClick(
          this.requirePage(),
          colFilter.column,
        );
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: "column-filter",
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = "column-filter";
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      const why =
        attempt === "ambiguous"
          ? `匹配到多个「${colFilter.column}」列筛选，未猜测`
          : `未找到「${colFilter.column}」列头的漏斗`;
      throw new Error(
        `${why}。写成「点击「导出类型」列筛选」会按列头找漏斗触发器，` +
          `不是按字面点「漏斗图标」；找不到或重名不会回退视觉模型。`,
      );
    }

    const rowAct = parseRowActionClick(instruction);
    if (rowAct) {
      let attempt: Awaited<ReturnType<typeof tryRowActionClick>> = "miss";
      try {
        attempt = await tryRowActionClick(this.requirePage(), rowAct, {
          onRowCells: (cells) => {
            this.rowCellSnapshots.set(
              this.rowSnapshotKey(rowAct.column, rowAct.value),
              cells,
            );
          },
        });
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: "row-action",
          };
        }
      } catch {
        attempt = "miss";
      }
      const amb =
        attempt === "ambiguous" ||
        attempt === "ambiguous-rows" ||
        attempt === "ambiguous-action";
      exec.backend = "playwright";
      exec.modelCalls = 0;
      exec.strategy = "row-action";
      exec.fallbackReason = amb ? "ambiguous-locator" : "locator-miss";
      const why =
        attempt === "ambiguous-action"
          ? `该行匹配到多个「${rowAct.action}」，未猜测`
          : amb
            ? `匹配到多行「${rowAct.column}」为「${rowAct.value}」，未猜测`
            : `未找到「${rowAct.column}」为「${rowAct.value}」的行或其「${rowAct.action}」`;
      throw new Error(
        `${why}。写成「点击「名称」为「自动化测试-周度」的「删除」」` +
          `会按列值定位唯一行再点操作（无文本图标认 Tooltip / aria-label / title）；` +
          `固定列的克隆行会合并，不要写「点击「删除」」或「点击列表第一行「删除」」。` +
          `找不到或重名不会回退视觉模型。`,
      );
    }

    const routed = routeAct(instruction);
    if (!routed.tryDom) {
      return this.actMidsceneOnly(instruction, exec);
    }
    let attempt: "ok" | "miss" | "ambiguous" = "miss";
    try {
      attempt = await tryQuotedClick(this.requirePage(), routed.ref);
      if (attempt === "ok") {
        return { backend: "playwright", modelCalls: 0, strategy: "quoted-click" };
      }
    } catch {
      attempt = "miss";
    }
    // Literal 「点击「保存」」 means tap once. aiAct treats it as "save
    // succeeded" and replans through 必填 validation (40 cycles).
    exec.backend = "playwright";
    exec.modelCalls = 0;
    exec.strategy = "quoted-click";
    exec.fallbackReason =
      attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
    const why =
      attempt === "ambiguous"
        ? `匹配到多个「${routed.ref}」，未猜测`
        : `未找到可点击的「${routed.ref}」`;
    if (isSearchSubmitRef(routed.ref)) {
      throw new Error(
        `${why}。写成「点击「搜索图标」」会点列表 Input.Search 的按钮或图标；` +
          `「将「搜索框」输入为「文案」」只填不提交。找不到或重名不会回退视觉模型。`,
      );
    }
    if (/漏斗/.test(routed.ref)) {
      throw new Error(
        `${why}。列头漏斗写成「点击「导出类型」列筛选」（带列名），` +
          `不要写「点击「漏斗图标」」；找不到或重名不会回退视觉模型。`,
      );
    }
    if (/^(删除|编辑|下载|查看|详情)$/.test(routed.ref.replace(/\s+/g, ""))) {
      throw new Error(
        `${why}。表格操作列写成「点击「名称」为「自动化测试-周度」的「删除」」` +
          `（列值定位唯一行）；不要写「点击「${routed.ref}」」或「点击列表第一行「${routed.ref}」」。` +
          `找不到或重名不会回退视觉模型。`,
      );
    }
    throw new Error(
      `${why}。这是精确单击，只找按钮/链接/勾选框，不会回退视觉模型。` +
        `若要点 checkbox，请写「勾选「${routed.ref}」」。`,
    );
  }

  protected async inputMidsceneOnly(
    params: InputParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const agent = await this.ensureAgent();
    const page = this.requirePage();
    if (params.text === "") {
      await this.clearInputDom(page, agent, params.target, exec);
      return exec;
    }
    this.markVl(exec, "aiInput", 1);
    await agent.aiInput(params.target, { value: params.text, mode: "replace" });
    return exec;
  }

  protected async inputPlaywrightFirst(
    params: InputParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const routed = routeInputTarget(params.target);
    if (routed.tryDom) {
      let attempt: "ok" | "miss" | "ambiguous" = "miss";
      try {
        attempt = await tryFillTarget(
          this.requirePage(),
          routed.ref,
          params.text,
        );
        if (attempt === "ok") {
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: params.text === "" ? "clear" : "fill",
          };
        }
      } catch {
        attempt = "miss";
      }
      exec.backend = "playwright_then_midscene";
      exec.fallbackReason =
        attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
    }
    return this.inputMidsceneOnly(params, exec);
  }

  protected async assertMidsceneOnly(
    params: AssertParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const agent = await this.ensureAgent();
    this.markVl(exec, "aiAssert", 1);
    await agent.aiAssert(params.instruction);
    return exec;
  }

  protected async assertPlaywrightFirst(
    params: AssertParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const routed = routeAssert(params.instruction);
    if (routed.tryDom) {
      try {
        if (routed.kind === "field-state") {
          await runAssertDom(this.requirePage(), {
            mustShow: [routed.field.name],
            fields: [routed.field],
          });
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: "field-state",
          };
        }
        if (routed.kind === "url") {
          await tryUrlWait(
            this.requirePage(),
            routed.pattern,
            ASSERT_TIMEOUT_MS,
          );
          return { backend: "playwright", modelCalls: 0, strategy: "waitForURL" };
        }
        const attempt = await tryVisibilityWait(
          this.requirePage(),
          routed.ref,
          routed.kind,
          ASSERT_TIMEOUT_MS,
        );
        if (attempt === "ok") {
          if (routed.kind === "hidden" && isDismissControlRef(routed.ref)) {
            await waitModalOverlayGone(this.requirePage());
          }
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: routed.kind,
          };
        }
        exec.fallbackReason =
          attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
      } catch (err) {
        if (routed.kind === "field-state") throw err;
        exec.fallbackReason = "timeout";
      }
      exec.backend = "playwright_then_midscene";
    }
    return this.assertMidsceneOnly(params, exec);
  }

  protected async waitMidsceneOnly(
    params: WaitParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const agent = await this.ensureAgent();
    this.markVl(exec, "aiWaitFor", 1);
    await agent.aiWaitFor(params.for!, {
      timeoutMs:
        params.ms && params.ms > 0 ? params.ms : WAIT_FOR_DEFAULT_MS,
    });
    return exec;
  }

  protected async waitPlaywrightFirst(
    params: WaitParams,
    exec: UiStepExecMeta,
  ): Promise<UiStepExecMeta> {
    const text = params.for ?? "";
    const routed = routeWaitFor(text);
    const timeout =
      params.ms && params.ms > 0 ? params.ms : WAIT_FOR_DEFAULT_MS;
    if (routed.tryDom) {
      try {
        if (routed.kind === "url") {
          await tryUrlWait(this.requirePage(), routed.pattern, timeout);
          return { backend: "playwright", modelCalls: 0, strategy: "waitForURL" };
        }
        if (routed.kind !== "visible" && routed.kind !== "hidden") {
          exec.fallbackReason = "not-wait";
        } else {
        const attempt = await tryVisibilityWait(
          this.requirePage(),
          routed.ref,
          routed.kind,
          timeout,
        );
        if (attempt === "ok") {
          if (routed.kind === "hidden" && isDismissControlRef(routed.ref)) {
            await waitModalOverlayGone(this.requirePage());
          }
          return {
            backend: "playwright",
            modelCalls: 0,
            strategy: routed.kind === "hidden" ? "wait-hidden" : "wait-visible",
          };
        }
        exec.fallbackReason =
          attempt === "ambiguous" ? "ambiguous-locator" : "locator-miss";
        }
      } catch {
        exec.fallbackReason = "timeout";
      }
      exec.backend = "playwright_then_midscene";
    }
    return this.waitMidsceneOnly(params, exec);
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
   * Mutates exec before each VL call so a throw still lands this step.
   */
  private async clearInputDom(
    page: Page,
    agent: PlaywrightAgent,
    target: string,
    exec: UiStepExecMeta,
  ): Promise<void> {
    this.markVl(exec, "aiLocate", 1);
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
      this.markVl(exec, "aiLocate+aiClearInput", 2);
      try {
        await agent.aiClearInput(target);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`清空输入失败（target=${target}）: ${message}`);
      }
    }
  }

  private markVl(
    exec: UiStepExecMeta,
    strategy: string,
    modelCalls: number,
  ): void {
    if (exec.backend !== "playwright_then_midscene") {
      exec.backend = "midscene";
    }
    exec.strategy = strategy;
    exec.modelCalls = modelCalls;
  }

  private async runAiAct(
    agent: PlaywrightAgent,
    instruction: string,
  ): Promise<void> {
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
  }
}
