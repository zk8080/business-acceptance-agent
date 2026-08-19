import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  CaseRepo,
  JobRepo,
  RunCaseRecord,
  RunRecord,
  RunRepo,
  RunStepRecord,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import { STAGE_DEFAULT } from "@baa/ports";
import type { BrowserTools, UiTools } from "@baa/tools";
import { DomainError } from "./errors.js";
import {
  createAppServices,
  stepSummaryText,
  type AppContext,
} from "./services.js";

function memorySettings(init: Record<string, string> = {}): SettingsRepo {
  const map = new Map(Object.entries(init));
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async getMany(keys) {
      return Object.fromEntries(keys.map((k) => [k, map.get(k) ?? null]));
    },
    async getAll() {
      return Object.fromEntries(map);
    },
  };
}

function unusedRepos(): {
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
} {
  const boom = async () => {
    throw new Error("unused");
  };
  return {
    cases: {
      get: async () => null,
      getBySlug: async () => null,
      getBySourceRef: async () => null,
      list: async () => [],
      create: boom as CaseRepo["create"],
      update: boom as CaseRepo["update"],
      softDelete: async () => {},
      restore: boom as CaseRepo["restore"],
    },
    suites: {
      get: async () => null,
      getBySlug: async () => null,
      list: async () => [],
      create: boom as SuiteRepo["create"],
      update: boom as SuiteRepo["update"],
      setCases: boom as SuiteRepo["setCases"],
      softDelete: async () => {},
    },
    jobs: {
      get: async () => null,
      create: boom as JobRepo["create"],
      list: async () => [],
      findActiveExecute: async () => null,
      transition: async () => null,
    },
    runs: {
      create: boom as RunRepo["create"],
      get: async () => null,
      list: async () => [],
      update: boom as RunRepo["update"],
      createRunCase: boom as RunRepo["createRunCase"],
      updateRunCase: boom as RunRepo["updateRunCase"],
      listRunCases: async () => [],
      createRunStep: boom as RunRepo["createRunStep"],
      updateRunStep: boom as RunRepo["updateRunStep"],
      listRunSteps: async () => [],
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
    },
  };
}

function makeServices(settings: SettingsRepo, overrides?: Partial<AppContext>) {
  const browser = {
    attach: async () => {},
    listPages: async () => [],
    selectPage: async () => ({ index: 0, url: "", title: "" }),
    status: async () => ({ ready: false }),
    detach: async () => {},
  } satisfies BrowserTools;
  const ui = {
    driverMode: "mock",
    act: async () => {},
    input: async () => {},
    assert: async () => {},
    assertDom: async () => {},
    query: async () => null,
    wait: async () => {},
    scroll: async () => {},
    screenshot: async () => null,
    finalize: async () => null,
    getReportPath: () => null,
  } satisfies UiTools;
  const ctx: AppContext = {
    settings,
    ...unusedRepos(),
    browser,
    ui,
    artifactsDir: "/tmp",
    worker: { kick() {}, start() {}, stop() {} },
    resolveLlm: async () => ({
      configured: false,
      model: null,
      complete: async () => "",
    }),
    ...overrides,
  };
  return createAppServices(ctx);
}

function memoryRuns(opts: {
  run?: Partial<RunRecord>;
  runCase?: Partial<RunCaseRecord>;
  steps: Array<Partial<RunStepRecord> & { id: string; stepPayloadJson: string }>;
}): RunRepo {
  const run: RunRecord = {
    id: "run1",
    jobId: "job1",
    trigger: "web",
    targetType: "case",
    targetId: "c1",
    targetSnapshotJson: JSON.stringify({ name: "demo" }),
    status: "failed",
    onCaseFail: "continue",
    sessionMetaJson: null,
    summaryJson: null,
    artifactsPath: null,
    reportSummaryPath: null,
    reportMidscenePath: null,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:00:01.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...opts.run,
  };
  const runCase: RunCaseRecord = {
    id: "rc1",
    runId: run.id,
    caseId: "c1",
    caseSlug: "demo",
    caseName: "demo",
    caseYamlSnapshot: "",
    position: 0,
    status: "failed",
    errorMessage: "boom",
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    ...opts.runCase,
  };
  const steps: RunStepRecord[] = opts.steps.map((s, i) => ({
    runCaseId: runCase.id,
    position: i,
    stepType: "scroll",
    status: "failed",
    errorMessage: "boom",
    evidencePath: null,
    durationMs: 10,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    ...s,
  }));
  const unused = unusedRepos().runs;
  return {
    ...unused,
    async get(id) {
      return id === run.id ? run : null;
    },
    async list() {
      return [run];
    },
    async listRunCases(runId) {
      return runId === run.id ? [runCase] : [];
    },
    async listRunSteps(runCaseId) {
      return runCaseId === runCase.id ? steps : [];
    },
    async listCaseHistory() {
      return [];
    },
  };
}

