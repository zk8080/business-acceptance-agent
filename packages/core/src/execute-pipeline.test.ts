import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CaseRecord,
  JobRecord,
  RunCaseRecord,
  RunRecord,
  RunRepo,
  RunStepRecord,
  SettingsRepo,
} from "@baa/ports";
import type { UiStepExecMeta } from "@baa/ports";
import type { BrowserTools, UiTools } from "@baa/tools";
import { runExecuteJob, type ExecutePipelineDeps } from "./execute-pipeline.js";

vi.mock("@baa/skills", async (importOriginal) => {
  const real = await importOriginal<typeof import("@baa/skills")>();
  return {
    ...real,
    sessionReady: vi.fn(async () => ({
      ok: true,
      status: {
        ready: true,
        connected: true,
        cdpUrl: "http://127.0.0.1:9222",
        url: "http://example.com/app",
        title: "app",
      },
    })),
  };
});

const CASE_YAML = `
id: demo-case
name: demo
steps:
  - act: "点击入口"
  - scroll:
      target: "弹窗表单"
      direction: down
`;

function now() {
  return new Date().toISOString();
}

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

function recordingRunRepo(): RunRepo & {
  steps: RunStepRecord[];
} {
  const runs = new Map<string, RunRecord>();
  const cases = new Map<string, RunCaseRecord>();
  const steps = new Map<string, RunStepRecord>();
  return {
    steps: [] as RunStepRecord[],
    async create(input) {
      const rec: RunRecord = {
        id: input.id,
        jobId: input.jobId,
        trigger: input.trigger,
        targetType: input.targetType,
        targetId: input.targetId,
        targetSnapshotJson: input.targetSnapshotJson,
        status: "running",
        onCaseFail: input.onCaseFail,
        sessionMetaJson: input.sessionMetaJson ?? null,
        summaryJson: null,
        artifactsPath: input.artifactsPath ?? null,
        reportSummaryPath: null,
        reportMidscenePath: null,
        startedAt: now(),
        finishedAt: null,
        createdAt: now(),
      };
      runs.set(rec.id, rec);
      return rec;
    },
    async get(id) {
      return runs.get(id) ?? null;
    },
    async list() {
      return [...runs.values()];
    },
    async update(id, fields) {
      const current = runs.get(id);
      if (!current) throw new Error(`missing run ${id}`);
      const next = { ...current, ...fields };
      runs.set(id, next);
      return next;
    },
    async createRunCase(input) {
      const rec: RunCaseRecord = {
        errorMessage: input.errorMessage ?? null,
        startedAt: input.startedAt ?? null,
        finishedAt: input.finishedAt ?? null,
        ...input,
      };
      cases.set(rec.id, rec);
      return rec;
    },
    async updateRunCase(id, fields) {
      const current = cases.get(id);
      if (!current) throw new Error(`missing run case ${id}`);
      const next = { ...current, ...fields };
      cases.set(id, next);
      return next;
    },
    async listRunCases(runId) {
      return [...cases.values()]
        .filter((c) => c.runId === runId)
        .sort((a, b) => a.position - b.position);
    },
    async createRunStep(input) {
      const rec: RunStepRecord = {
        errorMessage: input.errorMessage ?? null,
        evidencePath: input.evidencePath ?? null,
        durationMs: input.durationMs ?? null,
        startedAt: input.startedAt ?? null,
        finishedAt: input.finishedAt ?? null,
        ...input,
      };
      steps.set(rec.id, rec);
      this.steps = [...steps.values()];
      return rec;
    },
    async updateRunStep(id, fields) {
      const current = steps.get(id);
      if (!current) throw new Error(`missing step ${id}`);
      const next = { ...current, ...fields };
      steps.set(id, next);
      this.steps = [...steps.values()];
      return next;
    },
    async listRunSteps(runCaseId) {
      return [...steps.values()]
        .filter((s) => s.runCaseId === runCaseId)
        .sort((a, b) => a.position - b.position);
    },
    async listCaseHistory() {
      return [];
    },
    async abortRunning() {
      return 0;
    },
    async abortRun() {},
  };
}

