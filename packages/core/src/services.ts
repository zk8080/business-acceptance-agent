import { createHash } from "node:crypto";
import { ulid } from "ulid";
import {
  parseUiExecPolicy,
  STAGE_DEFAULT,
  type CaseRecord,
  type CaseRepo,
  type JobRepo,
  type RunRepo,
  type SettingsRepo,
  type SuiteRepo,
  type UiExecBackend,
} from "@baa/ports";
import {
  ErrorCode,
  caseYamlToYamlString,
  deriveCompileStatus,
  parseCaseYaml,
  promoteCaseYamlSteps,
  type AcceptCompileRequest,
  type CaseDetail,
  type CaseFormModel,
  type CaseListItem,
  type CompileCaseResult,
  type CreateRun,
  type GenerateCaseRequest,
  type ImportJiraCaseResult,
  type ImportJiraCasesRequest,
  type ImportJiraCasesResponse,
  type SessionStatus,
  type TestGeneratorRequest,
  type TestGeneratorResult,
  type TestMidsceneRequest,
  type TestMidsceneResult,
  type UpdateSettings,
  type UpsertCase,
} from "@baa/schema";
import {
  acceptCompileImpl,
  compileCaseImpl,
  fingerprintYamlBody,
  liveUiExecPolicy,
  previewCountsOf,
  resetCaseExecutionImpl,
  toCaseDetail,
} from "./compile-case.js";
import { generateCaseFromPlain, sessionReady, type LlmComplete } from "@baa/skills";
import {
  DEFAULT_JIRA_FIELDS,
  DEFAULT_TEST_ISSUE_TYPE_NAME,
  JIRA_IMPORT_MAX_KEYS,
  JiraHttpError,
  NormalizeError,
  ensureYamlId,
  normalizeJiraIssue,
  normalizedToYamlBody,
  parseJiraKeys,
  resolveJiraConfig,
  suggestedSlugFromKey,
  type JiraConfig,
  type JiraRestClient,
} from "@baa/sources";
import type { BrowserTools, UiTools } from "@baa/tools";
import { DomainError } from "./errors.js";
import type { JobWorker } from "./job-worker.js";
import { createRunControl, type RunControl } from "./run-control.js";
import {
  appendExecBackendHint,
  buildWorkbench,
  execMetaFromPayload,
  normalizeStepBackendCounts,
  type StepBackendCounts,
  type WorkbenchResponse,
} from "./workbench.js";

const JIRA_IMPORT_CONCURRENCY = 2;
const JIRA_IMPORT_MAX_DURATION_MS = 90_000;

export interface ResolveUiOptions {
  runId?: string;
}

export interface LaunchChromeResult {
  launched: boolean;
  reachable: boolean;
  message: string;
  command?: string;
  port?: number;
  /** Effective CDP URL after launch (may remapped if 9222 poisoned) */
  cdpUrl?: string;
}

export interface ConnectSessionResult {
  session: SessionStatus;
  /** Present when launchChrome was requested */
  launch?: LaunchChromeResult | null;
}

export interface AppContext {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
  browser: BrowserTools;
  ui: UiTools;
  artifactsDir: string;
  worker: JobWorker;
  runControl?: RunControl;
  /** Resolve LLM from latest settings + env on each call */
  resolveLlm: (overlay?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  }) => Promise<LlmComplete>;
  /** Midscene vision endpoint probe (no browser, no execute). */
  resolveMidscene: (overlay?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    family?: string;
  }) => Promise<{
    configured: boolean;
    model: string | null;
    family: string | null;
    source: string | null;
    complete: (opts?: { signal?: AbortSignal }) => Promise<string>;
  }>;
  /** Optional: resolve UI driver (for diagnostics / future use) */
  resolveUi?: (opts?: ResolveUiOptions) => Promise<UiTools>;
  /**
   * Optional: spawn Chrome with remote debugging when CDP is down.
   * Wired at daemon composition root (drivers).
   */
  launchChromeWithCdp?: (cdpUrl: string) => Promise<LaunchChromeResult>;
  /**
   * Resolve Jira REST client from latest settings + env.
   * Returns null when not configured.
   */
  resolveJira?: () => Promise<JiraRestClient | null>;
  resolveJiraConfig?: () => Promise<JiraConfig | null>;
}

export type { CaseDetail };

export interface RunDetail {
  id: string;
  jobId: string;
  status: string;
  /** 中文状态：通过 / 失败 / 运行中… */
  statusLabel: string;
  targetType: string;
  targetId: string;
  /** 冒烟集 / 全量 / 单用例名 */
  targetLabel: string;
  onCaseFail: string;
  summaryJson: string | null;
  artifactsPath: string | null;
  reportSummaryPath: string | null;
  reportMidscenePath: string | null;
  /** 打开 Midscene / 汇总报告（浏览器） */
  reportUrl: string | null;
  hasMidsceneReport: boolean;
  sessionMetaJson: string | null;
  sessionSummary: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  stats: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  driverMode: string | null;
  vlCalls?: number;
  stepBackendCounts?: StepBackendCounts;
  cases: {
    id: string;
    caseSlug: string;
    caseName: string;
    status: string;
    statusLabel: string;
    errorMessage: string | null;
    reason: string | null;
    position: number;
    durationMs: number | null;
    evidenceUrl: string | null;
    steps: {
      id: string;
      position: number;
      stepType: string;
      stepTypeLabel: string;
      status: string;
      statusLabel: string;
      summary: string;
      errorMessage: string | null;
      durationMs: number | null;
      evidenceUrl: string | null;
      stepPayloadJson: string;
      backend?: UiExecBackend;
      modelCalls?: number;
      strategy?: string;
    }[];
  }[];
}

export interface AppServices {
  getSessionStatus(): Promise<SessionStatus>;
  /**
   * Explicit connect: optional Chrome launch + attach + select business page.
   */
  connectSession(opts?: {
    launchChrome?: boolean;
  }): Promise<ConnectSessionResult>;
  listCases(): Promise<CaseListItem[]>;
  getCase(id: string): Promise<CaseDetail>;
  createCase(input: UpsertCase): Promise<CaseDetail>;
  updateCase(id: string, input: UpsertCase): Promise<CaseDetail>;
  deleteCase(id: string): Promise<void>;
  compileCase(id: string): Promise<CompileCaseResult>;
  acceptCompile(id: string, input: AcceptCompileRequest): Promise<CaseDetail>;
  resetCaseExecution(id: string): Promise<CaseDetail>;
  listSuites(): Promise<
    {
      id: string;
      slug: string;
      name: string;
      onCaseFail: string;
      caseIds: string[];
      updatedAt: string;
    }[]
  >;
  listRuns(limit?: number): Promise<
    {
      id: string;
      status: string;
      statusLabel: string;
      targetType: string;
      targetId: string;
      targetLabel: string;
      startedAt: string;
      finishedAt: string | null;
      durationMs: number | null;
      hasMidsceneReport: boolean;
      reportUrl: string | null;
      vlCalls?: number;
      stepBackendCounts?: StepBackendCounts;
      stats: {
        total: number;
        passed: number;
        failed: number;
        skipped: number;
      } | null;
    }[]
  >;
  getRun(id: string): Promise<RunDetail>;
  createRun(input: CreateRun): Promise<{ jobId: string; runId: string | null }>;
  pauseExecute(): Promise<{ jobId: string; paused: boolean }>;
  resumeExecute(): Promise<{ jobId: string; paused: boolean }>;
  abortExecute(): Promise<{ jobId: string; aborted: boolean }>;
  getJob(id: string): Promise<{
    id: string;
    type: string;
    status: string;
    runId: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    resultJson: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
  }>;
  getSettingsPublic(): Promise<Record<string, string | boolean | object | null>>;
  updateSettings(
    input: UpdateSettings,
  ): Promise<Record<string, string | boolean | object | null>>;
  testGenerator(input?: TestGeneratorRequest): Promise<TestGeneratorResult>;
  testMidscene(input?: TestMidsceneRequest): Promise<TestMidsceneResult>;
  generateCase(input: GenerateCaseRequest): Promise<{
    form: CaseFormModel;
    yamlBody: string;
    warnings: string[];
    source: "llm" | "rules";
    model: string | null;
    case?: CaseDetail;
  }>;
  importJiraCases(
    input: ImportJiraCasesRequest,
  ): Promise<ImportJiraCasesResponse>;
  getWorkbench(): Promise<WorkbenchResponse>;
}