describe("ui_exec_policy settings", () => {
  const prev = process.env.BAA_UI_EXEC_POLICY;

  beforeEach(() => {
    delete process.env.BAA_UI_EXEC_POLICY;
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.BAA_UI_EXEC_POLICY;
    else process.env.BAA_UI_EXEC_POLICY = prev;
  });

  it("GET with no key is unset follow-default", async () => {
    const svc = makeServices(memorySettings());
    const pub = await svc.getSettingsPublic();
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy_stored).toBe("");
    expect(pub.ui_exec_policy).toBe(STAGE_DEFAULT);
  });

  it("PUT playwright_first stores and reports the explicit policy", async () => {
    const svc = makeServices(memorySettings());
    const pub = await svc.updateSettings({ ui_exec_policy: "playwright_first" });
    expect(pub.ui_exec_policy_set).toBe(true);
    expect(pub.ui_exec_policy_stored).toBe("playwright_first");
    expect(pub.ui_exec_policy).toBe("playwright_first");
  });

  it("PUT empty string unsets and follows STAGE_DEFAULT", async () => {
    const settings = memorySettings({ ui_exec_policy: "playwright_first" });
    const svc = makeServices(settings);
    const pub = await svc.updateSettings({ ui_exec_policy: "" });
    expect(await settings.get("ui_exec_policy")).toBe("");
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy_stored).toBe("");
    expect(pub.ui_exec_policy).toBe(STAGE_DEFAULT);
  });

  it("PUT clear_ui_exec_policy unsets a stored policy", async () => {
    const settings = memorySettings({ ui_exec_policy: "playwright_first" });
    const svc = makeServices(settings);
    const pub = await svc.updateSettings({ clear_ui_exec_policy: true });
    expect(await settings.get("ui_exec_policy")).toBe("");
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy).toBe(STAGE_DEFAULT);
  });

  it("hasAny is true when only ui_exec_policy or only clear is sent", async () => {
    const svc = makeServices(memorySettings());
    await expect(
      svc.updateSettings({ ui_exec_policy: "midscene_only" }),
    ).resolves.toMatchObject({ ui_exec_policy_stored: "midscene_only" });
    await expect(
      svc.updateSettings({ clear_ui_exec_policy: true }),
    ).resolves.toMatchObject({ ui_exec_policy_set: false });
    await expect(svc.updateSettings({})).rejects.toBeInstanceOf(DomainError);
  });
});

describe("stepSummaryText", () => {
  it("expands nested scroll.until", () => {
    expect(
      stepSummaryText("scroll", {
        scroll: { target: "弹窗表单区域", until: "合同编号" },
      }),
    ).toBe("滚动直到「合同编号」");
  });

  it("falls back to 滚动 when until is missing", () => {
    expect(
      stepSummaryText("scroll", { scroll: { target: "弹窗表单区域" } }),
    ).toBe("滚动");
  });
});

