import { createHash } from "node:crypto";
import { ulid } from "ulid";
import type {
  CaseRecord,
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import {
  ErrorCode,
  parseCaseYaml,
  type CaseFormModel,
  type CreateRun,
  type GenerateCaseRequest,
  type SessionStatus,
  type UpdateSettings,
  type UpsertCase,
} from "@baa/schema";
import { generateCaseFromPlain, sessionReady, type LlmComplete } from "@baa/skills";
import type { BrowserTools, UiTools } from "@baa/tools";
import { DomainError } from "./errors.js";
import type { JobWorker } from "./job-worker.js";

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
  /** Resolve LLM from latest settings + env on each call */
  resolveLlm: () => Promise<LlmComplete>;
}

export interface CaseDetail {
  id: string;
  slug: string;
  name: string;
  yamlBody: string;
  status: string;
  sourceType: string;
  sourceRef: string | null;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RunDetail {
  id: string;
  jobId: string;
  status: string;
  targetType: string;
  targetId: string;
  onCaseFail: string;
  summaryJson: string | null;
  artifactsPath: string | null;
  reportSummaryPath: string | null;
  sessionMetaJson: string | null;
  startedAt: string;
  finishedAt: string | null;
  cases: {
    id: string;
    caseSlug: string;
    caseName: string;
    status: string;
    errorMessage: string | null;
    position: number;
    steps: {
      id: string;
      position: number;
      stepType: string;
      status: string;
      errorMessage: string | null;
      durationMs: number | null;
      stepPayloadJson: string;
    }[];
  }[];
}

export interface AppServices {
  getSessionStatus(): Promise<SessionStatus>;
  listCases(): Promise<
    {
      id: string;
      slug: string;
      name: string;
      status: string;
      updatedAt: string;
    }[]
  >;
  getCase(id: string): Promise<CaseDetail>;
  createCase(input: UpsertCase): Promise<CaseDetail>;
  updateCase(id: string, input: UpsertCase): Promise<CaseDetail>;
  deleteCase(id: string): Promise<void>;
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
      targetType: string;
      targetId: string;
      startedAt: string;
      finishedAt: string | null;
    }[]
  >;
  getRun(id: string): Promise<RunDetail>;
  createRun(input: CreateRun): Promise<{ jobId: string; runId: string | null }>;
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
  generateCase(input: GenerateCaseRequest): Promise<{
    form: CaseFormModel;
    yamlBody: string;
    warnings: string[];
    source: "llm" | "rules";
    model: string | null;
    case?: CaseDetail;
  }>;
}

function checksum(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function toCaseDetail(c: CaseRecord): CaseDetail {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    yamlBody: c.yamlBody,
    status: c.status,
    sourceType: c.sourceType,
    sourceRef: c.sourceRef,
    sourceUrl: c.sourceUrl,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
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
  return {
    async getSessionStatus() {
      const cdpUrl =
        (await ctx.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
      const { urlIncludes, titleIncludes } = await readBusinessPage(
        ctx.settings,
      );

      const result = await sessionReady(ctx.browser, {
        cdpUrl,
        urlIncludes,
        titleIncludes,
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
    },

    async listCases() {
      const rows = await ctx.cases.list({});
      return rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        status: c.status,
        updatedAt: c.updatedAt,
      }));
    },

    async getCase(id) {
      const c = await ctx.cases.get(id);
      if (!c || c.deletedAt) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
      }
      return toCaseDetail(c);
    },

    async createCase(input) {
      const parsed = parseCaseYaml(input.yamlBody);
      if (!parsed.ok) {
        throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
      }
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
        yamlBody: input.yamlBody,
        status: input.status ?? "active",
        sourceType: input.sourceType ?? "manual",
        sourceRef: input.sourceRef ?? parsed.data.source?.key ?? null,
        sourceUrl: input.sourceUrl ?? parsed.data.source?.url ?? null,
      });
      await ctx.cases.update(created.id, {
        checksum: checksum(input.yamlBody),
      });
      return toCaseDetail((await ctx.cases.get(created.id))!);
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

      const updated = await ctx.cases.update(id, {
        name: parsed.data.name,
        yamlBody: input.yamlBody,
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
        checksum: checksum(input.yamlBody),
      });
      return toCaseDetail(updated);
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
      return rows.map((r) => ({
        id: r.id,
        status: r.status,
        targetType: r.targetType,
        targetId: r.targetId,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
      }));
    },

    async getRun(id) {
      const run = await ctx.runs.get(id);
      if (!run) {
        throw new DomainError(ErrorCode.NOT_FOUND, `Run not found: ${id}`, 404);
      }
      const cases = await ctx.runs.listRunCases(id);
      const withSteps = [];
      for (const c of cases) {
        const steps = await ctx.runs.listRunSteps(c.id);
        withSteps.push({
          id: c.id,
          caseSlug: c.caseSlug,
          caseName: c.caseName,
          status: c.status,
          errorMessage: c.errorMessage,
          position: c.position,
          steps: steps.map((s) => ({
            id: s.id,
            position: s.position,
            stepType: s.stepType,
            status: s.status,
            errorMessage: s.errorMessage,
            durationMs: s.durationMs,
            stepPayloadJson: s.stepPayloadJson,
          })),
        });
      }
      return {
        id: run.id,
        jobId: run.jobId,
        status: run.status,
        targetType: run.targetType,
        targetId: run.targetId,
        onCaseFail: run.onCaseFail,
        summaryJson: run.summaryJson,
        artifactsPath: run.artifactsPath,
        reportSummaryPath: run.reportSummaryPath,
        sessionMetaJson: run.sessionMetaJson,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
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

      return {
        cdp_url: all.cdp_url ?? null,
        business_page,
        on_case_fail_default: all.on_case_fail_default ?? "continue",
        ui_driver_mode: all.ui_driver_mode ?? "stub",
        midscene_configured: all.midscene_configured === "true",
        jira_configured: all.jira_configured === "true",
        generator_configured: llm.configured,
        generator_model:
          all.generator_model || llm.model || null,
        generator_base_url:
          all.generator_base_url || llm.baseUrl || null,
        generator_api_key_set: Boolean(storedKey) || llm.configured,
        generator_api_key_hint: keyHint,
        generator_source: llm.source ?? null,
      };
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

    async updateSettings(input) {
      if (
        input.cdp_url === undefined &&
        input.business_page === undefined &&
        input.on_case_fail_default === undefined &&
        input.ui_driver_mode === undefined &&
        input.generator_base_url === undefined &&
        input.generator_api_key === undefined &&
        input.generator_model === undefined &&
        input.clear_generator_api_key === undefined
      ) {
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
      return this.getSettingsPublic();
    },
  };
}