function checksum(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

async function readBusinessPage(settings: SettingsRepo): Promise<{
  urlIncludes?: string[];
  titleIncludes?: string[];
}> {
  const businessRaw = await settings.get("business_page");
  if (!businessRaw) return {};
  try {
    return JSON.parse(businessRaw) as {
      urlIncludes?: string[];
      titleIncludes?: string[];
    };
  } catch {
    return {};
  }
}

export function createAppServices(ctx: AppContext): AppServices {
  const runControl = ctx.runControl ?? createRunControl();
  async function detailOf(c: CaseRecord): Promise<CaseDetail> {
    return toCaseDetail(c, await liveUiExecPolicy(ctx.settings));
  }
  async function readSession(opts?: {
    bringToFront?: boolean;
  }): Promise<SessionStatus> {
    const cdpUrl =
      (await ctx.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
    const { urlIncludes, titleIncludes } = await readBusinessPage(
      ctx.settings,
    );

    const result = await sessionReady(ctx.browser, {
      cdpUrl,
      urlIncludes,
      titleIncludes,
      // Polling / workbench refresh must not steal OS focus
      bringToFront: Boolean(opts?.bringToFront),
    });

    return {
      ready: result.ok,
      connected: result.status.connected,
      cdpUrl: result.status.cdpUrl ?? cdpUrl,
      url: result.status.url,
      title: result.status.title,
      reason: result.status.reason,
      pages: result.status.pages,
    };
  }

  return {
    // Status probes never bring window to front
    getSessionStatus: () => readSession({ bringToFront: false }),

    async connectSession(opts = {}) {
      let cdpUrl =
        (await ctx.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
      let launch: LaunchChromeResult | null = null;

      if (opts.launchChrome) {
        if (!ctx.launchChromeWithCdp) {
          launch = {
            launched: false,
            reachable: false,
            message:
              "当前 daemon 未接入 Chrome 启动能力。请手动用 --remote-debugging-port 启动 Chrome。",
          };
        } else {
          launch = await ctx.launchChromeWithCdp(cdpUrl);
          // If launch remapped to a free port, persist so subsequent runs use it
          if (
            launch.reachable &&
            launch.cdpUrl &&
            launch.cdpUrl.replace(/\/$/, "") !== cdpUrl.replace(/\/$/, "")
          ) {
            await ctx.settings.set("cdp_url", launch.cdpUrl);
            cdpUrl = launch.cdpUrl;
            launch = {
              ...launch,
              message: `${launch.message} 已自动更新设置中的 CDP URL 为 ${launch.cdpUrl}。`,
            };
          }
        }
      }

      // Explicit connect may focus once so user sees the target tab
      const session = await readSession({ bringToFront: true });
      return { session, launch };
    },

    async listCases() {
      const rows = await ctx.cases.list({});
      const policy = await liveUiExecPolicy(ctx.settings);
      return rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        status: c.status,
        priority: c.priority,
        summary: c.summary,
        groupKey: c.groupKey,
        updatedAt: c.updatedAt,
        compileStatus: deriveCompileStatus({
          compiledFromFingerprint: c.compiledFromFingerprint,
          sourceFingerprint: c.sourceFingerprint,
        }),
        sourceFingerprint: c.sourceFingerprint,
        compiledFromFingerprint: c.compiledFromFingerprint,
        previewCounts: previewCountsOf(c.yamlBody, policy),
      }));
    },

    async getCase(id) {
      const c = await ctx.cases.get(id);
      if (!c || c.deletedAt) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
      }
      return detailOf(c);
    },

    async createCase(input) {
      const parsed = parseCaseYaml(input.yamlBody);
      if (!parsed.ok) {
        throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
      }
      const promoted = promoteCaseYamlSteps(parsed.data);
      const yamlBody = caseYamlToYamlString(promoted);
      const existing = await ctx.cases.getBySlug(parsed.data.id);
      if (existing) {
        throw new DomainError(
          ErrorCode.VALIDATION_FAILED,
          `Case slug already exists: ${parsed.data.id}`,
          409,
        );
      }
      const created = await ctx.cases.create({
        id: ulid(),
        slug: parsed.data.id,
        name: parsed.data.name,
        yamlBody,
        status: input.status ?? "active",
        sourceType: input.sourceType ?? "manual",
        sourceRef: input.sourceRef ?? parsed.data.source?.key ?? null,
        sourceUrl: input.sourceUrl ?? parsed.data.source?.url ?? null,
        priority: input.priority ?? "p1",
        summary: input.summary ?? null,
        groupKey: input.groupKey ?? null,
      });
      const plain = input.sourcePlainText?.trim() || null;
      await ctx.cases.update(created.id, {
        checksum: checksum(yamlBody),
        sourceYamlBody: yamlBody,
        sourceFingerprint: fingerprintYamlBody(yamlBody),
        compiledFromFingerprint: null,
        ...(plain ? { sourcePlainText: plain } : {}),
      });
      return detailOf((await ctx.cases.get(created.id))!);
    },

    async updateCase(id, input) {
      const current = await ctx.cases.get(id);
      if (!current || current.deletedAt) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
      }
      const parsed = parseCaseYaml(input.yamlBody);
      if (!parsed.ok) {
        throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
      }
      const promoted = promoteCaseYamlSteps(parsed.data);
      const yamlBody = caseYamlToYamlString(promoted);
      if (parsed.data.id !== current.slug) {
        const clash = await ctx.cases.getBySlug(parsed.data.id);
        if (clash && clash.id !== id) {
          throw new DomainError(
            ErrorCode.VALIDATION_FAILED,
            `Case slug already exists: ${parsed.data.id}`,
            409,
          );
        }
      }
      // slug is unique key in DB — if yaml id changes, we update name/body only
      // and keep slug stable unless we add a slug column update. For product:
      // allow slug change via re-create; here name + body + status.
      // If id in yaml differs from slug, reject to keep single source of truth.
      if (parsed.data.id !== current.slug) {
        throw new DomainError(
          ErrorCode.VALIDATION_FAILED,
          `YAML id (${parsed.data.id}) must match case slug (${current.slug}). Create a new case to rename.`,
          400,
        );
      }

      const preserveSource = Boolean(current.compiledFromFingerprint);
      const updated = await ctx.cases.update(id, {
        name: parsed.data.name,
        yamlBody,
        status: input.status ?? current.status,
        sourceType: input.sourceType ?? current.sourceType,
        sourceRef:
          input.sourceRef !== undefined
            ? input.sourceRef
            : (parsed.data.source?.key ?? current.sourceRef),
        sourceUrl:
          input.sourceUrl !== undefined
            ? input.sourceUrl
            : (parsed.data.source?.url ?? current.sourceUrl),
        checksum: checksum(yamlBody),
        priority: input.priority ?? current.priority,
        summary:
          input.summary !== undefined ? input.summary : current.summary,
        groupKey:
          input.groupKey !== undefined ? input.groupKey : current.groupKey,
        ...(preserveSource
          ? {}
          : {
              sourceYamlBody: yamlBody,
              sourceFingerprint: fingerprintYamlBody(yamlBody),
              compiledFromFingerprint: null,
              ...(input.sourcePlainText !== undefined
                ? { sourcePlainText: input.sourcePlainText?.trim() || null }
                : {}),
            }),
      });
      return detailOf(updated);
    },

    compileCase(id) {
      return compileCaseImpl(ctx, id);
    },

    acceptCompile(id, input) {
      return acceptCompileImpl(ctx, id, input.steps);
    },

    resetCaseExecution(id) {
      return resetCaseExecutionImpl(ctx, id);
    },

    async deleteCase(id) {
      const current = await ctx.cases.get(id);
      if (!current || current.deletedAt) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
      }
      await ctx.cases.softDelete(id);
    },

    async listSuites() {
      const rows = await ctx.suites.list();
      return rows.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        onCaseFail: s.onCaseFail,
        caseIds: s.caseIds,
        updatedAt: s.updatedAt,
      }));
    },

    async listRuns(limit = 20) {
      const rows = await ctx.runs.list({ limit });
      return rows.map((r) => {
        const summary = parseRunSummary(r.summaryJson);
        const hasMidscene = Boolean(r.reportMidscenePath);
        return {
          id: r.id,
          status: r.status,
          statusLabel: statusLabelZh(r.status),
          targetType: r.targetType,
          targetId: r.targetId,
          targetLabel: targetLabelFromRun(
            r.targetType,
            r.targetId,
            r.targetSnapshotJson,
          ),
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          durationMs: durationBetween(r.startedAt, r.finishedAt),
          hasMidsceneReport: hasMidscene,
          reportUrl:
            hasMidscene || r.reportSummaryPath
              ? `/api/runs/${r.id}/report`
              : null,
          ...execCountsFromSummary(summary),
          stats: summary
            ? {
                total: summary.totalCases ?? 0,
                passed: summary.passedCases ?? 0,
                failed: summary.failedCases ?? 0,
                skipped: summary.skippedCases ?? 0,
              }
            : null,
        };
      });
    },

    async getRun(id) {
      const run = await ctx.runs.get(id);
      if (!run) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Run not found: ${id}`, 404);
      }
      const summary = parseRunSummary(run.summaryJson);
      const cases = await ctx.runs.listRunCases(id);
      const withSteps = [];
      for (const c of cases) {
        const steps = await ctx.runs.listRunSteps(c.id);
        const failedStep = steps.find((s) => s.status === "failed");
        let failedPayload: Record<string, unknown> | undefined;
        if (failedStep?.stepPayloadJson) {
          try {
            failedPayload = JSON.parse(failedStep.stepPayloadJson) as Record<
              string,
              unknown
            >;
          } catch {
            failedPayload = undefined;
          }
        }
        const fromSummary = summary?.cases?.find(
          (sc) =>
            sc.caseSlug === c.caseSlug ||
            (sc.caseId && sc.caseId === c.caseId),
        );
        const evidencePath =
          fromSummary?.evidencePath ?? failedStep?.evidencePath ?? null;
        withSteps.push({
          id: c.id,
          caseSlug: c.caseSlug,
          caseName: c.caseName,
          status: c.status,
          statusLabel: statusLabelZh(c.status),
          errorMessage: c.errorMessage ?? fromSummary?.error ?? null,
          reason: appendExecBackendHint(
            fromSummary?.reason ??
              (c.status === "failed"
                ? humanReason(
                    c.caseName,
                    c.errorMessage,
                    failedStep
                      ? {
                          position: failedStep.position,
                          stepType: failedStep.stepType,
                          payload: failedPayload,
                        }
                      : null,
                  )
                : null),
            failedPayload,
          ),
          position: c.position,
          durationMs: durationBetween(c.startedAt, c.finishedAt),
          evidenceUrl: evidencePath
            ? evidenceUrlFor(run.id, evidencePath)
            : fromSummary?.evidenceUrl ?? null,
          steps: steps.map((s) => {
            let payload: Record<string, unknown> = {};
            try {
              payload = JSON.parse(s.stepPayloadJson) as Record<
                string,
                unknown
              >;
            } catch {
              payload = {};
            }
            const exec = execMetaFromPayload(payload);
            return {
              id: s.id,
              position: s.position,
              stepType: s.stepType,
              stepTypeLabel: stepTypeLabelZh(s.stepType),
              status: s.status,
              statusLabel: statusLabelZh(s.status),
              summary: stepSummaryText(s.stepType, payload),
              errorMessage: s.errorMessage,
              durationMs: s.durationMs,
              evidenceUrl: s.evidencePath
                ? evidenceUrlFor(run.id, s.evidencePath)
                : null,
              stepPayloadJson: s.stepPayloadJson,
              ...(exec.backend ? { backend: exec.backend } : {}),
              ...(exec.modelCalls !== undefined
                ? { modelCalls: exec.modelCalls }
                : {}),
              ...(exec.strategy !== undefined ? { strategy: exec.strategy } : {}),
            };
          }),
        });
      }

      const hasMidscene = Boolean(run.reportMidscenePath);
      return {
        id: run.id,
        jobId: run.jobId,
        status: run.status,
        statusLabel: statusLabelZh(run.status),
        targetType: run.targetType,
        targetId: run.targetId,
        targetLabel: targetLabelFromRun(
          run.targetType,
          run.targetId,
          run.targetSnapshotJson,
        ),
        onCaseFail: run.onCaseFail,
        summaryJson: run.summaryJson,
        artifactsPath: run.artifactsPath,
        reportSummaryPath: run.reportSummaryPath,
        reportMidscenePath: run.reportMidscenePath,
        reportUrl:
          hasMidscene || run.reportSummaryPath
            ? `/api/runs/${run.id}/report`
            : null,
        hasMidsceneReport: hasMidscene,
        sessionMetaJson: run.sessionMetaJson,
        sessionSummary: sessionSummaryText(run.sessionMetaJson),
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        durationMs: durationBetween(run.startedAt, run.finishedAt),
        stats: {
          total: summary?.totalCases ?? cases.length,
          passed:
            summary?.passedCases ??
            cases.filter((c) => c.status === "passed").length,
          failed:
            summary?.failedCases ??
            cases.filter((c) => c.status === "failed").length,
          skipped:
            summary?.skippedCases ??
            cases.filter((c) => c.status === "skipped").length,
        },
        driverMode: summary?.driverMode ?? null,
        ...execCountsFromSummary(summary),
        cases: withSteps,
      };
    },

    async createRun(input) {
      const active = await ctx.jobs.findActiveExecute();
      if (active) {
        throw new DomainError(
          ErrorCode.EXECUTE_BUSY,
          `已有执行任务进行中（job ${active.id}）。同时仅允许 1 个 execute。`,
          409,
        );
      }

      if (input.targetType === "case") {
        const c = await ctx.cases.get(input.targetId);
        if (!c || c.deletedAt) {
          throw new DomainError(
            ErrorCode.NOT_FOUND,
            `Case not found: ${input.targetId}`,
            404,
          );
        }
        const parsed = parseCaseYaml(c.yamlBody);
        if (!parsed.ok) {
          throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
        }
      } else {
        const s = await ctx.suites.get(input.targetId);
        if (!s || s.deletedAt) {
          throw new DomainError(
            ErrorCode.NOT_FOUND,
            `Suite not found: ${input.targetId}`,
            404,
          );
        }
      }

      const jobId = ulid();
      await ctx.jobs.create({
        id: jobId,
        type: "execute",
        status: "queued",
        payloadJson: JSON.stringify({
          targetType: input.targetType,
          targetId: input.targetId,
          trigger: input.trigger ?? "api",
        }),
      });

      ctx.worker.kick();
      return { jobId, runId: null };
    },

    async pauseExecute() {
      const active = await ctx.jobs.findActiveExecute();
      if (!active) {
        throw new DomainError(
          ErrorCode.NOT_FOUND,
          "当前没有正在执行的任务",
          409,
        );
      }
      runControl.pause(active.id);
      return { jobId: active.id, paused: true };
    },

    async resumeExecute() {
      const active = await ctx.jobs.findActiveExecute();
      if (!active) {
        throw new DomainError(
          ErrorCode.NOT_FOUND,
          "当前没有正在执行的任务",
          409,
        );
      }
      if (runControl.isAborted(active.id)) {
        throw new DomainError(
          ErrorCode.EXECUTE_ABORTED,
          "任务正在中止，不能继续",
          409,
        );
      }
      runControl.resume(active.id);
      return { jobId: active.id, paused: false };
    },

    async abortExecute() {
      const active = await ctx.jobs.findActiveExecute();
      if (!active) {
        throw new DomainError(
          ErrorCode.NOT_FOUND,
          "当前没有正在执行的任务",
          409,
        );
      }
      runControl.abort(active.id);
      return { jobId: active.id, aborted: true };
    },

    async getJob(id) {
      const job = await ctx.jobs.get(id);
      if (!job) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Job not found: ${id}`, 404);
      }
      return {
        id: job.id,
        type: job.type,
        status: job.status,
        runId: job.runId,
        errorCode: job.errorCode,
        errorMessage: job.errorMessage,
        resultJson: job.resultJson,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
      };
    },

    async getSettingsPublic() {
      const all = await ctx.settings.getAll();
      let business_page: object | null = null;
      if (all.business_page) {
        try {
          business_page = JSON.parse(all.business_page) as object;
        } catch {
          business_page = { raw: all.business_page };
        }
      }

      const llm = await ctx.resolveLlm();
      const storedKey = all.generator_api_key ?? "";
      const keyHint =
        storedKey.length > 4
          ? `****${storedKey.slice(-4)}`
          : storedKey
            ? "****"
            : null;

      const midKey = all.midscene_api_key ?? "";
      const midKeyHint =
        midKey.length > 4
          ? `****${midKey.slice(-4)}`
          : midKey
            ? "****"
            : null;
      // midscene_configured: actual resolve (settings + env), not a stale flag
      const midConfigured = Boolean(
        (midKey || process.env.MIDSCENE_MODEL_API_KEY || process.env.BAA_MIDSCENE_API_KEY) &&
          (all.midscene_model ||
            process.env.MIDSCENE_MODEL_NAME ||
            process.env.BAA_MIDSCENE_MODEL),
      );

      return {
        cdp_url: all.cdp_url ?? null,
        business_page,
        on_case_fail_default: all.on_case_fail_default ?? "continue",
        ui_driver_mode: all.ui_driver_mode ?? "midscene",
        midscene_configured: midConfigured,
        midscene_model: all.midscene_model || process.env.MIDSCENE_MODEL_NAME || process.env.BAA_MIDSCENE_MODEL || null,
        midscene_base_url:
          all.midscene_base_url ||
          process.env.MIDSCENE_MODEL_BASE_URL ||
          process.env.BAA_MIDSCENE_BASE_URL ||
          null,
        midscene_model_family:
          all.midscene_model_family ||
          process.env.MIDSCENE_MODEL_FAMILY ||
          process.env.BAA_MIDSCENE_MODEL_FAMILY ||
          null,
        midscene_api_key_set: Boolean(midKey) || Boolean(process.env.MIDSCENE_MODEL_API_KEY || process.env.BAA_MIDSCENE_API_KEY),
        midscene_api_key_hint: midKeyHint,
        ...jiraPublicSettings(all),
        generator_configured: llm.configured,
        generator_model:
          all.generator_model || llm.model || null,
        generator_base_url:
          all.generator_base_url || llm.baseUrl || null,
        generator_api_key_set: Boolean(storedKey) || llm.configured,
        generator_api_key_hint: keyHint,
        generator_source: llm.source ?? null,
        app_display_name: all.app_display_name || "业务验收",
        smoke_suite_id: all.smoke_suite_id ?? null,
        full_suite_id: all.full_suite_id ?? null,
        ...uiExecPolicyPublic(all.ui_exec_policy),
      };
    },

    async testGenerator(input = {}) {
      const overlay = {
        baseUrl: input.base_url?.trim() || undefined,
        apiKey: input.api_key?.trim() || undefined,
        model: input.model?.trim() || undefined,
      };
      const llm = await ctx.resolveLlm(overlay);
      if (!llm.configured) {
        throw new DomainError(
          ErrorCode.GENERATOR_NOT_CONFIGURED,
          "未配置生成模型。请填写 Base URL、Model 和 API Key（或已保存/环境变量），然后再测。",
          400,
        );
      }
      const started = Date.now();
      try {
        const reply = await llm.complete(
          [
            {
              role: "user",
              content: "Reply with the single word ok and nothing else.",
            },
          ],
          { signal: AbortSignal.timeout(15_000) },
        );
        const preview = (reply ?? "").trim().slice(0, 200);
        if (!preview) {
          throw new DomainError(
            ErrorCode.GENERATOR_FAILED,
            "生成模型返回空内容",
            502,
          );
        }
        return {
          ok: true as const,
          model: llm.model,
          latency_ms: Date.now() - started,
          reply_preview: preview,
          source: llm.source ?? null,
        };
      } catch (err) {
        if (err instanceof DomainError) throw err;
        const message = err instanceof Error ? err.message : String(err);
        const timedOut =
          (err instanceof Error && err.name === "AbortError") ||
          /超时/.test(message);
        throw new DomainError(
          ErrorCode.GENERATOR_FAILED,
          timedOut ? "测试超时（15 秒内未返回）" : message,
          timedOut ? 504 : 502,
        );
      }
    },

    async testMidscene(input = {}) {
      const overlay = {
        baseUrl: input.base_url?.trim() || undefined,
        apiKey: input.api_key?.trim() || undefined,
        model: input.model?.trim() || undefined,
        family: input.family?.trim() || undefined,
      };
      const mid = await ctx.resolveMidscene(overlay);
      if (!mid.configured) {
        throw new DomainError(
          ErrorCode.MIDSCENE_NOT_CONFIGURED,
          "未配置 Midscene。请填写 Base URL、Model 和 API Key（或已保存/环境变量），然后再测。",
          400,
        );
      }
      const started = Date.now();
      try {
        const reply = await mid.complete({
          signal: AbortSignal.timeout(15_000),
        });
        const preview = (reply ?? "").trim().slice(0, 200);
        if (!preview) {
          throw new DomainError(
            ErrorCode.MIDSCENE_FAILED,
            "Midscene 返回空内容",
            502,
          );
        }
        return {
          ok: true as const,
          model: mid.model,
          family: mid.family,
          latency_ms: Date.now() - started,
          reply_preview: preview,
          source: mid.source ?? null,
        };
      } catch (err) {
        if (err instanceof DomainError) throw err;
        const message = err instanceof Error ? err.message : String(err);
        const timedOut =
          (err instanceof Error && err.name === "AbortError") ||
          /超时/.test(message);
        throw new DomainError(
          ErrorCode.MIDSCENE_FAILED,
          timedOut ? "测试超时（15 秒内未返回）" : message,
          timedOut ? 504 : 502,
        );
      }
    },

    async generateCase(input) {
      try {
        const llm = await ctx.resolveLlm();
        const result = await generateCaseFromPlain(llm, {
          plainText: input.plainText,
          name: input.name,
          slug: input.slug,
          fallbackRules: input.fallbackRules ?? true,
        });

        let saved: CaseDetail | undefined;
        if (input.save) {
          saved = await this.createCase({
            yamlBody: result.yamlBody,
            status: "active",
            sourceType: "paste",
            sourcePlainText: input.plainText,
          });
        }

        return {
          form: result.form,
          yamlBody: result.yamlBody,
          warnings: result.warnings,
          source: result.source,
          model: result.model,
          case: saved,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("未配置生成模型")) {
          throw new DomainError(
            ErrorCode.GENERATOR_NOT_CONFIGURED,
            message,
            400,
          );
        }
        throw new DomainError(ErrorCode.GENERATOR_FAILED, message, 502);
      }
    },

    async importJiraCases(input) {
      return importJiraCasesImpl(ctx, this, input);
    },

    async updateSettings(input) {
      const hasAny =
        input.cdp_url !== undefined ||
        input.business_page !== undefined ||
        input.on_case_fail_default !== undefined ||
        input.ui_driver_mode !== undefined ||
        input.generator_base_url !== undefined ||
        input.generator_api_key !== undefined ||
        input.generator_model !== undefined ||
        input.clear_generator_api_key !== undefined ||
        input.midscene_base_url !== undefined ||
        input.midscene_api_key !== undefined ||
        input.midscene_model !== undefined ||
        input.midscene_model_family !== undefined ||
        input.clear_midscene_api_key !== undefined ||
        input.app_display_name !== undefined ||
        input.smoke_suite_id !== undefined ||
        input.full_suite_id !== undefined ||
        input.jira_base_url !== undefined ||
        input.jira_username !== undefined ||
        input.jira_api_token !== undefined ||
        input.clear_jira_api_token !== undefined ||
        input.jira_field_priority !== undefined ||
        input.jira_field_suite !== undefined ||
        input.jira_field_precondition !== undefined ||
        input.jira_test_issue_type_name !== undefined ||
        input.ui_exec_policy !== undefined ||
        input.clear_ui_exec_policy !== undefined;
      if (!hasAny) {
        throw new DomainError(
          ErrorCode.VALIDATION_FAILED,
          "No settings fields to update",
          400,
        );
      }
      if (input.cdp_url !== undefined) {
        await ctx.settings.set("cdp_url", input.cdp_url.trim());
      }
      if (input.business_page !== undefined) {
        await ctx.settings.set(
          "business_page",
          JSON.stringify({
            urlIncludes: input.business_page.urlIncludes ?? [],
            titleIncludes: input.business_page.titleIncludes ?? [],
          }),
        );
      }
      if (input.on_case_fail_default !== undefined) {
        await ctx.settings.set(
          "on_case_fail_default",
          input.on_case_fail_default,
        );
      }
      if (input.ui_driver_mode !== undefined) {
        await ctx.settings.set("ui_driver_mode", input.ui_driver_mode);
      }
      if (input.generator_base_url !== undefined) {
        await ctx.settings.set(
          "generator_base_url",
          input.generator_base_url.trim(),
        );
      }
      if (input.generator_model !== undefined) {
        await ctx.settings.set(
          "generator_model",
          input.generator_model.trim(),
        );
      }
      if (input.clear_generator_api_key) {
        await ctx.settings.set("generator_api_key", "");
      } else if (
        input.generator_api_key !== undefined &&
        input.generator_api_key.trim() !== ""
      ) {
        // empty string on purpose means "leave unchanged" when user doesn't retype key
        await ctx.settings.set(
          "generator_api_key",
          input.generator_api_key.trim(),
        );
      }
      if (input.midscene_base_url !== undefined) {
        await ctx.settings.set(
          "midscene_base_url",
          input.midscene_base_url.trim(),
        );
      }
      if (input.midscene_model !== undefined) {
        await ctx.settings.set(
          "midscene_model",
          input.midscene_model.trim(),
        );
      }
      if (input.midscene_model_family !== undefined) {
        await ctx.settings.set(
          "midscene_model_family",
          input.midscene_model_family.trim(),
        );
      }
      if (input.clear_midscene_api_key) {
        await ctx.settings.set("midscene_api_key", "");
      } else if (
        input.midscene_api_key !== undefined &&
        input.midscene_api_key.trim() !== ""
      ) {
        await ctx.settings.set(
          "midscene_api_key",
          input.midscene_api_key.trim(),
        );
      }
      if (input.app_display_name !== undefined) {
        await ctx.settings.set(
          "app_display_name",
          input.app_display_name.trim() || "业务验收",
        );
      }
      if (input.smoke_suite_id !== undefined) {
        await ctx.settings.set("smoke_suite_id", input.smoke_suite_id.trim());
      }
      if (input.full_suite_id !== undefined) {
        await ctx.settings.set("full_suite_id", input.full_suite_id.trim());
      }
      if (input.jira_base_url !== undefined) {
        await ctx.settings.set("jira_base_url", input.jira_base_url.trim());
      }
      if (input.jira_username !== undefined) {
        await ctx.settings.set("jira_username", input.jira_username.trim());
      }
      if (input.clear_jira_api_token) {
        await ctx.settings.set("jira_api_token", "");
      } else if (
        input.jira_api_token !== undefined &&
        input.jira_api_token.trim() !== ""
      ) {
        await ctx.settings.set("jira_api_token", input.jira_api_token.trim());
      }
      if (input.jira_field_priority !== undefined) {
        await ctx.settings.set(
          "jira_field_priority",
          input.jira_field_priority.trim(),
        );
      }
      if (input.jira_field_suite !== undefined) {
        await ctx.settings.set(
          "jira_field_suite",
          input.jira_field_suite.trim(),
        );
      }
      if (input.jira_field_precondition !== undefined) {
        await ctx.settings.set(
          "jira_field_precondition",
          input.jira_field_precondition.trim(),
        );
      }
      if (input.jira_test_issue_type_name !== undefined) {
        await ctx.settings.set(
          "jira_test_issue_type_name",
          input.jira_test_issue_type_name.trim(),
        );
      }
      if (input.clear_ui_exec_policy === true || input.ui_exec_policy === "") {
        await ctx.settings.set("ui_exec_policy", "");
      } else if (input.ui_exec_policy !== undefined) {
        await ctx.settings.set("ui_exec_policy", input.ui_exec_policy);
      }
      return this.getSettingsPublic();
    },

    async getWorkbench() {
      const wb = await buildWorkbench({
        settings: ctx.settings,
        cases: ctx.cases,
        suites: ctx.suites,
        jobs: ctx.jobs,
        runs: ctx.runs,
        getSessionStatus: () => this.getSessionStatus(),
      });
      return {
        ...wb,
        paused: Boolean(wb.busyJobId && runControl.isPaused(wb.busyJobId)),
        aborting: Boolean(wb.busyJobId && runControl.isAborted(wb.busyJobId)),
      };
    },
  };
}

