import fs from "node:fs";
import path from "node:path";

export interface BaaConfig {
  host: string;
  port: number;
  baseUrl: string;
  dataDir: string;
  dbPath: string;
  artifactsDir: string;
  migrationsDir: string;
  repoRoot: string;
}

function env(name: string, fallback?: string): string | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  return v;
}

/**
 * Resolve monorepo root: look for pnpm-workspace.yaml + db/migrations.
 */
export function findRepoRoot(startDir: string = process.cwd()): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i++) {
    if (
      fs.existsSync(path.join(dir, "pnpm-workspace.yaml")) &&
      fs.existsSync(path.join(dir, "db/migrations"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(startDir);
}

export function loadConfig(overrides: Partial<BaaConfig> = {}): BaaConfig {
  const repoRoot = overrides.repoRoot ?? findRepoRoot();
  const host = overrides.host ?? env("BAA_HOST", "127.0.0.1")!;
  const port = overrides.port ?? Number(env("BAA_PORT", "7777"));
  const dataDir = path.resolve(
    overrides.dataDir ?? env("BAA_DATA_DIR", path.join(repoRoot, "data"))!,
  );

  return {
    host,
    port,
    baseUrl: `http://${host}:${port}`,
    dataDir,
    dbPath: path.join(dataDir, "baa.sqlite"),
    artifactsDir: path.join(dataDir, "artifacts"),
    migrationsDir: path.join(repoRoot, "db", "migrations"),
    repoRoot,
  };
}
