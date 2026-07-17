import { loadConfig, type BaaConfig } from "@baa/config";
import {
  createAppServices,
  createJobWorker,
  type AppServices,
  type JobWorker,
} from "@baa/core";
import {
  bootstrapDataLayer,
  createRepos,
  type AppRepos,
  type SqliteDb,
} from "@baa/data";
import {
  CdpAttachProvider,
  NoopUiDriver,
  StubUiDriver,
} from "@baa/drivers";
import {
  createOpenAICompatibleClient,
  resolveGeneratorConfig,
} from "@baa/llm";
import { createBrowserTools, createUiTools } from "@baa/tools";

export interface DaemonContext {
  config: BaaConfig;
  db: SqliteDb;
  repos: AppRepos;
  services: AppServices;
  migrationsApplied: string[];
  session: CdpAttachProvider;
  worker: JobWorker;
}

export async function createDaemonContext(
  configOverrides: Partial<BaaConfig> = {},
): Promise<DaemonContext> {
  const config = loadConfig(configOverrides);
  const { db, migrationsApplied } = bootstrapDataLayer(config);
  const repos = createRepos(db);

  const session = new CdpAttachProvider();
  const stubUi = new StubUiDriver();
  const noopUi = new NoopUiDriver();
  const browser = createBrowserTools(session);

  const resolveUi = async () => {
    const mode =
      (await repos.settings.get("ui_driver_mode")) ??
      process.env.BAA_UI_DRIVER ??
      "stub";
    return createUiTools(mode === "noop" ? noopUi : stubUi);
  };

  await seedDefaults(repos);

  const resolveLlm = async () => {
    const cfg = resolveGeneratorConfig({
      baseUrl: await repos.settings.get("generator_base_url"),
      apiKey: await repos.settings.get("generator_api_key"),
      model: await repos.settings.get("generator_model"),
    });
    return createOpenAICompatibleClient(cfg);
  };

  const llmProbe = await resolveLlm();
  if (llmProbe.configured) {
    console.log(
      `[baa] generator ready: model=${llmProbe.model} source=${llmProbe.source ?? "?"} base=${llmProbe.baseUrl}`,
    );
  } else {
    console.log(
      "[baa] generator not configured — set in Web 设置 or env (rule fallback on)",
    );
  }

  const pipelineDeps = {
    settings: repos.settings,
    cases: repos.cases,
    suites: repos.suites,
    jobs: repos.jobs,
    runs: repos.runs,
    browser,
    resolveUi,
    artifactsDir: config.artifactsDir,
  };

  const worker = createJobWorker(repos.jobs, pipelineDeps);

  const services = createAppServices({
    settings: repos.settings,
    cases: repos.cases,
    suites: repos.suites,
    jobs: repos.jobs,
    runs: repos.runs,
    browser,
    ui: await resolveUi(),
    artifactsDir: config.artifactsDir,
    worker,
    resolveLlm,
  });

  return {
    config,
    db,
    repos,
    services,
    migrationsApplied,
    session,
    worker,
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
  const uiMode = await repos.settings.get("ui_driver_mode");
  if (!uiMode) {
    await repos.settings.set(
      "ui_driver_mode",
      process.env.BAA_UI_DRIVER === "stub" ? "stub" : "noop",
    );
  }
}