function uiExecPolicyPublic(storedRaw: string | undefined): {
  ui_exec_policy: "playwright_first" | "midscene_only";
  ui_exec_policy_set: boolean;
  ui_exec_policy_stored: "" | "playwright_first" | "midscene_only";
} {
  const stored = (storedRaw ?? "").trim();
  const set = stored.length > 0;
  return {
    ui_exec_policy: parseUiExecPolicy(storedRaw),
    ui_exec_policy_set: set,
    ui_exec_policy_stored:
      stored === "playwright_first" || stored === "midscene_only" ? stored : "",
  };
}

function jiraPublicSettings(
  all: Record<string, string>,
): Record<string, string | boolean | null> {
  const cfg = resolveJiraConfig({
    baseUrl: all.jira_base_url,
    username: all.jira_username,
    apiToken: all.jira_api_token,
    fieldPriority: all.jira_field_priority,
    fieldSuite: all.jira_field_suite,
    fieldPrecondition: all.jira_field_precondition,
    testIssueTypeName: all.jira_test_issue_type_name,
  });
  const storedToken = all.jira_api_token ?? "";
  const envToken = Boolean(
    process.env.BAA_JIRA_API_TOKEN?.trim() || process.env.JIRA_API_TOKEN?.trim(),
  );
  const tokenHint =
    storedToken.length > 4
      ? `****${storedToken.slice(-4)}`
      : storedToken
        ? "****"
        : null;

  return {
    jira_configured: Boolean(cfg),
    jira_base_url: cfg?.baseUrl ?? all.jira_base_url ?? null,
    jira_username: cfg?.username ?? all.jira_username ?? null,
    jira_api_token_set: Boolean(storedToken) || envToken,
    jira_api_token_hint: tokenHint,
    jira_source: cfg?.source ?? null,
    jira_field_priority:
      all.jira_field_priority || cfg?.fields.priority || DEFAULT_JIRA_FIELDS.priority,
    jira_field_suite:
      all.jira_field_suite || cfg?.fields.suite || DEFAULT_JIRA_FIELDS.suite,
    jira_field_precondition:
      all.jira_field_precondition ||
      cfg?.fields.precondition ||
      DEFAULT_JIRA_FIELDS.precondition,
    jira_test_issue_type_name:
      all.jira_test_issue_type_name ||
      cfg?.testIssueTypeName ||
      DEFAULT_TEST_ISSUE_TYPE_NAME,
  };
}

