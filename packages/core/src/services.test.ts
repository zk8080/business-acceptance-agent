import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  CaseRecord,
  CaseRepo,
  CreateCaseInput,
  JobRepo,
  RunCaseRecord,
  RunRecord,
  RunRepo,
  RunStepRecord,
  SettingsRepo,
  SuiteRepo,
  UpdateCaseInput,
} from "@baa/ports";
import { resolveJiraConfig, type JiraIssue, type SynapseTestStep } from "@baa/sources";
import { STAGE_DEFAULT } from "@baa/ports";
import type { BrowserTools, UiTools } from "@baa/tools";
import { ErrorCode } from "@baa/schema";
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
      abortRun: async () => {},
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
    resolveMidscene: async () => ({
      configured: false,
      model: null,
      family: null,
      source: null,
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

describe("testGenerator", () => {
  it("fails when generator is not configured", async () => {
    const svc = makeServices(memorySettings());
    await expect(svc.testGenerator({})).rejects.toMatchObject({
      code: ErrorCode.GENERATOR_NOT_CONFIGURED,
      httpStatus: 400,
    });
  });

  it("returns reply preview and does not write settings", async () => {
    const settings = memorySettings();
    const svc = makeServices(settings, {
      resolveLlm: async (overlay) => ({
        configured: true,
        model: overlay?.model ?? "mock-model",
        source: "settings",
        complete: async () => "ok",
      }),
    });
    const result = await svc.testGenerator({
      model: "gpt-test",
      api_key: "sk-live-secret",
    });
    expect(result).toMatchObject({
      ok: true,
      model: "gpt-test",
      reply_preview: "ok",
    });
    expect(result.latency_ms).toBeGreaterThanOrEqual(0);
    expect(await settings.get("generator_api_key")).toBeNull();
    expect(await settings.get("generator_model")).toBeNull();
  });

  it("maps complete failure to GENERATOR_FAILED", async () => {
    const svc = makeServices(memorySettings(), {
      resolveLlm: async () => ({
        configured: true,
        model: "x",
        complete: async () => {
          throw new Error("HTTP 401");
        },
      }),
    });
    await expect(svc.testGenerator({})).rejects.toMatchObject({
      code: ErrorCode.GENERATOR_FAILED,
      httpStatus: 502,
    });
  });
});

describe("testMidscene", () => {
  it("fails when Midscene is not configured", async () => {
    const svc = makeServices(memorySettings());
    await expect(svc.testMidscene({})).rejects.toMatchObject({
      code: ErrorCode.MIDSCENE_NOT_CONFIGURED,
      httpStatus: 400,
    });
  });

  it("returns reply preview and does not write settings", async () => {
    const settings = memorySettings();
    const svc = makeServices(settings, {
      resolveMidscene: async (overlay) => ({
        configured: true,
        model: overlay?.model ?? "qwen-vl-max",
        family: overlay?.family ?? "qwen2.5-vl",
        source: "settings",
        complete: async () => "ok",
      }),
    });
    const result = await svc.testMidscene({
      model: "qwen-vl-max",
      family: "qwen2.5-vl",
      api_key: "sk-live-secret",
    });
    expect(result).toMatchObject({
      ok: true,
      model: "qwen-vl-max",
      family: "qwen2.5-vl",
      reply_preview: "ok",
    });
    expect(await settings.get("midscene_api_key")).toBeNull();
    expect(await settings.get("midscene_model")).toBeNull();
  });

  it("maps complete failure to MIDSCENE_FAILED", async () => {
    const svc = makeServices(memorySettings(), {
      resolveMidscene: async () => ({
        configured: true,
        model: "x",
        family: null,
        source: "settings",
        complete: async () => {
          throw new Error("HTTP 401");
        },
      }),
    });
    await expect(svc.testMidscene({})).rejects.toMatchObject({
      code: ErrorCode.MIDSCENE_FAILED,
      httpStatus: 502,
    });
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

  it("aborts the active job and refuses resume", async () => {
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
    runControl.pause("job-live");
    await expect(svc.abortExecute()).resolves.toEqual({
      jobId: "job-live",
      aborted: true,
    });
    expect(runControl.isAborted("job-live")).toBe(true);
    expect(runControl.isPaused("job-live")).toBe(false);
    await expect(svc.resumeExecute()).rejects.toMatchObject({
      message: "任务正在中止，不能继续",
    });
  });
});

function pick<T>(incoming: T | undefined, current: T): T {
  return incoming !== undefined ? incoming : current;
}

function memoryCases(): CaseRepo {
  const store = new Map<string, CaseRecord>();
  const now = () => new Date().toISOString();
  return {
    async list() {
      return [...store.values()].filter((c) => !c.deletedAt);
    },
    async get(id) {
      return store.get(id) ?? null;
    },
    async getBySlug(slug) {
      return (
        [...store.values()].find((c) => c.slug === slug && !c.deletedAt) ??
        null
      );
    },
    async getBySourceRef(sourceType, sourceRef, opts) {
      const rows = [...store.values()].filter(
        (c) => c.sourceType === sourceType && c.sourceRef === sourceRef,
      );
      const active = rows.find((c) => !c.deletedAt);
      if (active) return active;
      if (!opts?.includeDeleted) return null;
      return (
        rows
          .filter((c) => c.deletedAt)
          .sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""))[0] ??
        null
      );
    },
    async restore(id) {
      const current = store.get(id);
      if (!current) throw new Error(`Case not found: ${id}`);
      if (!current.deletedAt) return current;
      const next = { ...current, deletedAt: null, updatedAt: now() };
      store.set(id, next);
      return next;
    },
    async create(input: CreateCaseInput) {
      const ts = now();
      const rec: CaseRecord = {
        id: input.id,
        slug: input.slug,
        name: input.name,
        yamlBody: input.yamlBody,
        status: input.status ?? "active",
        sourceType: input.sourceType ?? "manual",
        sourceRef: input.sourceRef ?? null,
        sourceUrl: input.sourceUrl ?? null,
        schemaVersion: 1,
        checksum: null,
        priority: input.priority ?? "p1",
        summary: input.summary ?? null,
        groupKey: input.groupKey ?? null,
        sourceYamlBody: input.sourceYamlBody ?? null,
        sourcePlainText: input.sourcePlainText ?? null,
        sourceFingerprint: input.sourceFingerprint ?? null,
        compiledFromFingerprint: input.compiledFromFingerprint ?? null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      };
      store.set(rec.id, rec);
      return rec;
    },
    async update(id, input: UpdateCaseInput) {
      const current = store.get(id);
      if (!current || current.deletedAt) throw new Error(`Case not found: ${id}`);
      const next: CaseRecord = {
        ...current,
        name: input.name ?? current.name,
        yamlBody: pick(input.yamlBody, current.yamlBody),
        status: input.status ?? current.status,
        sourceType: input.sourceType ?? current.sourceType,
        sourceRef: pick(input.sourceRef, current.sourceRef),
        sourceUrl: pick(input.sourceUrl, current.sourceUrl),
        checksum: pick(input.checksum, current.checksum),
        priority: input.priority ?? current.priority,
        summary: pick(input.summary, current.summary),
        groupKey: pick(input.groupKey, current.groupKey),
        sourceYamlBody: pick(input.sourceYamlBody, current.sourceYamlBody),
        sourcePlainText: pick(input.sourcePlainText, current.sourcePlainText),
        sourceFingerprint: pick(
          input.sourceFingerprint,
          current.sourceFingerprint,
        ),
        compiledFromFingerprint: pick(
          input.compiledFromFingerprint,
          current.compiledFromFingerprint,
        ),
        updatedAt: now(),
      };
      store.set(id, next);
      return next;
    },
    async softDelete(id) {
      const current = store.get(id);
      if (!current) return;
      store.set(id, { ...current, deletedAt: now(), updatedAt: now() });
    },
  };
}

const YAML_CLICK_SAVE = `id: save-demo
name: demo
preconditions:
  - session.ready
steps:
  - act: 点击「保存」
`;

const YAML_CLICK_CANCEL = `id: save-demo
name: demo
preconditions:
  - session.ready
steps:
  - act: 点击「取消」
`;

describe("createCase / updateCase source sync", () => {
  it("fills source from execution on create (uncompiled)", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), { cases });
    const created = await svc.createCase({ yamlBody: YAML_CLICK_SAVE });
    const row = await cases.get(created.id);
    expect(row?.compiledFromFingerprint).toBeNull();
    expect(row?.sourceYamlBody).toBe(row?.yamlBody);
    expect(row?.sourceFingerprint).toEqual(expect.any(String));
    expect(row?.sourceFingerprint).toHaveLength(64);
  });

  it("stores original paste separately from source yaml", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), { cases });
    const created = await svc.createCase({
      yamlBody: YAML_CLICK_SAVE,
      sourceType: "paste",
      sourcePlainText: "步骤1: 点击保存，期望结果：成功",
    });
    const row = await cases.get(created.id);
    expect(row?.sourcePlainText).toBe("步骤1: 点击保存，期望结果：成功");
    expect(row?.sourceYamlBody).toBe(row?.yamlBody);
    expect(row?.sourceYamlBody).not.toContain("步骤1:");
    expect(created.sourcePlainText).toBe("步骤1: 点击保存，期望结果：成功");
  });

  it("uncompiled update overwrites source; compiled update does not", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), { cases });
    const created = await svc.createCase({ yamlBody: YAML_CLICK_SAVE });
    await svc.updateCase(created.id, { yamlBody: YAML_CLICK_CANCEL });
    const uncompiled = await cases.get(created.id);
    expect(uncompiled?.yamlBody).toContain("取消");
    expect(uncompiled?.sourceYamlBody).toBe(uncompiled?.yamlBody);

    await cases.update(created.id, {
      compiledFromFingerprint: uncompiled!.sourceFingerprint,
    });
    const execBefore = (await cases.get(created.id))!.yamlBody;
    const sourceBefore = (await cases.get(created.id))!.sourceYamlBody;
    const fpBefore = (await cases.get(created.id))!.compiledFromFingerprint;
    await svc.updateCase(created.id, { yamlBody: YAML_CLICK_SAVE });
    const compiled = await cases.get(created.id);
    expect(compiled?.yamlBody).toContain("保存");
    expect(compiled?.sourceYamlBody).toBe(sourceBefore);
    expect(compiled?.compiledFromFingerprint).toBe(fpBefore);
    expect(compiled?.yamlBody).not.toBe(execBefore);
  });
});

