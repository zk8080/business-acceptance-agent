import type {
  CreateRunInput,
  RunCaseRecord,
  RunRecord,
  RunRepo,
  RunStepRecord,
} from "@baa/ports";
import type { SqliteDb } from "../db.js";
import { nowIso } from "../ids.js";

interface RunRow {
  id: string;
  job_id: string;
  trigger: RunRecord["trigger"];
  target_type: RunRecord["targetType"];
  target_id: string;
  target_snapshot_json: string;
  status: RunRecord["status"];
  on_case_fail: RunRecord["onCaseFail"];
  session_meta_json: string | null;
  summary_json: string | null;
  artifacts_path: string | null;
  report_summary_path: string | null;
  report_midscene_path: string | null;
  started_at: string;
  finished_at: string | null;
  created_at: string;
}

function mapRun(row: RunRow): RunRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    trigger: row.trigger,
    targetType: row.target_type,
    targetId: row.target_id,
    targetSnapshotJson: row.target_snapshot_json,
    status: row.status,
    onCaseFail: row.on_case_fail,
    sessionMetaJson: row.session_meta_json,
    summaryJson: row.summary_json,
    artifactsPath: row.artifacts_path,
    reportSummaryPath: row.report_summary_path,
    reportMidscenePath: row.report_midscene_path,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  };
}

