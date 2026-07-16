import fs from "node:fs";
import path from "node:path";
import { ulid } from "ulid";
import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import { parseCaseYaml } from "@baa/schema";
import { sessionReady, verifySuite } from "@baa/skills";
import type { BrowserTools, UiTools } from "@baa/tools";

export interface ExecutePipelineDeps {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
  browser: BrowserTools;
  /** Resolve UI tools per job (supports runtime ui_driver_mode). */
  resolveUi: () => Promise<UiTools>;
  artifactsDir: string;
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

  const session = await sessionReady(deps.browser, {
    cdpUrl,
    urlIncludes: business.urlIncludes,
    titleIncludes: business.titleIncludes,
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

  const ui = await deps.resolveUi();

  const suiteResult = await verifySuite({
    ui,
    cases: resolved.cases,
    onCaseFail: resolved.onCaseFail,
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
      await deps.runs.updateRunStep(stepId, {
        status: event.status,
        errorMessage: event.errorMessage ?? null,
        durationMs: event.durationMs ?? null,
        finishedAt: nowIso(),
      });
    },
  });

  const runCases = await deps.runs.listRunCases(run.id);
  const summary = {
    passed: suiteResult.passed,
    totalCases: runCases.length,
    passedCases: runCases.filter((c) => c.status === "passed").length,
    failedCases: runCases.filter((c) => c.status === "failed").length,
    skippedCases: runCases.filter((c) => c.status === "skipped").length,
    caseResults: suiteResult.caseResults,
  };

  const { artifactsPath, reportSummaryPath } = writeRunJson(
    deps.artifactsDir,
    run.id,
    {
      runId: run.id,
      jobId,
      status: suiteResult.passed ? "passed" : "failed",
      target: resolved.targetSnapshot,
      session: session.status,
      summary,
      finishedAt: nowIso(),
    },
  );

  await deps.runs.update(run.id, {
    status: suiteResult.passed ? "passed" : "failed",
    summaryJson: JSON.stringify(summary),
    artifactsPath,
    reportSummaryPath,
    finishedAt: nowIso(),
  });

  await deps.jobs.transition(jobId, "running", "succeeded", {
    resultJson: JSON.stringify({ runId: run.id, passed: suiteResult.passed }),
    finishedAt: nowIso(),
  });
}
