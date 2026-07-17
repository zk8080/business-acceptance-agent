import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import type { SessionStatus } from "@baa/schema";

export interface WorkbenchCaseItem {
  id: string;
  name: string;
  slug: string;
  summary?: string | null;
  priority?: string | null;
  groupKey?: string | null;
  lastStatus?: string | null;
  /** Newest-first status list for sparkline (length 5–8). */
  history?: string[];
}

export interface WorkbenchLatestCase {
  caseId: string | null;
  name: string;
  slug: string;
  status: string;
  durationMs?: number | null;
  error?: string | null;
  reason?: string | null;
  reportUrl?: string | null;
  evidenceUrl?: string | null;
}

export interface WorkbenchLatestRun {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs?: number | null;
  targetLabel?: string;
  targetType: string;
  targetId: string;
  driverMode?: string | null;
  stats: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  cases: WorkbenchLatestCase[];
  reportMidscenePath?: string | null;
  reportUrl?: string | null;
}

export interface WorkbenchGroup {
  key: string;
  label: string;
  cases: WorkbenchCaseItem[];
}

export interface WorkbenchResponse {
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
  cases: WorkbenchCaseItem[];
  /** Grouped view for left panel (Phase 4). */
  groups: WorkbenchGroup[];
  latestRun: WorkbenchLatestRun | null;
  busy: boolean;
  busyJobId: string | null;
  runningCaseId: string | null;
}

export interface WorkbenchDeps {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
  getSessionStatus: () => Promise<SessionStatus>;
}

const GROUP_LABELS: Record<string, string> = {
  smoke: "冒烟",
  layout: "布局",
  theme: "主题",
  responsive: "响应式",
  business: "业务",
  other: "其他",
  ungrouped: "未分组",
};

const GROUP_ORDER = [
  "smoke",
  "layout",
  "theme",
  "responsive",
  "business",
  "other",
  "ungrouped",
];

function durationMs(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
): number | null {
  if (!startedAt || !finishedAt) return null;
  const a = Date.parse(startedAt);
  const b = Date.parse(finishedAt);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return b - a;
}

function targetLabel(
  targetType: string,
  snapshotJson: string | null,
  suiteNameById: Map<string, string>,
  targetId: string,
): string {
  if (targetType === "suite") {
    try {
      const snap = snapshotJson
        ? (JSON.parse(snapshotJson) as { name?: string; slug?: string })
        : null;
      if (snap?.name) return snap.name;
      if (snap?.slug === "smoke") return "冒烟集";
      if (snap?.slug === "full") return "全量集";
    } catch {
      /* ignore */
    }
    return suiteNameById.get(targetId) ?? "套件";
  }
  return "单用例";
}