describe("runExecuteJob _exec persistence", () => {
  beforeEach(() => {
    delete process.env.BAA_UI_EXEC_POLICY;
  });

  it("persists failed scroll _exec from event.exec after screenshot", async () => {
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), "baa-exec-"));
    let lastExec: UiStepExecMeta | null = null;
    const ui: UiTools = {
      driverMode: "mock",
      async act() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiAct" };
      },
      async input() {},
      async assert() {},
      async assertDom() {},
      async query() {
        return null;
      },
      async wait() {},
      async scroll() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiScroll" };
        throw new Error("aiScroll failed");
      },
      async screenshot() {
        lastExec = {
          backend: "playwright",
          modelCalls: 0,
          strategy: "screenshot",
        };
        return path.join(artifactsDir, "shot.png");
      },
      async finalize() {
        return null;
      },
      getReportPath() {
        return null;
      },
      getLastExec() {
        return lastExec;
      },
    };

    const job: JobRecord = {
      id: "job-1",
      type: "execute",
      status: "queued",
      payloadJson: JSON.stringify({
        targetType: "case",
        targetId: "case-1",
        trigger: "api",
      }),
      resultJson: null,
      errorCode: null,
      errorMessage: null,
      runId: null,
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
    };

    const caseRow: CaseRecord = {
      id: "case-1",
      slug: "demo-case",
      name: "demo",
      yamlBody: CASE_YAML,
      status: "active",
      sourceType: "manual",
      sourceRef: null,
      sourceUrl: null,
      schemaVersion: 1,
      checksum: null,
      priority: "p1",
      summary: null,
      groupKey: null,
      sourceYamlBody: null,
      sourcePlainText: null,
      sourceFingerprint: null,
      compiledFromFingerprint: null,
      createdAt: now(),
      updatedAt: now(),
      deletedAt: null,
    };

    const runs = recordingRunRepo();
    const jobs = {
      async get(id: string) {
        return id === job.id ? job : null;
      },
      async transition(
        id: string,
        _from: unknown,
        to: JobRecord["status"],
        fields?: Partial<JobRecord>,
      ) {
        if (id !== job.id) return null;
        job.status = to;
        Object.assign(job, fields ?? {});
        return job;
      },
      async create() {
        throw new Error("unused");
      },
      async list() {
        return [job];
      },
      async findActiveExecute() {
        return job;
      },
    };

    const browser = {
      attach: async () => {},
      listPages: async () => [],
      selectPage: async () => ({ index: 0, url: "", title: "" }),
      status: async () => ({ ready: true }),
      detach: async () => {},
    } satisfies BrowserTools;

    const deps: ExecutePipelineDeps = {
      settings: memorySettings({
        cdp_url: "http://127.0.0.1:9222",
        on_case_fail_default: "continue",
      }),
      cases: {
        async get(id) {
          return id === caseRow.id ? caseRow : null;
        },
        async getBySlug() {
          return null;
        },
        async getBySourceRef() {
          return null;
        },
        async list() {
          return [caseRow];
        },
        async create() {
          throw new Error("unused");
        },
        async update() {
          throw new Error("unused");
        },
        async softDelete() {},
        async restore() {
          return caseRow;
        },
      },
      suites: {
        async get() {
          return null;
        },
        async getBySlug() {
          return null;
        },
        async list() {
          return [];
        },
        async create() {
          throw new Error("unused");
        },
        async update() {
          throw new Error("unused");
        },
        async setCases() {
          throw new Error("unused");
        },
        async softDelete() {},
      },
      jobs,
      runs,
      browser,
      resolveUi: async () => ui,
      artifactsDir,
    };

    await runExecuteJob(deps, job.id);

    const scroll = runs.steps.find((s) => s.stepType === "scroll");
    expect(scroll).toBeDefined();
    expect(scroll!.status).toBe("failed");
    const payload = JSON.parse(scroll!.stepPayloadJson) as {
      _exec?: UiStepExecMeta;
      act?: unknown;
    };
    const exec = payload._exec;
    expect(exec).toBeTruthy();
    expect(exec?.backend).toBe("midscene");
    expect(String(exec?.strategy ?? "")).toContain("aiScroll");
    expect(String(exec?.strategy ?? "")).not.toContain("aiAct");
    expect(String(exec?.strategy ?? "")).not.toContain("screenshot");
    expect(payload.act).toBeUndefined();
    expect(lastExec).toEqual({
      backend: "playwright",
      modelCalls: 0,
      strategy: "screenshot",
    });
  });
});