function mapJiraErrToItemError(err: unknown): { code: string; message: string } {
  if (err instanceof DomainError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof NormalizeError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof JiraHttpError) {
    return { code: err.code, message: err.message };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { code: ErrorCode.INTERNAL, message };
}

async function allocSlug(
  cases: CaseRepo,
  key: string,
): Promise<string> {
  const base = suggestedSlugFromKey(key);
  const existing = await cases.getBySlug(base);
  if (!existing) return base;
  return `${base}-${ulid().slice(-6).toLowerCase()}`;
}

async function persistJiraCase(
  ctx: AppContext,
  services: Pick<AppServices, "createCase">,
  input: {
    yamlBody: string;
    name: string;
    priority: "p0" | "p1" | "p2";
    summary: string | null;
    groupKey: string | null;
    sourceRef: string;
    sourceUrl: string;
    onExists: "update" | "skip" | "fail";
  },
): Promise<{
  action: "created" | "updated" | "skipped";
  case: CaseDetail;
  executionPreserved: boolean;
  persistWarnings: string[];
}> {
  const parsed0 = parseCaseYaml(input.yamlBody);
  if (!parsed0.ok) {
    throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed0.error, 400);
  }

  const active = await ctx.cases.getBySourceRef(
    "jira_test_case",
    input.sourceRef,
  );
  if (active) {
    if (input.onExists === "skip") {
      return {
        action: "skipped",
        case: toCaseDetail(active, STAGE_DEFAULT),
        executionPreserved: false,
        persistWarnings: [],
      };
    }
    if (input.onExists === "fail") {
      throw new DomainError(
        ErrorCode.VALIDATION_FAILED,
        `已存在: ${input.sourceRef}`,
        409,
      );
    }
    const yamlBody = ensureYamlId(input.yamlBody, active.slug);
    const reparse = parseCaseYaml(yamlBody);
    if (!reparse.ok) {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, reparse.error, 400);
    }
    return writeJiraCaseUpdate(ctx, active, input, yamlBody);
  }

  const deleted = await ctx.cases.getBySourceRef(
    "jira_test_case",
    input.sourceRef,
    { includeDeleted: true },
  );
  if (deleted?.deletedAt) {
    if (input.onExists === "skip") {
      return {
        action: "skipped",
        case: toCaseDetail(deleted, STAGE_DEFAULT),
        executionPreserved: false,
        persistWarnings: [],
      };
    }
    if (input.onExists === "fail") {
      throw new DomainError(
        ErrorCode.VALIDATION_FAILED,
        `已存在(已删除): ${input.sourceRef}`,
        409,
      );
    }
    const restored = await ctx.cases.restore(deleted.id);
    const yamlBody = ensureYamlId(input.yamlBody, deleted.slug);
    const reparse = parseCaseYaml(yamlBody);
    if (!reparse.ok) {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, reparse.error, 400);
    }
    return writeJiraCaseUpdate(ctx, restored, input, yamlBody);
  }

  const slug = await allocSlug(ctx.cases, input.sourceRef);
  const yamlBody = ensureYamlId(input.yamlBody, slug);
  const created = await services.createCase({
    yamlBody,
    status: "active",
    sourceType: "jira_test_case",
    sourceRef: input.sourceRef,
    sourceUrl: input.sourceUrl,
    priority: input.priority,
    summary: input.summary,
    groupKey: input.groupKey,
  });
  return {
    action: "created",
    case: created,
    executionPreserved: false,
    persistWarnings: [],
  };
}

