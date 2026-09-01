import { describe, expect, it } from "vitest";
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
import { buildWorkbench, reasonV1 } from "./workbench.js";

describe("reasonV1", () => {
  it("builds step-level reason", () => {
    const r = reasonV1("登录", "timeout", {
      position: 1,
      stepType: "assert",
      payload: { assert: "页面显示成功" },
    });
    expect(r).toContain("步骤 2");
    expect(r).toContain("assert");
    expect(r).toContain("页面显示成功");
  });

  it("falls back to case error", () => {
    const r = reasonV1("登录", "boom");
    expect(r).toContain("登录");
    expect(r).toContain("boom");
  });

  it("returns null when no error", () => {
    expect(reasonV1("x", null)).toBeNull();
  });

  it("uses screenshot-oriented wording when evidence exists", () => {
    const r = reasonV1(
      "登录",
      "not found",
      { position: 0, stepType: "act", payload: { act: "点登录" } },
      { hasEvidence: true },
    );
    expect(r).toContain("根据失败时截图");
    expect(r).toContain("点登录");
  });

  it("appends backend hint when failed step has _exec", () => {
    const r = reasonV1("登录", "timeout", {
      position: 0,
      stepType: "scroll",
      payload: {
        scroll: { until: "合同编号" },
        _exec: { backend: "playwright", modelCalls: 0 },
      },
    });
    expect(r).toContain("滚动直到「合同编号」");
    expect(r).toContain("（本步 Playwright）");
    expect(
      reasonV1("登录", "timeout", {
        position: 0,
        stepType: "act",
        payload: {
          act: "点击",
          _exec: { backend: "midscene", modelCalls: 1 },
        },
      }),
    ).toContain("（本步 Midscene）");
    expect(
      reasonV1("登录", "timeout", {
        position: 0,
        stepType: "act",
        payload: {
          act: "点击",
          _exec: { backend: "playwright_then_midscene", modelCalls: 1 },
        },
      }),
    ).toContain("（本步先 PW 后 VL）");
  });

  it("does not invent a backend hint for legacy payloads", () => {
    const r = reasonV1("登录", "timeout", {
      position: 0,
      stepType: "act",
      payload: { act: "点击保存" },
    });
    expect(r).not.toContain("本步");
  });
});

function emptyCases(): CaseRepo {
  return {
    get: async () => null,
    getBySlug: async () => null,
    getBySourceRef: async () => null,
    list: async () => [],
    create: async () => {
      throw new Error("unused");
    },
    update: async () => {
      throw new Error("unused");
    },
    softDelete: async () => {},
    restore: async () => {
      throw new Error("unused");
    },
  };
}

function emptySuites(): SuiteRepo {
  return {
    get: async () => null,
    getBySlug: async () => null,
    list: async () => [],
    create: async () => {
      throw new Error("unused");
    },
    update: async () => {
      throw new Error("unused");
    },
    setCases: async () => {
      throw new Error("unused");
    },
    softDelete: async () => {},
  };
}

function emptyJobs(): JobRepo {
  return {
    get: async () => null,
    create: async () => {
      throw new Error("unused");
    },
    list: async () => [],
    findActiveExecute: async () => null,
    transition: async () => null,
  };
}

function emptySettings(): SettingsRepo {
  return {
    get: async () => null,
    set: async () => {},
    getMany: async (keys) => Object.fromEntries(keys.map((k) => [k, null])),
    getAll: async () => ({}),
  };
}

