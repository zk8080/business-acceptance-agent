import fs from "node:fs";
import path from "node:path";
import { ulid } from "ulid";
import {
  parseUiExecPolicy,
  type CaseRepo,
  type JobRepo,
  type RunRepo,
  type SettingsRepo,
  type SuiteRepo,
} from "@baa/ports";
import { parseCaseYaml } from "@baa/schema";
import { sessionReady, verifySuite } from "@baa/skills";
import type { BrowserTools, UiTools } from "@baa/tools";
import type { RunControl } from "./run-control.js";

export interface ResolveUiOptions {
  runId?: string;
}

export interface ExecutePipelineDeps {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
  browser: BrowserTools;
  /** Resolve UI tools per job (supports runtime ui_driver_mode). */
  resolveUi: (opts?: ResolveUiOptions) => Promise<UiTools>;
  artifactsDir: string;
  runControl?: RunControl;
}

export interface ExecuteJobPayload {
  targetType: "case" | "suite";
  targetId: string;
  trigger: "web" | "cli" | "api";
}

function nowIso(): string {
  return new Date().toISOString();
}

async function loadBusinessPage(settings: SettingsRepo): Promise<{
  urlIncludes?: string[];
  titleIncludes?: string[];
}> {
  const raw = await settings.get("business_page");
  if (!raw) return {};
  try {
    return JSON.parse(raw) as {
      urlIncludes?: string[];
      titleIncludes?: string[];
    };
  } catch {
    return {};
  }
}

async function resolveCases(
  deps: ExecutePipelineDeps,
  payload: ExecuteJobPayload,
): Promise<{
  onCaseFail: "continue" | "stop";
  cases: {
    id: string | null;
    slug: string;
    name: string;
    yamlBody: string;
  }[];
  targetSnapshot: Record<string, unknown>;
}> {
  if (payload.targetType === "case") {
    const c = await deps.cases.get(payload.targetId);
    if (!c || c.deletedAt) {
      throw new Error(`Case not found: ${payload.targetId}`);
    }
    const onFail =
      ((await deps.settings.get("on_case_fail_default")) as
        | "continue"
        | "stop"
        | null) ?? "continue";
    return {
      onCaseFail: onFail === "stop" ? "stop" : "continue",
      cases: [
        {
          id: c.id,
          slug: c.slug,
          name: c.name,
          yamlBody: c.yamlBody,
        },
      ],
      targetSnapshot: {
        type: "case",
        id: c.id,
        slug: c.slug,
        name: c.name,
      },
    };
  }

  const suite = await deps.suites.get(payload.targetId);
  if (!suite || suite.deletedAt) {
    throw new Error(`Suite not found: ${payload.targetId}`);
  }

  const cases = [];
  for (const caseId of suite.caseIds) {
    const c = await deps.cases.get(caseId);
    if (!c || c.deletedAt) {
      throw new Error(`Suite references missing case: ${caseId}`);
    }
    cases.push({
      id: c.id,
      slug: c.slug,
      name: c.name,
      yamlBody: c.yamlBody,
    });
  }

  return {
    onCaseFail: suite.onCaseFail,
    cases,
    targetSnapshot: {
      type: "suite",
      id: suite.id,
      slug: suite.slug,
      name: suite.name,
      caseIds: suite.caseIds,
      onCaseFail: suite.onCaseFail,
    },
  };
}

function writeRunJson(
  artifactsRoot: string,
  runId: string,
  data: unknown,
): { artifactsPath: string; reportSummaryPath: string } {
  const rel = path.join("runs", runId);
  const abs = path.join(artifactsRoot, rel);
  fs.mkdirSync(path.join(abs, "evidence"), { recursive: true });
  const reportSummaryPath = path.join(rel, "run.json");
  fs.writeFileSync(
    path.join(artifactsRoot, reportSummaryPath),
    JSON.stringify(data, null, 2),
    "utf8",
  );
  return { artifactsPath: rel, reportSummaryPath };
}

/**
 * Execute one job end-to-end: session gate → verify suite/case → persist run.
 */