interface RunCaseRow {
  id: string;
  run_id: string;
  case_id: string | null;
  case_slug: string;
  case_name: string;
  case_yaml_snapshot: string;
  position: number;
  status: RunCaseRecord["status"];
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

function mapRunCase(row: RunCaseRow): RunCaseRecord {
  return {
    id: row.id,
    runId: row.run_id,
    caseId: row.case_id,
    caseSlug: row.case_slug,
    caseName: row.case_name,
    caseYamlSnapshot: row.case_yaml_snapshot,
    position: row.position,
    status: row.status,
    errorMessage: row.error_message,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

interface RunStepRow {
  id: string;
  run_case_id: string;
  position: number;
  step_type: string;
  step_payload_json: string;
  status: RunStepRecord["status"];
  error_message: string | null;
  evidence_path: string | null;
  duration_ms: number | null;
  started_at: string | null;
  finished_at: string | null;
}

function mapRunStep(row: RunStepRow): RunStepRecord {
  return {
    id: row.id,
    runCaseId: row.run_case_id,
    position: row.position,
    stepType: row.step_type,
    stepPayloadJson: row.step_payload_json,
    status: row.status,
    errorMessage: row.error_message,
    evidencePath: row.evidence_path,
    durationMs: row.duration_ms,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function mergeAbortSummary(raw: string | null, reason: string): string {
  let prev: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        prev = parsed as Record<string, unknown>;
      }
    } catch {
      prev = {};
    }
  }
  return JSON.stringify({
    ...prev,
    reason,
    passed: false,
    aborted: true,
  });
}

function abortOneRun(
  db: SqliteDb,
  runId: string,
  reason: string,
  ts: string,
): void {
  const row = db
    .prepare(`SELECT summary_json FROM runs WHERE id = ?`)
    .get(runId) as { summary_json: string | null } | undefined;
  if (!row) return;
  db.prepare(
    `UPDATE runs SET status = 'aborted', summary_json = ?, finished_at = ?
     WHERE id = ? AND status = 'running'`,
  ).run(mergeAbortSummary(row.summary_json, reason), ts, runId);
  db.prepare(
    `UPDATE run_cases SET status = 'aborted',
       error_message = COALESCE(error_message, ?),
       finished_at = COALESCE(finished_at, ?)
     WHERE run_id = ? AND status = 'running'`,
  ).run(reason, ts, runId);
  db.prepare(
    `UPDATE run_cases SET status = 'skipped', finished_at = ?
     WHERE run_id = ? AND status = 'pending'`,
  ).run(ts, runId);
  db.prepare(
    `UPDATE run_steps SET status = 'aborted',
       error_message = COALESCE(error_message, ?),
       finished_at = COALESCE(finished_at, ?)
     WHERE status = 'running' AND run_case_id IN (
       SELECT id FROM run_cases WHERE run_id = ?
     )`,
  ).run(reason, ts, runId);
}

export function createSqliteRunRepo(db: SqliteDb): RunRepo {
  return {
    async create(input: CreateRunInput) {
      const ts = nowIso();
      db.prepare(
        `INSERT INTO runs (
          id, job_id, trigger, target_type, target_id, target_snapshot_json,
          status, on_case_fail, session_meta_json, summary_json,
          artifacts_path, report_summary_path, report_midscene_path,
          started_at, finished_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, NULL, ?, NULL, NULL, ?, NULL, ?)`,
      ).run(
        input.id,
        input.jobId,
        input.trigger,
        input.targetType,
        input.targetId,
        input.targetSnapshotJson,
        input.onCaseFail,
        input.sessionMetaJson ?? null,
        input.artifactsPath ?? null,
        ts,
        ts,
      );
      const created = await this.get(input.id);
      if (!created) throw new Error("Failed to create run");
      return created;
    },

    async get(id) {
      const row = db.prepare(`SELECT * FROM runs WHERE id = ?`).get(id) as
        | RunRow
        | undefined;
      return row ? mapRun(row) : null;
    },

    async list(opts = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (opts.status) {
        clauses.push(`status = ?`);
        params.push(opts.status);
      }
      if (opts.targetId) {
        clauses.push(`target_id = ?`);
        params.push(opts.targetId);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      params.push(opts.limit ?? 50);
      const rows = db
        .prepare(
          `SELECT * FROM runs ${where} ORDER BY started_at DESC LIMIT ?`,
        )
        .all(...params) as RunRow[];
      return rows.map(mapRun);
    },

    async update(id, fields) {
      const current = await this.get(id);
      if (!current) throw new Error(`Run not found: ${id}`);
      db.prepare(
        `UPDATE runs SET
          status = ?,
          session_meta_json = ?,
          summary_json = ?,
          artifacts_path = ?,
          report_summary_path = ?,
          report_midscene_path = ?,
          finished_at = ?
         WHERE id = ?`,
      ).run(
        fields.status ?? current.status,
        fields.sessionMetaJson !== undefined
          ? fields.sessionMetaJson
          : current.sessionMetaJson,
        fields.summaryJson !== undefined
          ? fields.summaryJson
          : current.summaryJson,
        fields.artifactsPath !== undefined
          ? fields.artifactsPath
          : current.artifactsPath,
        fields.reportSummaryPath !== undefined
          ? fields.reportSummaryPath
          : current.reportSummaryPath,
        fields.reportMidscenePath !== undefined
          ? fields.reportMidscenePath
          : current.reportMidscenePath,
        fields.finishedAt !== undefined ? fields.finishedAt : current.finishedAt,
        id,
      );
      const updated = await this.get(id);
      if (!updated) throw new Error("Failed to update run");
      return updated;
    },

    async createRunCase(input) {
      db.prepare(
        `INSERT INTO run_cases (
          id, run_id, case_id, case_slug, case_name, case_yaml_snapshot,
          position, status, error_message, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.runId,
        input.caseId,
        input.caseSlug,
        input.caseName,
        input.caseYamlSnapshot,
        input.position,
        input.status,
        input.errorMessage ?? null,
        input.startedAt ?? null,
        input.finishedAt ?? null,
      );
      const rows = db
        .prepare(`SELECT * FROM run_cases WHERE id = ?`)
        .get(input.id) as RunCaseRow;
      return mapRunCase(rows);
    },

    async updateRunCase(id, fields) {
      const row = db.prepare(`SELECT * FROM run_cases WHERE id = ?`).get(id) as
        | RunCaseRow
        | undefined;
      if (!row) throw new Error(`RunCase not found: ${id}`);
      const current = mapRunCase(row);
      db.prepare(
        `UPDATE run_cases SET status = ?, error_message = ?, started_at = ?, finished_at = ?
         WHERE id = ?`,
      ).run(
        fields.status ?? current.status,
        fields.errorMessage !== undefined
          ? fields.errorMessage
          : current.errorMessage,
        fields.startedAt !== undefined ? fields.startedAt : current.startedAt,
        fields.finishedAt !== undefined
          ? fields.finishedAt
          : current.finishedAt,
        id,
      );
      const next = db.prepare(`SELECT * FROM run_cases WHERE id = ?`).get(id) as RunCaseRow;
      return mapRunCase(next);
    },

    async listRunCases(runId) {
      const rows = db
        .prepare(
          `SELECT * FROM run_cases WHERE run_id = ? ORDER BY position ASC`,
        )
        .all(runId) as RunCaseRow[];
      return rows.map(mapRunCase);
    },

    async createRunStep(input) {
      db.prepare(
        `INSERT INTO run_steps (
          id, run_case_id, position, step_type, step_payload_json, status,
          error_message, evidence_path, duration_ms, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.runCaseId,
        input.position,
        input.stepType,
        input.stepPayloadJson,
        input.status,
        input.errorMessage ?? null,
        input.evidencePath ?? null,
        input.durationMs ?? null,
        input.startedAt ?? null,
        input.finishedAt ?? null,
      );
      const row = db
        .prepare(`SELECT * FROM run_steps WHERE id = ?`)
        .get(input.id) as RunStepRow;
      return mapRunStep(row);
    },

    async updateRunStep(id, fields) {
      const row = db.prepare(`SELECT * FROM run_steps WHERE id = ?`).get(id) as
        | RunStepRow
        | undefined;
      if (!row) throw new Error(`RunStep not found: ${id}`);
      const current = mapRunStep(row);
      db.prepare(
        `UPDATE run_steps SET
          status = ?, error_message = ?, evidence_path = ?, duration_ms = ?,
          started_at = ?, finished_at = ?, step_payload_json = ?
         WHERE id = ?`,
      ).run(
        fields.status ?? current.status,
        fields.errorMessage !== undefined
          ? fields.errorMessage
          : current.errorMessage,
        fields.evidencePath !== undefined
          ? fields.evidencePath
          : current.evidencePath,
        fields.durationMs !== undefined ? fields.durationMs : current.durationMs,
        fields.startedAt !== undefined ? fields.startedAt : current.startedAt,
        fields.finishedAt !== undefined
          ? fields.finishedAt
          : current.finishedAt,
        fields.stepPayloadJson !== undefined
          ? fields.stepPayloadJson
          : current.stepPayloadJson,
        id,
      );
      const next = db.prepare(`SELECT * FROM run_steps WHERE id = ?`).get(id) as RunStepRow;
      return mapRunStep(next);
    },

    async listRunSteps(runCaseId) {
      const rows = db
        .prepare(
          `SELECT * FROM run_steps WHERE run_case_id = ? ORDER BY position ASC`,
        )
        .all(runCaseId) as RunStepRow[];
      return rows.map(mapRunStep);
    },

    async listCaseHistory(caseId, limit = 8) {
      const rows = db
        .prepare(
          `SELECT rc.status AS status, r.status AS run_status,
                  rc.run_id AS run_id, r.started_at AS started_at
           FROM run_cases rc
           INNER JOIN runs r ON r.id = rc.run_id
           WHERE rc.case_id = ?
           ORDER BY r.started_at DESC
           LIMIT ?`,
        )
        .all(caseId, limit) as {
        status: string;
        run_status: string;
        run_id: string;
        started_at: string;
      }[];
      return rows.map((r) => ({
        status:
          r.run_status !== "running" &&
          (r.status === "running" || r.status === "pending")
            ? r.run_status === "passed"
              ? "aborted"
              : r.run_status
            : r.status,
        runId: r.run_id,
        startedAt: r.started_at,
      }));
    },

    async abortRun(runId, reason) {
      abortOneRun(db, runId, reason, nowIso());
    },

    async abortRunning(reason) {
      const ts = nowIso();
      const running = db
        .prepare(`SELECT id FROM runs WHERE status = 'running'`)
        .all() as { id: string }[];

      for (const run of running) {
        abortOneRun(db, run.id, reason, ts);
      }

      db.prepare(
        `UPDATE jobs SET status = 'aborted', error_message = ?, finished_at = ?
         WHERE status IN ('queued', 'running')`,
      ).run(reason, ts);
      return running.length;
    },
  };
}
