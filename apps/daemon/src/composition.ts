import { loadConfig, type BaaConfig } from "@baa/config";
import { createAppServices, type AppServices } from "@baa/core";
import {
  bootstrapDataLayer,
  createRepos,
  type AppRepos,
  type SqliteDb,
} from "@baa/data";
import { CdpAttachProvider, StubUiDriver } from "@baa/drivers";
import { createBrowserTools, createUiTools } from "@baa/tools";

export interface DaemonContext {
  config: BaaConfig;
  db: SqliteDb;
  repos: AppRepos;
  services: AppServices;
  migrationsApplied: string[];
  session: CdpAttachProvider;
}

export async function createDaemonContext(
  configOverrides: Partial<BaaConfig> = {},
): Promise<DaemonContext> {
  const config = loadConfig(configOverrides);
  const { db, migrationsApplied } = bootstrapDataLayer(config);
  const repos = createRepos(db);

  const session = new CdpAttachProvider();
  const uiDriver = new StubUiDriver();
  const browser = createBrowserTools(session);
  // Ui tools constructed at composition root for later execute pipeline wiring.
  createUiTools(uiDriver);

  await seedDefaults(repos);

  const services = createAppServices({
    settings: repos.settings,
    cases: repos.cases,
    suites: repos.suites,
    jobs: repos.jobs,
    runs: repos.runs,
    browser,
  });

  return {
    config,
    db,
    repos,
    services,
    migrationsApplied,
    session,
  };
}

async function seedDefaults(repos: AppRepos): Promise<void> {
  const cdp = await repos.settings.get("cdp_url");
  if (!cdp) {
    await repos.settings.set("cdp_url", "http://127.0.0.1:9222");
  }
  const onFail = await repos.settings.get("on_case_fail_default");
  if (!onFail) {
    await repos.settings.set("on_case_fail_default", "continue");
  }
}