async function writeJiraCaseUpdate(
  ctx: AppContext,
  row: CaseRecord,
  input: {
    name: string;
    priority: "p0" | "p1" | "p2";
    summary: string | null;
    groupKey: string | null;
    sourceRef: string;
    sourceUrl: string;
  },
  yamlBody: string,
): Promise<{
  action: "updated";
  case: CaseDetail;
  executionPreserved: boolean;
  persistWarnings: string[];
}> {
  const fp = fingerprintYamlBody(yamlBody);
  const preserveExec = Boolean(row.compiledFromFingerprint);
  const meta = {
    name: input.name,
    status: "active" as const,
    sourceType: "jira_test_case" as const,
    sourceRef: input.sourceRef,
    sourceUrl: input.sourceUrl,
    priority: input.priority,
    summary: input.summary,
    groupKey: input.groupKey,
    sourceYamlBody: yamlBody,
    sourceFingerprint: fp,
  };
  if (preserveExec) {
    const updated = await ctx.cases.update(row.id, meta);
    return {
      action: "updated",
      case: toCaseDetail(updated, STAGE_DEFAULT),
      executionPreserved: true,
      persistWarnings: ["已更新来源，执行正文未改（来源已更新）"],
    };
  }
  const updated = await ctx.cases.update(row.id, {
    ...meta,
    yamlBody,
    checksum: checksum(yamlBody),
    compiledFromFingerprint: null,
  });
  return {
    action: "updated",
    case: toCaseDetail(updated, STAGE_DEFAULT),
    executionPreserved: false,
    persistWarnings: [],
  };
}