describe("latestRun exec counts", () => {
  it("passes vlCalls and stepBackendCounts from summary_json", async () => {
    const run: RunRecord = {
      id: "run1",
      jobId: "job1",
      trigger: "web",
      targetType: "case",
      targetId: "c1",
      targetSnapshotJson: JSON.stringify({ name: "demo" }),
      status: "passed",
      onCaseFail: "continue",
      sessionMetaJson: null,
      summaryJson: JSON.stringify({
        driverMode: "midscene",
        vlCalls: 2,
        stepBackendCounts: {
          playwright: 8,
          midscene: 1,
          playwright_then_midscene: 1,
        },
        cases: [
          {
            caseId: "c1",
            caseSlug: "demo",
            caseName: "demo",
            status: "passed",
          },
        ],
      }),
      artifactsPath: null,
      reportSummaryPath: null,
      reportMidscenePath: null,
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:00:02.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const runCase: RunCaseRecord = {
      id: "rc1",
      runId: run.id,
      caseId: "c1",
      caseSlug: "demo",
      caseName: "demo",
      caseYamlSnapshot: "",
      position: 0,
      status: "passed",
      errorMessage: null,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
    };
    const runs: RunRepo = {
      create: async () => run,
      get: async () => run,
      list: async () => [run],
      update: async () => run,
      createRunCase: async () => runCase,
      updateRunCase: async () => runCase,
      listRunCases: async () => [runCase],
      createRunStep: async () => {
        throw new Error("unused");
      },
      updateRunStep: async () => {
        throw new Error("unused");
      },
      listRunSteps: async () => [] as RunStepRecord[],
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
      abortRun: async () => {},
    };

    const wb = await buildWorkbench({
      settings: emptySettings(),
      cases: emptyCases(),
      suites: emptySuites(),
      jobs: emptyJobs(),
      runs,
      getSessionStatus: async () => ({ ready: false, connected: false }),
    });

    expect(wb.latestRun?.vlCalls).toBe(2);
    expect(wb.latestRun?.stepBackendCounts).toEqual({
      playwright: 8,
      midscene: 1,
      playwright_then_midscene: 1,
    });
  });

  it("omits exec counts when summary_json is legacy", async () => {
    const run: RunRecord = {
      id: "run1",
      jobId: "job1",
      trigger: "web",
      targetType: "case",
      targetId: "c1",
      targetSnapshotJson: "{}",
      status: "passed",
      onCaseFail: "continue",
      sessionMetaJson: null,
      summaryJson: JSON.stringify({ driverMode: "midscene" }),
      artifactsPath: null,
      reportSummaryPath: null,
      reportMidscenePath: null,
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:00:02.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const runs: RunRepo = {
      create: async () => run,
      get: async () => run,
      list: async () => [run],
      update: async () => run,
      createRunCase: async () => {
        throw new Error("unused");
      },
      updateRunCase: async () => {
        throw new Error("unused");
      },
      listRunCases: async () => [],
      createRunStep: async () => {
        throw new Error("unused");
      },
      updateRunStep: async () => {
        throw new Error("unused");
      },
      listRunSteps: async () => [],
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
      abortRun: async () => {},
    };

    const wb = await buildWorkbench({
      settings: emptySettings(),
      cases: emptyCases(),
      suites: emptySuites(),
      jobs: emptyJobs(),
      runs,
      getSessionStatus: async () => ({ ready: false, connected: false }),
    });

    expect(wb.latestRun?.vlCalls).toBeUndefined();
    expect(wb.latestRun?.stepBackendCounts).toBeUndefined();
  });

  it("keeps summary.reason without listing steps", async () => {
    const storedReason = "步骤 1（scroll）失败：timeout。详见报告/截图";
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
      summaryJson: JSON.stringify({
        vlCalls: 0,
        cases: [
          {
            caseId: "c1",
            caseSlug: "demo",
            caseName: "demo",
            status: "failed",
            reason: storedReason,
          },
        ],
      }),
      artifactsPath: null,
      reportSummaryPath: null,
      reportMidscenePath: null,
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:00:02.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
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
      errorMessage: "timeout",
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
    };
    const runs: RunRepo = {
      create: async () => run,
      get: async () => run,
      list: async () => [run],
      update: async () => run,
      createRunCase: async () => runCase,
      updateRunCase: async () => runCase,
      listRunCases: async () => [runCase],
      createRunStep: async () => {
        throw new Error("unused");
      },
      updateRunStep: async () => {
        throw new Error("unused");
      },
      listRunSteps: async () => {
        throw new Error("should not list steps on summary path");
      },
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
      abortRun: async () => {},
    };

    const wb = await buildWorkbench({
      settings: emptySettings(),
      cases: emptyCases(),
      suites: emptySuites(),
      jobs: emptyJobs(),
      runs,
      getSessionStatus: async () => ({ ready: false, connected: false }),
    });

    expect(wb.latestRun?.cases[0]?.reason).toBe(storedReason);
    expect(wb.latestRun?.cases[0]?.reason ?? "").not.toContain("本步");
  });

  it("does not keep a case running after the run is aborted", async () => {
    const run: RunRecord = {
      id: "run1",
      jobId: "job1",
      trigger: "web",
      targetType: "case",
      targetId: "c1",
      targetSnapshotJson: "{}",
      status: "aborted",
      onCaseFail: "continue",
      sessionMetaJson: null,
      summaryJson: null,
      artifactsPath: null,
      reportSummaryPath: null,
      reportMidscenePath: null,
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:00:02.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const runCase: RunCaseRecord = {
      id: "rc1",
      runId: run.id,
      caseId: "c1",
      caseSlug: "demo",
      caseName: "demo",
      caseYamlSnapshot: "",
      position: 0,
      status: "running",
      errorMessage: null,
      startedAt: run.startedAt,
      finishedAt: null,
    };
    const runs: RunRepo = {
      create: async () => run,
      get: async () => run,
      list: async () => [run],
      update: async () => run,
      createRunCase: async () => runCase,
      updateRunCase: async () => runCase,
      listRunCases: async () => [runCase],
      createRunStep: async () => {
        throw new Error("unused");
      },
      updateRunStep: async () => {
        throw new Error("unused");
      },
      listRunSteps: async () => [],
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
      abortRun: async () => {},
    };

    const wb = await buildWorkbench({
      settings: emptySettings(),
      cases: emptyCases(),
      suites: emptySuites(),
      jobs: emptyJobs(),
      runs,
      getSessionStatus: async () => ({ ready: false, connected: false }),
    });

    expect(wb.latestRun?.status).toBe("aborted");
    expect(wb.runningCaseId).toBeNull();
    expect(wb.latestRun?.cases[0]?.status).toBe("aborted");
  });
});
