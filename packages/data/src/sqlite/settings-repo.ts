import type { SettingsRepo } from "@baa/ports";
import type { SqliteDb } from "../db.js";
import { nowIso } from "../ids.js";

export function createSqliteSettingsRepo(db: SqliteDb): SettingsRepo {
  return {
    async get(key) {
      const row = db
        .prepare(`SELECT value FROM settings WHERE key = ?`)
        .get(key) as { value: string } | undefined;
      return row?.value ?? null;
    },

    async set(key, value) {
      db.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).run(key, value, nowIso());
    },

    async getMany(keys) {
      const out: Record<string, string | null> = {};
      for (const key of keys) {
        out[key] = await this.get(key);
      }
      return out;
    },

    async getAll() {
      const rows = db
        .prepare(`SELECT key, value FROM settings`)
        .all() as { key: string; value: string }[];
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
  };
}