describe("getRun exec projection", () => {
  it("omits backend fields when payload has no _exec", async () => {
    const svc = makeServices(memorySettings(), {
      runs: memoryRuns({
        steps: [
          {
            id: "st1",
            stepType: "scroll",
            stepPayloadJson: JSON.stringify({
              scroll: { target: "弹窗", until: "合同编号" },
            }),
          },
        ],
      }),
    });
    const detail = await svc.getRun("run1");
    const step = detail.cases[0]!.steps[0]!;
    expect(step.summary).toBe("滚动直到「合同编号」");
    expect(step.backend).toBeUndefined();
    expect(step.modelCalls).toBeUndefined();
    expect(step.strategy).toBeUndefined();
    expect(detail.vlCalls).toBeUndefined();
    expect(detail.stepBackendCounts).toBeUndefined();
    expect(detail.cases[0]!.reason ?? "").not.toContain("本步");
  });

  it("leaves reason without 本步 when payload has no _exec", async () => {
    const svc = makeServices(memorySettings(), {
      runs: memoryRuns({
        run: {
          summaryJson: JSON.stringify({
            cases: [
              {
                caseId: "c1",
                caseSlug: "demo",
                caseName: "demo",
                status: "failed",
                reason: "步骤 1（滚动）失败：boom",
              },
            ],
          }),
        },
        steps: [
          {
            id: "st1",
            stepType: "scroll",
            stepPayloadJson: JSON.stringify({
              scroll: { until: "合同编号" },
            }),
          },
        ],
      }),
    });
    const detail = await svc.getRun("run1");
    expect(detail.cases[0]!.reason).toBe("步骤 1（滚动）失败：boom");
    expect(detail.cases[0]!.reason ?? "").not.toContain("本步");
  });

  it("appends reason suffix from _exec even when summary.reason lacks it", async () => {
    const svc = makeServices(memorySettings(), {
      runs: memoryRuns({
        run: {
          summaryJson: JSON.stringify({
            cases: [
              {
                caseId: "c1",
                caseSlug: "demo",
                caseName: "demo",
                status: "failed",
                reason: "步骤 1（滚动）失败：boom",
              },
            ],
          }),
        },
        steps: [
          {
            id: "st1",
            stepType: "scroll",
            stepPayloadJson: JSON.stringify({
              scroll: { until: "合同编号" },
              _exec: {
                backend: "playwright",
                modelCalls: 0,
                strategy: "already-visible",
              },
            }),
          },
        ],
      }),
    });
    const detail = await svc.getRun("run1");
    expect(detail.cases[0]!.reason).toContain("步骤 1（滚动）失败：boom");
    expect(detail.cases[0]!.reason).toContain("（本步 Playwright）");
  });

  it("projects _exec onto the step and does not invent midscene", async () => {
    const svc = makeServices(memorySettings(), {
      runs: memoryRuns({
        run: {
          summaryJson: JSON.stringify({
            vlCalls: 0,
            stepBackendCounts: {
              playwright: 1,
              midscene: 0,
              playwright_then_midscene: 0,
            },
          }),
        },
        steps: [
          {
            id: "st1",
            stepType: "scroll",
            status: "passed",
            errorMessage: null,
            stepPayloadJson: JSON.stringify({
              scroll: { until: "合同编号" },
              _exec: {
                backend: "playwright",
                modelCalls: 0,
                strategy: "already-visible",
              },
            }),
          },
        ],
      }),
    });
    const detail = await svc.getRun("run1");
    const step = detail.cases[0]!.steps[0]!;
    expect(step.backend).toBe("playwright");
    expect(step.modelCalls).toBe(0);
    expect(step.strategy).toBe("already-visible");
    expect(detail.vlCalls).toBe(0);
    expect(detail.stepBackendCounts).toEqual({
      playwright: 1,
      midscene: 0,
      playwright_then_midscene: 0,
    });
  });
});

describe("pause / resume execute", () => {
  it("rejects pause when nothing is running", async () => {
    const svc = makeServices(memorySettings());
    await expect(svc.pauseExecute()).rejects.toMatchObject({
      message: "当前没有正在执行的任务",
    });
  });

  it("pauses and resumes the active job", async () => {
    const { createRunControl } = await import("./run-control.js");
    const runControl = createRunControl();
    const jobs: JobRepo = {
      ...unusedRepos().jobs,
      findActiveExecute: async () =>
        ({
          id: "job-live",
          type: "execute",
          status: "running",
          payloadJson: "{}",
          resultJson: null,
          errorCode: null,
          errorMessage: null,
          runId: "run1",
          createdAt: "t",
          startedAt: "t",
          finishedAt: null,
        }),
    };
    const svc = makeServices(memorySettings(), { jobs, runControl });
    await expect(svc.pauseExecute()).resolves.toEqual({
      jobId: "job-live",
      paused: true,
    });
    expect(runControl.isPaused("job-live")).toBe(true);
    await expect(svc.resumeExecute()).resolves.toEqual({
      jobId: "job-live",
      paused: false,
    });
    expect(runControl.isPaused("job-live")).toBe(false);
  });
});
