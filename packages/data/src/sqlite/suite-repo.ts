import type {
  CreateSuiteInput,
  SuiteRecord,
  SuiteRepo,
  UpdateSuiteInput,
} from "@baa/ports";
import type { SqliteDb } from "../db.js";
import { nowIso } from "../ids.js";

interface SuiteRow {
  id: string;
  slug: string;
  name: string;
  on_case_fail: "continue" | "stop";
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function loadCaseIds(db: SqliteDb, suiteId: string): string[] {
  const rows = db
    .prepare(
      `SELECT case_id FROM suite_cases WHERE suite_id = ? ORDER BY position ASC`,
    )
    .all(suiteId) as { case_id: string }[];
  return rows.map((r) => r.case_id);
}

function mapSuite(db: SqliteDb, row: SuiteRow): SuiteRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    onCaseFail: row.on_case_fail,
    status: row.status,
    caseIds: loadCaseIds(db, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function createSqliteSuiteRepo(db: SqliteDb): SuiteRepo {
  const setCasesTx = db.transaction((suiteId: string, caseIds: string[]) => {
    db.prepare(`DELETE FROM suite_cases WHERE suite_id = ?`).run(suiteId);
    const insert = db.prepare(
      `INSERT INTO suite_cases (suite_id, case_id, position) VALUES (?, ?, ?)`,
    );
    caseIds.forEach((caseId, position) => {
      insert.run(suiteId, caseId, position);
    });
  });

  return {
    async list() {
      const rows = db
        .prepare(
          `SELECT * FROM suites WHERE deleted_at IS NULL ORDER BY updated_at DESC`,
        )
        .all() as SuiteRow[];
      return rows.map((r) => mapSuite(db, r));
    },

    async get(id) {
      const row = db.prepare(`SELECT * FROM suites WHERE id = ?`).get(id) as
        | SuiteRow
        | undefined;
      return row ? mapSuite(db, row) : null;
    },

    async getBySlug(slug) {
      const row = db
        .prepare(
          `SELECT * FROM suites WHERE slug = ? AND deleted_at IS NULL`,
        )
        .get(slug) as SuiteRow | undefined;
      return row ? mapSuite(db, row) : null;
    },

    async create(input: CreateSuiteInput) {
      const ts = nowIso();
      db.prepare(
        `INSERT INTO suites (
          id, slug, name, on_case_fail, status, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        input.id,
        input.slug,
        input.name,
        input.onCaseFail ?? "continue",
        input.status ?? "active",
        ts,
        ts,
      );
      if (input.caseIds?.length) {
        setCasesTx(input.id, input.caseIds);
      }
      const created = await this.get(input.id);
      if (!created) throw new Error("Failed to create suite");
      return created;
    },

    async update(id, input: UpdateSuiteInput) {
      const current = await this.get(id);
      if (!current || current.deletedAt) {
        throw new Error(`Suite not found: ${id}`);
      }
      db.prepare(
        `UPDATE suites SET name = ?, on_case_fail = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        input.name ?? current.name,
        input.onCaseFail ?? current.onCaseFail,
        input.status ?? current.status,
        nowIso(),
        id,
      );
      if (input.caseIds) {
        setCasesTx(id, input.caseIds);
      }
      const updated = await this.get(id);
      if (!updated) throw new Error("Failed to update suite");
      return updated;
    },

    async setCases(suiteId, caseIdsOrdered) {
      setCasesTx(suiteId, caseIdsOrdered);
      db.prepare(`UPDATE suites SET updated_at = ? WHERE id = ?`).run(
        nowIso(),
        suiteId,
      );
    },

    async softDelete(id) {
      db.prepare(
        `UPDATE suites SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      ).run(nowIso(), nowIso(), id);
    },
  };
}