describe("importJiraCases compiled skip-execution", () => {
  const cfg = resolveJiraConfig({
    baseUrl: "https://jira.example",
    username: "u",
    apiToken: "t",
  })!;

  function jiraIssue(summary: string): JiraIssue {
    return {
      key: "EIMAGE-1",
      id: "10001",
      fields: {
        summary,
        issuetype: { name: "测试用例" },
        customfield_12851: "P1",
        customfield_12746: "g1",
      },
    } as unknown as JiraIssue;
  }

  function jiraSteps(step: string): SynapseTestStep[] {
    return [
      {
        ID: 1,
        tcId: 1,
        step,
        expectedResult: "",
        sequenceNumber: 1,
      },
    ];
  }

  function jiraCtx(cases: CaseRepo, step: string, summary = "用例一") {
    return {
      cases,
      resolveJira: async () => ({
        getMyself: async () => ({ name: "u" }),
        getIssue: async () => jiraIssue(summary),
        getTestCaseSteps: async () => jiraSteps(step),
      }),
      resolveJiraConfig: async () => cfg,
    };
  }

  it("create fills source; uncompiled re-import overwrites execution", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), jiraCtx(cases, "点击保存"));
    const first = await svc.importJiraCases({ text: "EIMAGE-1" });
    expect(first.results[0]?.ok).toBe(true);
    const id = first.results[0]!.caseId!;
    const created = await cases.get(id);
    expect(created?.compiledFromFingerprint).toBeNull();
    expect(created?.sourceYamlBody).toBe(created?.yamlBody);
    expect(created?.yamlBody).toContain("点击「保存」");

    const svc2 = makeServices(
      memorySettings(),
      jiraCtx(cases, "点击取消", "用例一改"),
    );
    const second = await svc2.importJiraCases({ text: "EIMAGE-1" });
    expect(second.results[0]?.ok).toBe(true);
    const updated = await cases.get(id);
    expect(updated?.yamlBody).toContain("取消");
    expect(updated?.sourceYamlBody).toBe(updated?.yamlBody);
    expect(updated?.compiledFromFingerprint).toBeNull();
  });

  it("compiled re-import updates source only and concatenates the PRD warning", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), jiraCtx(cases, "点击保存"));
    const first = await svc.importJiraCases({ text: "EIMAGE-1" });
    const id = first.results[0]!.caseId!;
    const created = await cases.get(id);
    const execYaml = created!.yamlBody;
    const checksum = created!.checksum;
    await cases.update(id, {
      compiledFromFingerprint: created!.sourceFingerprint,
    });

    const svc2 = makeServices(
      memorySettings(),
      jiraCtx(cases, "点击取消", "用例一改"),
    );
    const second = await svc2.importJiraCases({ text: "EIMAGE-1" });
    expect(second.results[0]?.ok).toBe(true);
    expect(second.results[0]?.warnings).toContain(
      "已更新来源，执行正文未改（来源已更新）",
    );
    const row = await cases.get(id);
    expect(row?.yamlBody).toBe(execYaml);
    expect(row?.checksum).toBe(checksum);
    expect(row?.compiledFromFingerprint).toBe(created!.sourceFingerprint);
    expect(row?.sourceYamlBody).toContain("取消");
    expect(row?.sourceFingerprint).not.toBe(created!.sourceFingerprint);
    expect(row?.name).toBe("用例一改");
  });

  it("onExists skip leaves the row unchanged", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), jiraCtx(cases, "点击保存"));
    const first = await svc.importJiraCases({ text: "EIMAGE-1" });
    const id = first.results[0]!.caseId!;
    const before = await cases.get(id);
    const svc2 = makeServices(
      memorySettings(),
      jiraCtx(cases, "点击取消", "用例一改"),
    );
    const skipped = await svc2.importJiraCases({
      text: "EIMAGE-1",
      onExists: "skip",
    });
    expect(skipped.results[0]?.action).toBe("skipped");
    const after = await cases.get(id);
    expect(after?.yamlBody).toBe(before?.yamlBody);
    expect(after?.name).toBe(before?.name);
  });

  it("restore of a compiled row only updates source", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), jiraCtx(cases, "点击保存"));
    const first = await svc.importJiraCases({ text: "EIMAGE-1" });
    const id = first.results[0]!.caseId!;
    const created = await cases.get(id);
    await cases.update(id, {
      compiledFromFingerprint: created!.sourceFingerprint,
    });
    const execYaml = (await cases.get(id))!.yamlBody;
    await cases.softDelete(id);

    const svc2 = makeServices(
      memorySettings(),
      jiraCtx(cases, "点击取消", "复活改名"),
    );
    const restored = await svc2.importJiraCases({ text: "EIMAGE-1" });
    expect(restored.results[0]?.ok).toBe(true);
    const row = await cases.get(id);
    expect(row?.deletedAt).toBeNull();
    expect(row?.yamlBody).toBe(execYaml);
    expect(row?.sourceYamlBody).toContain("取消");
    expect(row?.compiledFromFingerprint).toBe(created!.sourceFingerprint);
    expect(row?.name).toBe("复活改名");
  });
});

