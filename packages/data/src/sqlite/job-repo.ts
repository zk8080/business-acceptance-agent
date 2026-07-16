import type {
  CreateJobInput,
  JobRecord,
  JobRepo,
  JobStatus,
} from "@baa/ports";
import type { SqliteDb } from "../db.js";
import { nowIso } from "../ids.js";

interface JobRow {
  id: string;
  type: JobRecord["type"];
  status: JobStatus;
  payload_json: string;
  result_json: string | null;
  error_code: string | null;
  error_message: string | null;
  run_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

function mapJob(row: JobRow): JobRecord {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    payloadJson: row.payload_json,
    resultJson: row.result_json,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    runId: row.run_id,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function createSqliteJobRepo(db: SqliteDb): JobRepo {
  return {
    async create(input: CreateJobInput) {
      const ts = nowIso();
      db.prepare(
        `INSERT INTO jobs (
          id, type, status, payload_json, result_json, error_code, error_message,
          run_id, created_at, started_at, finished_at
        ) VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, NULL, NULL)`,
      ).run(input.id, input.type, input.status ?? "queued", input.payloadJson, ts);
      const created = await this.get(input.id);
      if (!created) throw new Error("Failed to create job");
      return created;
    },

    async get(id) {
      const row = db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(id) as
        | JobRow
        | undefined;
      return row ? mapJob(row) : null;
    },

    async list(limit = 50) {
      const rows = db
        .prepare(
          `SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?`,
        )
        .all(limit) as JobRow[];
      return rows.map(mapJob);
    },

    async findActiveExecute() {
      const row = db
        .prepare(
          `SELECT * FROM jobs
           WHERE type = 'execute' AND status IN ('queued', 'running')
           ORDER BY created_at ASC LIMIT 1`,
        )
        .get() as JobRow | undefined;
      return row ? mapJob(row) : null;
    },

    async transition(id, from, to, fields = {}) {
      const fromList = Array.isArray(from) ? from : [from];
      const placeholders = fromList.map(() => "?").join(", ");
      const result = db
        .prepare(
          `UPDATE jobs SET
            status = ?,
            result_json = COALESCE(?, result_json),
            error_code = COALESCE(?, error_code),
            error_message = COALESCE(?, error_message),
            run_id = COALESCE(?, run_id),
            started_at = COALESCE(?, started_at),
            finished_at = COALESCE(?, finished_at)
           WHERE id = ? AND status IN (${placeholders})`,
        )
        .run(
          to,
          fields.resultJson ?? null,
          fields.errorCode ?? null,
          fields.errorMessage ?? null,
          fields.runId ?? null,
          fields.startedAt ?? null,
          fields.finishedAt ?? null,
          id,
          ...fromList,
        );
      if (result.changes === 0) return null;
      return this.get(id);
    },
  };
}
