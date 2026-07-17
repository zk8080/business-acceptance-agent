import type {
  CasePriority,
  CaseRecord,
  CaseRepo,
  CreateCaseInput,
  ListCasesQuery,
  UpdateCaseInput,
} from "@baa/ports";
import type { SqliteDb } from "../db.js";
import { nowIso } from "../ids.js";

interface CaseRow {
  id: string;
  slug: string;
  name: string;
  yaml_body: string;
  status: CaseRecord["status"];
  source_type: CaseRecord["sourceType"];
  source_ref: string | null;
  source_url: string | null;
  schema_version: number;
  checksum: string | null;
  priority: string | null;
  summary: string | null;
  group_key: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function normalizePriority(v: string | null | undefined): CasePriority {
  if (v === "p0" || v === "p1" || v === "p2") return v;
  return "p1";
}

function mapCase(row: CaseRow): CaseRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    yamlBody: row.yaml_body,
    status: row.status,
    sourceType: row.source_type,
    sourceRef: row.source_ref,
    sourceUrl: row.source_url,
    schemaVersion: row.schema_version,
    checksum: row.checksum,
    priority: normalizePriority(row.priority),
    summary: row.summary ?? null,
    groupKey: row.group_key ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function createSqliteCaseRepo(db: SqliteDb): CaseRepo {
  return {
    async list(query: ListCasesQuery = {}) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (!query.includeDeleted) {
        clauses.push(`deleted_at IS NULL`);
      }
      if (query.status) {
        clauses.push(`status = ?`);
        params.push(query.status);
      }
      if (query.q) {
        clauses.push(`(name LIKE ? OR slug LIKE ?)`);
        params.push(`%${query.q}%`, `%${query.q}%`);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const rows = db
        .prepare(
          `SELECT * FROM cases ${where} ORDER BY updated_at DESC`,
        )
        .all(...params) as CaseRow[];
      return rows.map(mapCase);
    },

    async get(id) {
      const row = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(id) as
        | CaseRow
        | undefined;
      return row ? mapCase(row) : null;
    },

    async getBySlug(slug) {
      const row = db
        .prepare(
          `SELECT * FROM cases WHERE slug = ? AND deleted_at IS NULL`,
        )
        .get(slug) as CaseRow | undefined;
      return row ? mapCase(row) : null;
    },

    async getBySourceRef(sourceType, sourceRef, opts) {
      const active = db
        .prepare(
          `SELECT * FROM cases
           WHERE source_type = ? AND source_ref = ? AND deleted_at IS NULL
           LIMIT 1`,
        )
        .get(sourceType, sourceRef) as CaseRow | undefined;
      if (active) return mapCase(active);
      if (!opts?.includeDeleted) return null;
      const deleted = db
        .prepare(
          `SELECT * FROM cases
           WHERE source_type = ? AND source_ref = ? AND deleted_at IS NOT NULL
           ORDER BY deleted_at DESC
           LIMIT 1`,
        )
        .get(sourceType, sourceRef) as CaseRow | undefined;
      return deleted ? mapCase(deleted) : null;
    },

    async restore(id) {
      const current = await this.get(id);
      if (!current) {
        throw new Error(`Case not found: ${id}`);
      }
      if (!current.deletedAt) {
        return current;
      }
      db.prepare(
        `UPDATE cases SET deleted_at = NULL, updated_at = ? WHERE id = ?`,
      ).run(nowIso(), id);
      const restored = await this.get(id);
      if (!restored) throw new Error(`Failed to restore case: ${id}`);
      return restored;
    },

    async create(input: CreateCaseInput) {
      const ts = nowIso();
      db.prepare(
        `INSERT INTO cases (
          id, slug, name, yaml_body, status, source_type, source_ref, source_url,
          schema_version, checksum, priority, summary, group_key,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        input.id,
        input.slug,
        input.name,
        input.yamlBody,
        input.status ?? "active",
        input.sourceType ?? "manual",
        input.sourceRef ?? null,
        input.sourceUrl ?? null,
        input.priority ?? "p1",
        input.summary ?? null,
        input.groupKey ?? null,
        ts,
        ts,
      );
      const created = await this.get(input.id);
      if (!created) throw new Error("Failed to create case");
      return created;
    },

    async update(id, input: UpdateCaseInput) {
      const current = await this.get(id);
      if (!current || current.deletedAt) {
        throw new Error(`Case not found: ${id}`);
      }
      const next = {
        name: input.name ?? current.name,
        yamlBody: input.yamlBody ?? current.yamlBody,
        status: input.status ?? current.status,
        sourceType: input.sourceType ?? current.sourceType,
        sourceRef:
          input.sourceRef !== undefined ? input.sourceRef : current.sourceRef,
        sourceUrl:
          input.sourceUrl !== undefined ? input.sourceUrl : current.sourceUrl,
        checksum:
          input.checksum !== undefined ? input.checksum : current.checksum,
        priority: input.priority ?? current.priority,
        summary:
          input.summary !== undefined ? input.summary : current.summary,
        groupKey:
          input.groupKey !== undefined ? input.groupKey : current.groupKey,
      };
      db.prepare(
        `UPDATE cases SET
          name = ?, yaml_body = ?, status = ?, source_type = ?,
          source_ref = ?, source_url = ?, checksum = ?,
          priority = ?, summary = ?, group_key = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        next.name,
        next.yamlBody,
        next.status,
        next.sourceType,
        next.sourceRef,
        next.sourceUrl,
        next.checksum,
        next.priority,
        next.summary,
        next.groupKey,
        nowIso(),
        id,
      );
      const updated = await this.get(id);
      if (!updated) throw new Error("Failed to update case");
      return updated;
    },

    async softDelete(id) {
      db.prepare(
        `UPDATE cases SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      ).run(nowIso(), nowIso(), id);
    },
  };
}