const YAML_ORAL = `id: compile-oral
name: oral
preconditions:
  - session.ready
steps:
  - act: 选择中心编号271183
`;

const YAML_DROPDOWN = `id: compile-dd
name: dd
preconditions:
  - session.ready
steps:
  - act: 将「化合物」选择为「A1」
`;

describe("compileCase / accept / reset", () => {
  it("oral dropdown without LLM stays grey (rules no longer guess) and accept still writes fingerprint", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), { cases });
    const created = await svc.createCase({ yamlBody: YAML_ORAL });
    const compiled = await svc.compileCase(created.id);
    expect(compiled.generatorConfigured).toBe(false);
    const hit = compiled.candidateSteps.find((s) =>
      (s.action ?? "").includes("271183"),
    );
    expect(hit?.action).toBe("选择中心编号271183");
    expect(hit?.canonical).toBe(false);
    expect(hit?.reason).toBe("未配置生成模型");

    const accepted = await svc.acceptCompile(created.id, {
      steps: compiled.candidateSteps,
    });
    expect(accepted.compileStatus).toBe("compiled");
    const row = await cases.get(created.id);
    expect(row?.compiledFromFingerprint).toBe(row?.sourceFingerprint);
    expect(row?.yamlBody).toContain("271183");
  });

  it("reset clears compiledFromFingerprint", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), { cases });
    const created = await svc.createCase({ yamlBody: YAML_ORAL });
    const compiled = await svc.compileCase(created.id);
    await svc.acceptCompile(created.id, { steps: compiled.candidateSteps });
    const reset = await svc.resetCaseExecution(created.id);
    expect(reset.compileStatus).toBe("uncompiled");
    const row = await cases.get(created.id);
    expect(row?.compiledFromFingerprint).toBeNull();
  });

  it("list previewCounts are zero PW under midscene_only", async () => {
    const cases = memoryCases();
    const svc = makeServices(
      memorySettings({ ui_exec_policy: "midscene_only" }),
      { cases },
    );
    await svc.createCase({ yamlBody: YAML_DROPDOWN });
    const items = await svc.listCases();
    expect(items[0]?.previewCounts.playwright).toBe(0);
    expect(items[0]?.previewCounts.midscene).toBeGreaterThan(0);
  });

  it("LLM failure still returns 200 candidates with llm_failed", async () => {
    const cases = memoryCases();
    const svc = makeServices(memorySettings(), {
      cases,
      resolveLlm: async () => ({
        configured: true,
        model: "x",
        complete: async () => {
          throw new Error("upstream 502");
        },
      }),
    });
    const created = await svc.createCase({
      yamlBody: `id: try-llm
name: t
preconditions:
  - session.ready
steps:
  - act: 把项目改成 219606
`,
    });
    const compiled = await svc.compileCase(created.id);
    expect(compiled.candidateSteps[0]?.canonical).toBe(false);
    expect(compiled.candidateSteps[0]?.reason).toBe(
      "生成模型失败或超时，保持原文",
    );
    const row = await cases.get(created.id);
    expect(row?.compiledFromFingerprint).toBeNull();
  });
});