export async function runExecuteJob(
  deps: ExecutePipelineDeps,
  jobId: string,
): Promise<void> {
  const job = await deps.jobs.get(jobId);
  if (!job) {
    throw new Error(`Job not found: ${jobId}`);
  }

  const started = await deps.jobs.transition(jobId, ["queued", "running"], "running", {
    startedAt: nowIso(),
  });
  if (!started) {
    return;
  }

  let payload: ExecuteJobPayload;
  try {
    payload = JSON.parse(job.payloadJson) as ExecuteJobPayload;
  } catch {
    await deps.jobs.transition(jobId, "running", "failed", {
      errorCode: "VALIDATION_FAILED",
      errorMessage: "Invalid job payload JSON",
      finishedAt: nowIso(),
    });
    return;
  }

  const cdpUrl =
    (await deps.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
  const business = await loadBusinessPage(deps.settings);

  // Focus once when a real run starts (not on workbench polling)
  const session = await sessionReady(deps.browser, {
    cdpUrl,
    urlIncludes: business.urlIncludes,
    titleIncludes: business.titleIncludes,
    bringToFront: true,
  });

  if (!session.ok) {
    await deps.jobs.transition(jobId, "running", "failed", {
      errorCode: "SESSION_NOT_READY",
      errorMessage: session.status.reason ?? "Session not ready",
      finishedAt: nowIso(),
    });
    return;
  }

  let resolved;
  try {
    resolved = await resolveCases(deps, payload);
  } catch (err) {
    await deps.jobs.transition(jobId, "running", "failed", {
      errorCode: "NOT_FOUND",
      errorMessage: err instanceof Error ? err.message : String(err),
      finishedAt: nowIso(),
    });
    return;
  }

  // Pre-validate YAML
  for (const c of resolved.cases) {
    const parsed = parseCaseYaml(c.yamlBody);
    if (!parsed.ok) {
      await deps.jobs.transition(jobId, "running", "failed", {
        errorCode: "VALIDATION_FAILED",
        errorMessage: `Case ${c.slug}: ${parsed.error}`,
        finishedAt: nowIso(),
      });
      return;
    }
  }

  const runId = ulid();
  const run = await deps.runs.create({
    id: runId,
    jobId,
    trigger: payload.trigger,
    targetType: payload.targetType,
    targetId: payload.targetId,
    targetSnapshotJson: JSON.stringify(resolved.targetSnapshot),
    onCaseFail: resolved.onCaseFail,
    sessionMetaJson: JSON.stringify({
      cdpUrl: session.status.cdpUrl,
      url: session.status.url,
      title: session.status.title,
    }),
    artifactsPath: path.join("runs", runId),
  });

  await deps.jobs.transition(jobId, "running", "running", {
    runId: run.id,
  });

  // Pre-create run_cases as pending
  const runCaseIds: string[] = [];
  for (let i = 0; i < resolved.cases.length; i++) {
    const c = resolved.cases[i]!;
    const rc = await deps.runs.createRunCase({
      id: ulid(),
      runId: run.id,
      caseId: c.id,
      caseSlug: c.slug,
      caseName: c.name,
      caseYamlSnapshot: c.yamlBody,
      position: i,
      status: "pending",
    });
    runCaseIds.push(rc.id);
  }

  // Track step row ids per caseIndex+position
  const stepRowIds = new Map<string, string>();

  let ui: UiTools;
  try {
    ui = await deps.resolveUi({ runId: run.id });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await deps.runs.update(run.id, {
      status: "failed",
      summaryJson: JSON.stringify({
        passed: false,
        error: errorMessage,
        driverError: true,
      }),
      finishedAt: nowIso(),
    });
    await deps.jobs.transition(jobId, "running", "failed", {
      errorCode: "UI_DRIVER_NOT_CONFIGURED",
      errorMessage,
      finishedAt: nowIso(),
    });
    return;
  }

  console.log(`[baa] execute run=${run.id} driver=${ui.driverMode}`);

  const execPolicy = parseUiExecPolicy(await deps.settings.get("ui_exec_policy"));
  const stepBackendCounts = {
    playwright: 0,
    midscene: 0,
    playwright_then_midscene: 0,
  };
  let vlCalls = 0;

  let suiteResult;
  try {
    suiteResult = await verifySuite({
      ui,
      cases: resolved.cases,
      onCaseFail: resolved.onCaseFail,
      beforeStep: () => deps.runControl?.waitIfPaused(jobId),
      onCase: async (event) => {
        const runCaseId = runCaseIds[event.caseIndex];
        if (!runCaseId) return;
        if (event.status === "running") {
          await deps.runs.updateRunCase(runCaseId, {
            status: "running",
            startedAt: nowIso(),
          });
        } else if (event.status === "passed") {
          await deps.runs.updateRunCase(runCaseId, {
            status: "passed",
            finishedAt: nowIso(),
          });
        } else if (event.status === "failed") {
          await deps.runs.updateRunCase(runCaseId, {
            status: "failed",
            errorMessage: event.errorMessage ?? null,
            finishedAt: nowIso(),
          });
        } else if (event.status === "skipped") {
          await deps.runs.updateRunCase(runCaseId, {
            status: "skipped",
            finishedAt: nowIso(),
          });
        } else if (event.status === "aborted") {
          await deps.runs.updateRunCase(runCaseId, {
            status: "aborted",
            errorMessage: event.errorMessage ?? "用户中止",
            finishedAt: nowIso(),
          });
        }
      },
      onStep: async (caseIndex, event) => {
        const runCaseId = runCaseIds[caseIndex];
        if (!runCaseId) return;
        const key = `${caseIndex}:${event.position}`;

        if (event.status === "running") {
          const step = await deps.runs.createRunStep({
            id: ulid(),
            runCaseId,
            position: event.position,
            stepType: event.stepType,
            stepPayloadJson: JSON.stringify(event.payload),
            status: "running",
            startedAt: nowIso(),
          });
          stepRowIds.set(key, step.id);
          return;
        }

        const stepId = stepRowIds.get(key);
        if (!stepId) return;

        let evidencePath: string | null = null;
        if (event.status === "failed") {
          try {
            const shot = await ui.screenshot(
              `case${caseIndex}-step${event.position}-fail`,
            );
            if (shot) {
              evidencePath = path.isAbsolute(shot)
                ? path.relative(deps.artifactsDir, shot)
                : shot;
            }
          } catch {
            /* screenshot best-effort */
          }
        }

        if (event.exec) {
          stepBackendCounts[event.exec.backend] += 1;
          vlCalls += event.exec.modelCalls;
          console.log(
            `[baa] step case=${caseIndex} pos=${event.position} type=${event.stepType} backend=${event.exec.backend} modelCalls=${event.exec.modelCalls} strategy=${event.exec.strategy ?? ""}`,
          );
        }

        const payload = {
          ...event.payload,
          ...(event.exec ? { _exec: event.exec } : {}),
        };

        await deps.runs.updateRunStep(stepId, {
          status: event.status,
          errorMessage: event.errorMessage ?? null,
          durationMs: event.durationMs ?? null,
          evidencePath,
          finishedAt: nowIso(),
          stepPayloadJson: JSON.stringify(payload),
        });
      },
    });
  } finally {
    deps.runControl?.clear(jobId);
    try {
      await ui.finalize();
    } catch {
      /* ignore finalize errors */
    }
  }

  if (suiteResult.aborted) {
    await deps.runs.abortRun(run.id, "用户中止");
  }

  const runCases = await deps.runs.listRunCases(run.id);

  const midsceneAbs = ui.getReportPath();
  let reportMidscenePath: string | null = null;
  if (midsceneAbs) {
    reportMidscenePath = path.isAbsolute(midsceneAbs)
      ? path.relative(deps.artifactsDir, midsceneAbs)
      : midsceneAbs;
    if (reportMidscenePath.startsWith("..")) {
      reportMidscenePath = midsceneAbs;
    }
  } else {
    const midDir = path.join("runs", run.id, "midscene");
    const absMid = path.join(deps.artifactsDir, midDir);
    if (fs.existsSync(absMid)) {
      reportMidscenePath = midDir;
    }
  }
  const hasMidsceneReport = Boolean(reportMidscenePath);

  // Readable per-case error/reason for workbench FailureCard
  const caseSummaries: {
    caseId: string | null;
    caseSlug: string;
    caseName: string;
    status: string;
    error: string | null;
    reason: string | null;
    durationMs: number | null;
    evidencePath: string | null;
    evidenceUrl: string | null;
    reportUrl: string | null;
    failedStep: { position: number; stepType: string } | null;
  }[] = [];

  for (const rc of runCases) {
    const steps = await deps.runs.listRunSteps(rc.id);
    const failedStep = steps.find((s) => s.status === "failed");
    let payload: Record<string, unknown> | undefined;
    if (failedStep?.stepPayloadJson) {
      try {
        payload = JSON.parse(failedStep.stepPayloadJson) as Record<
          string,
          unknown
        >;
      } catch {
        payload = undefined;
      }
    }
    const error = rc.errorMessage ?? failedStep?.errorMessage ?? null;
    const evidencePath = failedStep?.evidencePath ?? null;
    const reason = buildReasonV1(
      rc.caseName,
      error,
      failedStep
        ? {
            position: failedStep.position,
            stepType: failedStep.stepType,
            payload,
          }
        : null,
      {
        hasEvidence: Boolean(evidencePath),
        hasReport: hasMidsceneReport,
      },
    );
    const started = rc.startedAt ? Date.parse(rc.startedAt) : NaN;
    const finished = rc.finishedAt ? Date.parse(rc.finishedAt) : NaN;
    const evidenceUrl =
      evidencePath != null
        ? `/api/runs/${run.id}/files/${toFileApiPath(evidencePath, run.id)}`
        : null;
    caseSummaries.push({
      caseId: rc.caseId,
      caseSlug: rc.caseSlug,
      caseName: rc.caseName,
      status: rc.status,
      error,
      reason,
      durationMs:
        !Number.isNaN(started) && !Number.isNaN(finished) && finished >= started
          ? finished - started
          : null,
      evidencePath,
      evidenceUrl,
      reportUrl: hasMidsceneReport ? `/api/runs/${run.id}/report` : null,
      failedStep:
        failedStep != null
          ? {
              position: failedStep.position,
              stepType: failedStep.stepType,
            }
          : null,
    });
  }

  const summary = {
    passed: suiteResult.passed,
    totalCases: runCases.length,
    passedCases: runCases.filter((c) => c.status === "passed").length,
    failedCases: runCases.filter((c) => c.status === "failed").length,
    skippedCases: runCases.filter((c) => c.status === "skipped").length,
    caseResults: suiteResult.caseResults,
    cases: caseSummaries,
    driverMode: ui.driverMode,
    reportMidscenePath,
    execPolicy,
    vlCalls,
    stepBackendCounts,
  };

  const runStatus = suiteResult.aborted
    ? "aborted"
    : suiteResult.passed
      ? "passed"
      : "failed";

  const { artifactsPath, reportSummaryPath } = writeRunJson(
    deps.artifactsDir,
    run.id,
    {
      runId: run.id,
      jobId,
      status: runStatus,
      target: resolved.targetSnapshot,
      session: session.status,
      driverMode: ui.driverMode,
      summary,
      finishedAt: nowIso(),
    },
  );

  await deps.runs.update(run.id, {
    status: runStatus,
    summaryJson: JSON.stringify(summary),
    artifactsPath,
    reportSummaryPath,
    reportMidscenePath,
    finishedAt: nowIso(),
  });

  if (suiteResult.aborted) {
    await deps.jobs.transition(jobId, "running", "aborted", {
      errorCode: "EXECUTE_ABORTED",
      errorMessage: "用户中止",
      resultJson: JSON.stringify({
        runId: run.id,
        passed: false,
        aborted: true,
        driverMode: ui.driverMode,
        reportMidscenePath,
      }),
      finishedAt: nowIso(),
    });
    return;
  }

  await deps.jobs.transition(jobId, "running", "succeeded", {
    resultJson: JSON.stringify({
      runId: run.id,
      passed: suiteResult.passed,
      driverMode: ui.driverMode,
      reportMidscenePath,
    }),
    finishedAt: nowIso(),
  });
}

/** Strip artifacts prefix so file API path is relative to the run folder. */
function toFileApiPath(evidencePath: string, runId: string): string {
  const normalized = evidencePath.replace(/\\/g, "/");
  const prefix = `runs/${runId}/`;
  if (normalized.startsWith(prefix)) {
    return normalized.slice(prefix.length);
  }
  // midscene screenshots may be absolute or already under midscene/
  const mid = `/${runId}/midscene/`;
  const idx = normalized.indexOf(mid);
  if (idx >= 0) {
    return `midscene/${normalized.slice(idx + mid.length)}`;
  }
  return normalized.replace(/^\/+/, "");
}

/** Local reason builder for execute-pipeline (mirrors workbench reasonV1). */
function buildReasonV1(
  caseName: string,
  errorMessage: string | null | undefined,
  failedStep?: {
    position: number;
    stepType: string;
    payload?: Record<string, unknown>;
  } | null,
  opts?: { hasEvidence?: boolean; hasReport?: boolean },
): string | null {
  if (!errorMessage && !failedStep) return null;
  let base: string;
  if (failedStep) {
    const summaryText =
      (typeof failedStep.payload?.instruction === "string" &&
        failedStep.payload.instruction) ||
      (typeof failedStep.payload?.act === "string" && failedStep.payload.act) ||
      (typeof failedStep.payload?.assert === "string" &&
        failedStep.payload.assert) ||
      (typeof failedStep.payload?.target === "string" &&
        failedStep.payload.target) ||
      errorMessage ||
      "未知错误";
    base = `步骤 ${failedStep.position + 1}（${failedStep.stepType}）失败：${String(summaryText).slice(0, 200)}。`;
  } else {
    base = `${caseName} 失败：${(errorMessage ?? "未知错误").slice(0, 200)}。`;
  }
  const tails: string[] = [];
  if (opts?.hasEvidence) tails.push("已保留失败截图");
  if (opts?.hasReport) tails.push("详见 Midscene 报告");
  if (tails.length === 0) tails.push("详见报告/截图");
  return `${base}${tails.join("；")}。`;
}