async function importJiraCasesImpl(
  ctx: AppContext,
  services: Pick<AppServices, "createCase">,
  input: ImportJiraCasesRequest,
): Promise<ImportJiraCasesResponse> {
  if (!ctx.resolveJira || !ctx.resolveJiraConfig) {
    throw new DomainError(
      ErrorCode.JIRA_NOT_CONFIGURED,
      "Jira 导入未接线（daemon 需注入 resolveJira）",
      400,
    );
  }

  const clientOrNull = await ctx.resolveJira();
  const cfgOrNull = await ctx.resolveJiraConfig();
  if (!clientOrNull || !cfgOrNull) {
    throw new DomainError(
      ErrorCode.JIRA_NOT_CONFIGURED,
      "未配置 Jira（请在设置填写 Base URL / 用户名 / API Token，或设置 JIRA_* 环境变量）",
      400,
    );
  }
  const client: JiraRestClient = clientOrNull;
  const cfg: JiraConfig = cfgOrNull;

  const keys = parseJiraKeys({ text: input.text, keys: input.keys });
  if (keys.length === 0) {
    throw new DomainError(
      ErrorCode.VALIDATION_FAILED,
      "未解析到任何 Jira key（示例：EIMAGE-40842 或 browse URL）",
      400,
    );
  }
  if (keys.length > JIRA_IMPORT_MAX_KEYS) {
    throw new DomainError(
      ErrorCode.VALIDATION_FAILED,
      `一次最多导入 ${JIRA_IMPORT_MAX_KEYS} 个 key，当前 ${keys.length}`,
      400,
    );
  }

  const onExists = input.onExists ?? "update";
  const budgetCtrl = new AbortController();
  const budgetTimer = setTimeout(
    () => budgetCtrl.abort(),
    JIRA_IMPORT_MAX_DURATION_MS,
  );

  // Auth probe (serial) — prefer myself
  try {
    await client.getMyself();
  } catch (err) {
    clearTimeout(budgetTimer);
    if (err instanceof JiraHttpError && err.code === "JIRA_AUTH_FAILED") {
      throw new DomainError(ErrorCode.JIRA_AUTH_FAILED, err.message, 400);
    }
    if (err instanceof JiraHttpError && err.code === "JIRA_NETWORK_ERROR") {
      throw new DomainError(ErrorCode.JIRA_NETWORK_ERROR, err.message, 502);
    }
    // myself may 404 on some setups — fall back to first issue
    try {
      await client.getIssue(keys[0]!);
    } catch (err2) {
      if (err2 instanceof JiraHttpError && err2.code === "JIRA_AUTH_FAILED") {
        throw new DomainError(ErrorCode.JIRA_AUTH_FAILED, err2.message, 400);
      }
      if (err2 instanceof JiraHttpError && err2.code === "JIRA_NETWORK_ERROR") {
        throw new DomainError(ErrorCode.JIRA_NETWORK_ERROR, err2.message, 502);
      }
      // 404 on first key is ok — proceed; per-key will report
    }
  }

  const results: ImportJiraCaseResult[] = new Array(keys.length);
  let authFailRemaining = false;
  let nextIndex = 0;

  async function processOne(index: number, key: string): Promise<void> {
    if (budgetCtrl.signal.aborted || authFailRemaining) {
      results[index] = {
        key,
        ok: false,
        error: {
          code: authFailRemaining
            ? ErrorCode.JIRA_AUTH_FAILED
            : ErrorCode.JIRA_IMPORT_CANCELLED,
          message: authFailRemaining
            ? "鉴权失败，后续 key 已跳过"
            : "导入超时或已取消",
        },
      };
      return;
    }

    try {
      const issue = await client.getIssue(key);
      if (budgetCtrl.signal.aborted) {
        results[index] = {
          key,
          ok: false,
          error: {
            code: ErrorCode.JIRA_IMPORT_CANCELLED,
            message: "导入超时或已取消",
          },
        };
        return;
      }
      const steps = await client.getTestCaseSteps(key);
      const normalized = normalizeJiraIssue(issue, steps, cfg);
      const draftSlug = suggestedSlugFromKey(normalized.key);
      const yamlBody = normalizedToYamlBody(normalized, draftSlug);
      const persisted = await persistJiraCase(ctx, services, {
        yamlBody,
        name: normalized.name,
        priority: normalized.priority,
        summary: normalized.summary,
        groupKey: normalized.groupKey,
        sourceRef: normalized.key,
        sourceUrl: normalized.browseUrl,
        onExists,
      });
      results[index] = {
        key,
        ok: true,
        action: persisted.action,
        caseId: persisted.case.id,
        slug: persisted.case.slug,
        name: persisted.case.name,
        warnings: [...normalized.warnings, ...persisted.persistWarnings],
        mappingSource: normalized.mappingSource,
      };
    } catch (err) {
      if (err instanceof JiraHttpError && err.code === "JIRA_AUTH_FAILED") {
        authFailRemaining = true;
      }
      results[index] = {
        key,
        ok: false,
        error: mapJiraErrToItemError(err),
      };
    }
  }

  async function worker(): Promise<void> {
    while (true) {
      if (budgetCtrl.signal.aborted || authFailRemaining) {
        // drain remaining as cancelled
        while (nextIndex < keys.length) {
          const i = nextIndex++;
          const key = keys[i]!;
          if (!results[i]) {
            results[i] = {
              key,
              ok: false,
              error: {
                code: authFailRemaining
                  ? ErrorCode.JIRA_AUTH_FAILED
                  : ErrorCode.JIRA_IMPORT_CANCELLED,
                message: authFailRemaining
                  ? "鉴权失败，后续 key 已跳过"
                  : "导入超时或已取消",
              },
            };
          }
        }
        return;
      }
      const i = nextIndex++;
      if (i >= keys.length) return;
      await processOne(i, keys[i]!);
    }
  }

  try {
    const pool = Array.from(
      { length: Math.min(JIRA_IMPORT_CONCURRENCY, keys.length) },
      () => worker(),
    );
    await Promise.all(pool);
  } finally {
    clearTimeout(budgetTimer);
  }

  // fill any holes
  for (let i = 0; i < keys.length; i++) {
    if (!results[i]) {
      results[i] = {
        key: keys[i]!,
        ok: false,
        error: {
          code: ErrorCode.JIRA_IMPORT_CANCELLED,
          message: "导入超时或已取消",
        },
      };
    }
  }

  const summary = {
    total: results.length,
    created: results.filter((r) => r.action === "created").length,
    updated: results.filter((r) => r.action === "updated").length,
    skipped: results.filter((r) => r.action === "skipped").length,
    failed: results.filter((r) => !r.ok).length,
    cancelled: results.filter(
      (r) => r.error?.code === ErrorCode.JIRA_IMPORT_CANCELLED,
    ).length,
  };

  return { summary, results };
}