function stepSummary(payload?: Record<string, unknown>): string | null {
  if (!payload) return null;
  for (const key of [
    "instruction",
    "act",
    "assert",
    "target",
    "prompt",
    "for",
  ]) {
    const v = payload[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  if (typeof payload.text === "string") {
    return `input ${payload.target ?? ""}`.trim();
  }
  return null;
}

/**
 * Reason v1: template from failed step.
 * Reason v2-lite: when evidence exists, lead with screenshot-oriented wording.
 */
export function reasonV1(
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
    const summary =
      stepSummary(failedStep.payload) || errorMessage || "未知错误";
    base = `步骤 ${failedStep.position + 1}（${failedStep.stepType}）失败：${String(summary).slice(0, 200)}。`;
  } else {
    base = `${caseName} 失败：${(errorMessage ?? "未知错误").slice(0, 200)}。`;
  }

  if (opts?.hasEvidence) {
    return `根据失败时截图与步骤结果：${base}可打开截图对照当前界面。`;
  }
  const tails: string[] = [];
  if (opts?.hasReport) tails.push("详见 Midscene 报告");
  else tails.push("详见报告/截图");
  return `${base}${tails.join("；")}`;
}

function toEvidenceUrl(
  runId: string,
  evidencePath: string | null | undefined,
): string | null {
  if (!evidencePath) return null;
  const normalized = evidencePath.replace(/\\/g, "/");
  const prefix = `runs/${runId}/`;
  const rel = normalized.startsWith(prefix)
    ? normalized.slice(prefix.length)
    : normalized;
  return `/api/runs/${runId}/files/${rel.replace(/^\/+/, "")}`;
}

export async function buildWorkbench(
  deps: WorkbenchDeps,
): Promise<WorkbenchResponse> {
  const session = await deps.getSessionStatus();
  const allSettings = await deps.settings.getAll();
  const driverMode = allSettings.ui_driver_mode ?? "midscene";
  const midsceneConfigured = Boolean(
    (allSettings.midscene_api_key ||
      process.env.MIDSCENE_MODEL_API_KEY ||
      process.env.BAA_MIDSCENE_API_KEY) &&
      (allSettings.midscene_model ||
        process.env.MIDSCENE_MODEL_NAME ||
        process.env.BAA_MIDSCENE_MODEL),
  );

  let smokeSuiteId: string | null = allSettings.smoke_suite_id || null;
  let fullSuiteId: string | null = allSettings.full_suite_id || null;
  const suites = await deps.suites.list();
  const suiteNameById = new Map(suites.map((s) => [s.id, s.name]));

  if (!smokeSuiteId) {
    const smoke = suites.find((s) => s.slug === "smoke");
    smokeSuiteId = smoke?.id ?? null;
  }
  if (!fullSuiteId) {
    const full = suites.find((s) => s.slug === "full");
    fullSuiteId = full?.id ?? null;
  }

  const caseRows = await deps.cases.list({ status: "active" });
  const cases: WorkbenchCaseItem[] = [];
  for (const c of caseRows) {
    const hist = await deps.runs.listCaseHistory(c.id, 8);
    cases.push({
      id: c.id,
      name: c.name,
      slug: c.slug,
      summary: c.summary,
      priority: c.priority,
      groupKey: c.groupKey || "ungrouped",
      lastStatus: hist[0]?.status ?? null,
      history: hist.map((h) => h.status),
    });
  }

  // latest run (any target)
  const recent = await deps.runs.list({ limit: 1 });
  let latestRun: WorkbenchLatestRun | null = null;
  let runningCaseId: string | null = null;

  if (recent[0]) {
    const run = recent[0]!;
    const runCases = await deps.runs.listRunCases(run.id);
    const latestCases: WorkbenchLatestCase[] = [];
    const hasReport = Boolean(run.reportMidscenePath);

    // Prefer summary_json cases when available (Phase 3)
    let fromSummary: WorkbenchLatestCase[] | null = null;
    if (run.summaryJson) {
      try {
        const s = JSON.parse(run.summaryJson) as {
          cases?: {
            caseId?: string | null;
            caseSlug?: string;
            caseName?: string;
            status?: string;
            error?: string | null;
            reason?: string | null;
            durationMs?: number | null;
            evidenceUrl?: string | null;
            reportUrl?: string | null;
            evidencePath?: string | null;
          }[];
        };
        if (Array.isArray(s.cases) && s.cases.length > 0) {
          fromSummary = s.cases.map((c) => ({
            caseId: c.caseId ?? null,
            name: c.caseName ?? c.caseSlug ?? "case",
            slug: c.caseSlug ?? "",
            status: c.status ?? "pending",
            durationMs: c.durationMs ?? null,
            error: c.error ?? null,
            reason: c.reason ?? null,
            reportUrl:
              c.reportUrl ??
              (hasReport ? `/api/runs/${run.id}/report` : null),
            evidenceUrl:
              c.evidenceUrl ?? toEvidenceUrl(run.id, c.evidencePath ?? null),
          }));
        }
      } catch {
        fromSummary = null;
      }
    }

    if (fromSummary) {
      latestCases.push(...fromSummary);
    } else {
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
        const err = rc.errorMessage ?? failedStep?.errorMessage ?? null;
        const evidencePath = failedStep?.evidencePath ?? null;
        latestCases.push({
          caseId: rc.caseId,
          name: rc.caseName,
          slug: rc.caseSlug,
          status: rc.status,
          durationMs: durationMs(rc.startedAt, rc.finishedAt),
          error: err,
          reason: reasonV1(
            rc.caseName,
            err,
            failedStep
              ? {
                  position: failedStep.position,
                  stepType: failedStep.stepType,
                  payload,
                }
              : null,
            {
              hasEvidence: Boolean(evidencePath),
              hasReport,
            },
          ),
          reportUrl: hasReport ? `/api/runs/${run.id}/report` : null,
          evidenceUrl: toEvidenceUrl(run.id, evidencePath),
        });
      }
    }

    // failures first, then running
    latestCases.sort((a, b) => {
      const rank = (s: string) =>
        s === "failed" ? 0 : s === "running" ? 1 : s === "passed" ? 2 : 3;
      return rank(a.status) - rank(b.status);
    });

    const running = runCases.find((c) => c.status === "running");
    runningCaseId = running?.caseId ?? null;

    let driverModeFromSummary: string | null = null;
    if (run.summaryJson) {
      try {
        const s = JSON.parse(run.summaryJson) as { driverMode?: string };
        driverModeFromSummary = s.driverMode ?? null;
      } catch {
        /* ignore */
      }
    }

    latestRun = {
      id: run.id,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      durationMs: durationMs(run.startedAt, run.finishedAt),
      targetLabel: targetLabel(
        run.targetType,
        run.targetSnapshotJson,
        suiteNameById,
        run.targetId,
      ),
      targetType: run.targetType,
      targetId: run.targetId,
      driverMode: driverModeFromSummary,
      stats: {
        total: runCases.length,
        passed: runCases.filter((c) => c.status === "passed").length,
        failed: runCases.filter((c) => c.status === "failed").length,
        skipped: runCases.filter((c) => c.status === "skipped").length,
      },
      cases: latestCases,
      reportMidscenePath: run.reportMidscenePath,
      reportUrl: hasReport ? `/api/runs/${run.id}/report` : null,
    };

    // lastStatus already from history; refresh from latest run if present
    const statusByCaseId = new Map(
      runCases
        .filter((c) => c.caseId)
        .map((c) => [c.caseId!, c.status] as const),
    );
    for (const item of cases) {
      const s = statusByCaseId.get(item.id);
      if (s) item.lastStatus = s;
    }
  }

  // group cases
  const groupMap = new Map<string, WorkbenchCaseItem[]>();
  for (const c of cases) {
    const key = (c.groupKey || "ungrouped").trim() || "ungrouped";
    const list = groupMap.get(key) ?? [];
    list.push(c);
    groupMap.set(key, list);
  }
  const groups: WorkbenchGroup[] = [];
  const seen = new Set<string>();
  for (const key of GROUP_ORDER) {
    const list = groupMap.get(key);
    if (!list?.length) continue;
    seen.add(key);
    groups.push({
      key,
      label: GROUP_LABELS[key] ?? key,
      cases: list,
    });
  }
  for (const [key, list] of groupMap) {
    if (seen.has(key) || !list.length) continue;
    groups.push({
      key,
      label: GROUP_LABELS[key] ?? key,
      cases: list,
    });
  }

  const busyJob = await deps.jobs.findActiveExecute();

  return {
    appDisplayName: allSettings.app_display_name || "业务验收",
    session,
    driverMode,
    midsceneConfigured,
    actions: {
      smokeSuiteId,
      fullSuiteId,
      smokeSuiteName: smokeSuiteId
        ? suiteNameById.get(smokeSuiteId) ?? "冒烟集"
        : null,
      fullSuiteName: fullSuiteId
        ? suiteNameById.get(fullSuiteId) ?? "全量集"
        : null,
    },
    cases,
    groups,
    latestRun,
    busy: Boolean(busyJob),
    busyJobId: busyJob?.id ?? null,
    runningCaseId,
  };
}
