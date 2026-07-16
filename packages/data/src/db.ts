import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { BaaConfig } from "@baa/config";

export type SqliteDb = Database.Database;

export function openDatabase(dbPath: string): SqliteDb {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  return db;
}

export function migrate(db: SqliteDb, migrationsDir: string): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    (
      db
        .prepare(`SELECT version FROM schema_migrations ORDER BY version`)
        .all() as { version: string }[]
    ).map((r) => r.version),
  );

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const ran: string[] = [];
  const insert = db.prepare(
    `INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
  );

  for (const file of files) {
    const version = file.replace(/\.sql$/, "");
    if (applied.has(version)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const tx = db.transaction(() => {
      db.exec(sql);
      insert.run(version, new Date().toISOString());
    });
    tx();
    ran.push(version);
  }

  return ran;
}

export function ensureArtifactsDir(artifactsDir: string): void {
  fs.mkdirSync(path.join(artifactsDir, "runs"), { recursive: true });
}

export function bootstrapDataLayer(config: BaaConfig): {
  db: SqliteDb;
  migrationsApplied: string[];
} {
  ensureArtifactsDir(config.artifactsDir);
  const db = openDatabase(config.dbPath);
  const migrationsApplied = migrate(db, config.migrationsDir);
  return { db, migrationsApplied };
}