function statusLabelZh(status: string): string {
  switch (status) {
    case "passed":
      return "通过";
    case "failed":
      return "失败";
    case "running":
      return "运行中";
    case "pending":
      return "等待中";
    case "skipped":
      return "跳过";
    case "aborted":
      return "已中止";
    case "error":
      return "异常";
    default:
      return status;
  }
}

function stepTypeLabelZh(stepType: string): string {
  switch (stepType) {
    case "act":
      return "操作";
    case "input":
      return "输入";
    case "assert":
      return "断言";
    case "assertDom":
      return "DOM断言";
    case "query":
      return "查询";
    case "wait":
      return "等待";
    case "scroll":
      return "滚动";
    default:
      return stepType;
  }
}

function durationBetween(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
): number | null {
  if (!startedAt || !finishedAt) return null;
  const a = Date.parse(startedAt);
  const b = Date.parse(finishedAt);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return b - a;
}

function targetLabelFromRun(
  targetType: string,
  targetId: string,
  snapshotJson: string | null,
): string {
  if (targetType === "suite") {
    try {
      const snap = snapshotJson
        ? (JSON.parse(snapshotJson) as { name?: string; slug?: string })
        : null;
      if (snap?.name) return snap.name;
      if (snap?.slug === "smoke") return "冒烟集";
      if (snap?.slug === "full") return "全量集";
      if (snap?.slug) return `套件 ${snap.slug}`;
    } catch {
      /* ignore */
    }
    return `套件 ${targetId.slice(0, 8)}…`;
  }
  try {
    const snap = snapshotJson
      ? (JSON.parse(snapshotJson) as { name?: string; slug?: string })
      : null;
    if (snap?.name) return `单用例 · ${snap.name}`;
    if (snap?.slug) return `单用例 · ${snap.slug}`;
  } catch {
    /* ignore */
  }
  return `单用例 · ${targetId.slice(0, 8)}…`;
}

