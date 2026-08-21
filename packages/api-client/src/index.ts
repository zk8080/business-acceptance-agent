import type {
  AcceptCompileRequest,
  CompileCaseResult,
  CreateRun,
  GenerateCaseRequest,
  HealthResponse,
  SessionStatus,
  TestGeneratorRequest,
  TestGeneratorResult,
  TestMidsceneRequest,
  TestMidsceneResult,
  UpdateSettings,
  UpsertCase,
} from "@baa/schema";
import { ErrorCode } from "@baa/schema";

export interface BaaClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export class BaaApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "BaaApiError";
    this.status = status;
    this.code = code;
  }
}

export type UiExecBackend =
  | "playwright"
  | "midscene"
  | "playwright_then_midscene";

export interface StepBackendCounts {
  playwright: number;
  midscene: number;
  playwright_then_midscene: number;
}

export function createClient(options: BaaClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          ...(init?.headers ?? {}),
        },
      });
    } catch (err) {
      throw new BaaApiError(
        0,
        err instanceof Error ? err.message : "Network error",
        ErrorCode.DAEMON_UNAVAILABLE,
      );
    }

    const text = await res.text();
    const body = text ? (JSON.parse(text) as unknown) : null;

    if (!res.ok) {
      const errBody = body as { error?: string; code?: string } | null;
      throw new BaaApiError(
        res.status,
        errBody?.error ?? res.statusText,
        errBody?.code,
      );
    }

    return body as T;
  }

  return {
    health(): Promise<HealthResponse> {
      return request("/api/health");
    },
    getSession(): Promise<SessionStatus> {
      return request("/api/session");
    },
    /**
     * Connect session. By default tries to launch Chrome with CDP if down.
     */
    connectSession(body?: {
      launchChrome?: boolean;
    }): Promise<{
      session: SessionStatus;
      launch?: {
        launched: boolean;
        reachable: boolean;
        message: string;
        command?: string;
        port?: number;
        cdpUrl?: string;
      } | null;
    }> {
      return request("/api/session/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? { launchChrome: true }),
      });
    },
    getWorkbench(): Promise<{
      appDisplayName: string;
      session: SessionStatus;
      driverMode: string;
      midsceneConfigured: boolean;
      actions: {
        smokeSuiteId: string | null;
        fullSuiteId: string | null;
        smokeSuiteName?: string | null;
        fullSuiteName?: string | null;
      };
      cases: {
        id: string;
        name: string;
        slug: string;
        summary?: string | null;
        priority?: string | null;
        groupKey?: string | null;
        lastStatus?: string | null;
        history?: string[];
        compileStatus?: "uncompiled" | "compiled" | "source_updated";
      }[];
      groups: {
        key: string;
        label: string;
        cases: {
          id: string;
          name: string;
          slug: string;
          summary?: string | null;
          priority?: string | null;
          groupKey?: string | null;
          lastStatus?: string | null;
          history?: string[];
          compileStatus?: "uncompiled" | "compiled" | "source_updated";
        }[];
      }[];
      latestRun: null | {
        id: string;
        status: string;
        startedAt: string;
        finishedAt: string | null;
        durationMs?: number | null;
        targetLabel?: string;
        targetType: string;
        targetId: string;
        driverMode?: string | null;
        vlCalls?: number;
        stepBackendCounts?: StepBackendCounts;
        stats: {
          total: number;
          passed: number;
          failed: number;
          skipped: number;
        };
        cases: {
          caseId: string | null;
          name: string;
          slug: string;
          status: string;
          durationMs?: number | null;
          error?: string | null;
          reason?: string | null;
          reportUrl?: string | null;
          evidenceUrl?: string | null;
        }[];
        reportMidscenePath?: string | null;
        reportUrl?: string | null;
      };
      busy: boolean;
      busyJobId: string | null;
      runningCaseId: string | null;
      paused: boolean;
      aborting: boolean;
    }> {
      return request("/api/workbench");
    },

    listCases(): Promise<{ items: unknown[] }> {
      return request("/api/cases");
    },
    getCase(id: string): Promise<Record<string, unknown>> {
      return request(`/api/cases/${encodeURIComponent(id)}`);
    },
    createCase(body: UpsertCase): Promise<Record<string, unknown>> {
      return request("/api/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    updateCase(id: string, body: UpsertCase): Promise<Record<string, unknown>> {
      return request(`/api/cases/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    deleteCase(id: string): Promise<{ ok: boolean }> {
      return request(`/api/cases/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
    async compileCase(id: string): Promise<CompileCaseResult> {
      const ac = AbortSignal.timeout(65_000);
      try {
        return await request(`/api/cases/${encodeURIComponent(id)}/compile`, {
          method: "POST",
          signal: ac,
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
      } catch (err) {
        if (err instanceof BaaApiError && err.code === ErrorCode.COMPILE_TIMEOUT) {
          throw err;
        }
        if (
          (typeof DOMException !== "undefined" && err instanceof DOMException) ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw new BaaApiError(
            504,
            "编译超时，请重试",
            ErrorCode.COMPILE_TIMEOUT,
          );
        }
        throw err;
      }
    },
    acceptCompile(
      id: string,
      body: AcceptCompileRequest,
    ): Promise<Record<string, unknown>> {
      return request(
        `/api/cases/${encodeURIComponent(id)}/compile/accept`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
    },
    resetCaseExecution(id: string): Promise<Record<string, unknown>> {
      return request(
        `/api/cases/${encodeURIComponent(id)}/reset-execution`,
        { method: "POST" },
      );
    },
    generateCase(body: GenerateCaseRequest): Promise<{
      form: {
        name: string;
        slug: string;
        preconditions: string[];
        steps: { key: string; action: string; expected: string }[];
      };
      yamlBody: string;
      warnings: string[];
      source: "llm" | "rules";
      model: string | null;
      case?: Record<string, unknown>;
    }> {
      return request("/api/cases/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    importJiraCases(body: {
      text?: string;
      keys?: string[];
      onExists?: "update" | "skip" | "fail";
      allowLlmFallback?: boolean;
    }): Promise<{
      summary: {
        total: number;
        created: number;
        updated: number;
        skipped: number;
        failed: number;
        cancelled?: number;
      };
      results: Array<{
        key: string;
        ok: boolean;
        action?: "created" | "updated" | "skipped";
        caseId?: string;
        slug?: string;
        name?: string;
        warnings?: string[];
        mappingSource?: string;
        error?: { code: string; message: string };
      }>;
    }> {
      return request("/api/cases/import/jira", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    listSuites(): Promise<{ items: unknown[] }> {
      return request("/api/suites");
    },
    listRuns(): Promise<{ items: unknown[] }> {
      return request("/api/runs");
    },
    getRun(id: string): Promise<
      Record<string, unknown> & {
        vlCalls?: number;
        stepBackendCounts?: StepBackendCounts;
        cases?: {
          steps?: {
            backend?: UiExecBackend;
            modelCalls?: number;
            strategy?: string;
          }[];
        }[];
      }
    > {
      return request(`/api/runs/${encodeURIComponent(id)}`);
    },
    createRun(
      body: CreateRun,
    ): Promise<{ jobId: string; runId: string | null }> {
      return request("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    pauseExecute(): Promise<{ jobId: string; paused: boolean }> {
      return request("/api/execute/pause", { method: "POST" });
    },
    resumeExecute(): Promise<{ jobId: string; paused: boolean }> {
      return request("/api/execute/resume", { method: "POST" });
    },
    abortExecute(): Promise<{ jobId: string; aborted: boolean }> {
      return request("/api/execute/abort", { method: "POST" });
    },
    getJob(id: string): Promise<Record<string, unknown>> {
      return request(`/api/jobs/${encodeURIComponent(id)}`);
    },
    getSettings(): Promise<Record<string, unknown>> {
      return request("/api/settings");
    },
    updateSettings(body: UpdateSettings): Promise<Record<string, unknown>> {
      return request("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    async testGenerator(
      body: TestGeneratorRequest = {},
    ): Promise<TestGeneratorResult> {
      const ac = AbortSignal.timeout(20_000);
      try {
        return await request("/api/settings/generator/test", {
          method: "POST",
          signal: ac,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (
          (typeof DOMException !== "undefined" && err instanceof DOMException) ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw new BaaApiError(
            504,
            "测试超时，请检查 Base URL / 网络后重试",
            ErrorCode.GENERATOR_FAILED,
          );
        }
        throw err;
      }
    },
    async testMidscene(
      body: TestMidsceneRequest = {},
    ): Promise<TestMidsceneResult> {
      const ac = AbortSignal.timeout(20_000);
      try {
        return await request("/api/settings/midscene/test", {
          method: "POST",
          signal: ac,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (
          (typeof DOMException !== "undefined" && err instanceof DOMException) ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw new BaaApiError(
            504,
            "测试超时，请检查 Base URL / 网络后重试",
            ErrorCode.MIDSCENE_FAILED,
          );
        }
        throw err;
      }
    },
  };
}

export type BaaClient = ReturnType<typeof createClient>;