interface ParsedRunSummary {
  totalCases?: number;
  passedCases?: number;
  failedCases?: number;
  skippedCases?: number;
  driverMode?: string;
  vlCalls?: number;
  stepBackendCounts?: unknown;
  cases?: {
    caseId?: string | null;
    caseSlug?: string;
    caseName?: string;
    status?: string;
    error?: string | null;
    reason?: string | null;
    evidencePath?: string | null;
    evidenceUrl?: string | null;
  }[];
}

function execCountsFromSummary(summary: ParsedRunSummary | null): {
  vlCalls?: number;
  stepBackendCounts?: StepBackendCounts;
} {
  if (!summary) return {};
  const stepBackendCounts = normalizeStepBackendCounts(
    summary.stepBackendCounts,
  );
  return {
    ...(typeof summary.vlCalls === "number" ? { vlCalls: summary.vlCalls } : {}),
    ...(stepBackendCounts ? { stepBackendCounts } : {}),
  };
}

function parseRunSummary(summaryJson: string | null): ParsedRunSummary | null {
  if (!summaryJson) return null;
  try {
    return JSON.parse(summaryJson) as ParsedRunSummary;
  } catch {
    return null;
  }
}

export function stepSummaryText(
  stepType: string,
  payload: Record<string, unknown>,
): string {
  const scroll = payload.scroll;
  if (scroll && typeof scroll === "object" && !Array.isArray(scroll)) {
    const until = (scroll as { until?: unknown }).until;
    if (typeof until === "string" && until.trim()) {
      return `滚动直到「${until.trim()}」`;
    }
  }
  if (typeof payload.act === "string") return payload.act;
  if (typeof payload.assert === "string") return payload.assert;
  if (typeof payload.instruction === "string") return payload.instruction;
  if (typeof payload.target === "string") {
    const text = typeof payload.text === "string" ? payload.text : "";
    return text ? `${payload.target} ← ${text}` : String(payload.target);
  }
  if (typeof payload.prompt === "string") return payload.prompt;
  if (typeof payload.for === "string") return `等待：${payload.for}`;
  if (typeof payload.ms === "number") return `等待 ${payload.ms}ms`;
  if (typeof payload.name === "string") return payload.name;
  return stepTypeLabelZh(stepType);
}

function humanReason(
  caseName: string,
  errorMessage: string | null | undefined,
  failedStep?: {
    position: number;
    stepType: string;
    payload?: Record<string, unknown>;
  } | null,
): string | null {
  if (!errorMessage && !failedStep) return null;
  if (failedStep) {
    const summary = failedStep.payload
      ? stepSummaryText(failedStep.stepType, failedStep.payload)
      : errorMessage || "未知错误";
    return appendExecBackendHint(
      `步骤 ${failedStep.position + 1}（${stepTypeLabelZh(failedStep.stepType)}）失败：${String(summary).slice(0, 200)}`,
      failedStep.payload,
    );
  }
  return `${caseName} 失败：${(errorMessage ?? "未知错误").slice(0, 200)}`;
}

function evidenceUrlFor(runId: string, evidencePath: string): string {
  const normalized = evidencePath.replace(/\\/g, "/");
  const prefix = `runs/${runId}/`;
  const rel = normalized.startsWith(prefix)
    ? normalized.slice(prefix.length)
    : normalized.replace(/^\/+/, "");
  return `/api/runs/${runId}/files/${rel}`;
}

function sessionSummaryText(sessionMetaJson: string | null): string | null {
  if (!sessionMetaJson) return null;
  try {
    const m = JSON.parse(sessionMetaJson) as {
      url?: string;
      title?: string;
      cdpUrl?: string;
    };
    const parts: string[] = [];
    if (m.title) parts.push(m.title);
    if (m.url) parts.push(m.url);
    if (m.cdpUrl) parts.push(`CDP ${m.cdpUrl}`);
    return parts.length ? parts.join(" · ") : null;
  } catch {
    return null;
  }
}
