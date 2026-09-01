import path from "node:path";
import { loadConfig, type BaaConfig } from "@baa/config";
import {
  createAppServices,
  createJobWorker,
  createRunControl,
  type AppServices,
  type JobWorker,
} from "@baa/core";
import {
  bootstrapDataLayer,
  createRepos,
  newId,
  type AppRepos,
  type SqliteDb,
} from "@baa/data";
import {
  CdpAttachProvider,
  MidsceneUiDriver,
  NoopUiDriver,
  StubUiDriver,
  isMidsceneConfigured,
  launchChromeWithCdp,
  parseUiExecPolicy,
  probeMidsceneEndpoint,
  resolveMidsceneConfig,
  STAGE_DEFAULT,
} from "@baa/drivers";
import {
  createOpenAICompatibleClient,
  resolveGeneratorConfig,
} from "@baa/llm";
import {
  createJiraRestClient,
  resolveJiraConfig,
} from "@baa/sources";
import { createBrowserTools, createUiTools, type UiTools } from "@baa/tools";

export interface DaemonContext {
  config: BaaConfig;
  db: SqliteDb;
  repos: AppRepos;
  services: AppServices;
  migrationsApplied: string[];
  session: CdpAttachProvider;
  worker: JobWorker;
}

export interface ResolveUiOptions {
  runId?: string;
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

  const resolveUi = async (opts: ResolveUiOptions = {}): Promise<UiTools> => {
    const mode = (
      (await repos.settings.get("ui_driver_mode")) ??
      process.env.BAA_UI_DRIVER ??
      "midscene"
    )
      .trim()
      .toLowerCase();

    if (mode === "noop") {
      console.warn(
        "[baa] ui driver=noop — 调试干跑，结果不可用于验收",
      );
      return createUiTools(noopUi, { driverMode: "noop" });
    }

    if (mode === "stub") {
      console.log("[baa] ui driver=stub — act/assert 将明确失败");
      return createUiTools(stubUi, { driverMode: "stub" });
    }

    // Default / midscene path: require real Midscene config
    const stored = {
      baseUrl: await repos.settings.get("midscene_base_url"),
      apiKey: await repos.settings.get("midscene_api_key"),
      model: await repos.settings.get("midscene_model"),
      family: await repos.settings.get("midscene_model_family"),
    };
    const midCfg = resolveMidsceneConfig(stored);
    if (!midCfg) {
      throw new Error(
        "UI 执行需要 Midscene 模型配置（API Key + Model）。请在 Web「设置」填写 Midscene，或设置环境变量 MIDSCENE_MODEL_API_KEY + MIDSCENE_MODEL_NAME；调试干跑请显式将 ui_driver_mode 设为 noop。",
      );
    }

    const runId = opts.runId ?? "adhoc";
    const runDir = path.join(config.artifactsDir, "runs", runId, "midscene");
    const execPolicy = parseUiExecPolicy(
      await repos.settings.get("ui_exec_policy"),
      process.env,
      STAGE_DEFAULT,
    );
    const driver = new MidsceneUiDriver({
      getPage: () => session.getActivePage(),
      model: midCfg,
      runDir,
      reportFileName: `run-${runId}`,
      execPolicy,
    });

    console.log(`[baa] exec policy=${execPolicy}`);
    console.log(
      `[baa] ui driver=midscene model=${midCfg.model} family=${midCfg.family || "(unset)"} source=${midCfg.source} runDir=${runDir}`,
    );
    return createUiTools(driver, { driverMode: "midscene" });
  };

  await seedDefaults(repos);

  const resolveMidscene = async (overlay?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    family?: string;
  }) => {
    const cfg = resolveMidsceneConfig({
      baseUrl:
        overlay?.baseUrl?.trim() ||
        (await repos.settings.get("midscene_base_url")),
      apiKey:
        overlay?.apiKey?.trim() ||
        (await repos.settings.get("midscene_api_key")),
      model:
        overlay?.model?.trim() ||
        (await repos.settings.get("midscene_model")),
      family:
        overlay?.family?.trim() ||
        (await repos.settings.get("midscene_model_family")),
    });
    if (!cfg) {
      return {
        configured: false as const,
        model: null,
        family: null,
        source: null,
        complete: async () => {
          throw new Error("未配置 Midscene");
        },
      };
    }
    return {
      configured: true as const,
      model: cfg.model,
      family: cfg.family || null,
      source: cfg.source,
      complete: (opts?: { signal?: AbortSignal }) =>
        probeMidsceneEndpoint(cfg, opts),
    };
  };

  const resolveLlm = async (overlay?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  }) => {
    const cfg = resolveGeneratorConfig({
      baseUrl:
        overlay?.baseUrl?.trim() ||
        (await repos.settings.get("generator_base_url")),
      apiKey:
        overlay?.apiKey?.trim() ||
        (await repos.settings.get("generator_api_key")),
      model:
        overlay?.model?.trim() ||
        (await repos.settings.get("generator_model")),
    });
    return createOpenAICompatibleClient(cfg);
  };

  const resolveJiraConfigFn = async () =>
    resolveJiraConfig({
      baseUrl: await repos.settings.get("jira_base_url"),
      username: await repos.settings.get("jira_username"),
      apiToken: await repos.settings.get("jira_api_token"),
      fieldPriority: await repos.settings.get("jira_field_priority"),
      fieldSuite: await repos.settings.get("jira_field_suite"),
      fieldPrecondition: await repos.settings.get("jira_field_precondition"),
      testIssueTypeName: await repos.settings.get("jira_test_issue_type_name"),
    });

  const resolveJira = async () => {
    const cfg = await resolveJiraConfigFn();
    if (!cfg) return null;
    return createJiraRestClient(cfg);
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

  const midProbe = resolveMidsceneConfig({
    baseUrl: await repos.settings.get("midscene_base_url"),
    apiKey: await repos.settings.get("midscene_api_key"),
    model: await repos.settings.get("midscene_model"),
    family: await repos.settings.get("midscene_model_family"),
  });
  if (midProbe) {
    console.log(
      `[baa] midscene ready: model=${midProbe.model} family=${midProbe.family || "(unset)"} source=${midProbe.source}`,
    );
  } else {
    console.log(
      "[baa] midscene not configured — 真执行需在设置/环境变量中配置；未配置时 midscene 模式会失败（不会默默 noop）",
    );
  }

  const runControl = createRunControl();

  const pipelineDeps = {
    settings: repos.settings,
    cases: repos.cases,
    suites: repos.suites,
    jobs: repos.jobs,
    runs: repos.runs,
    browser,
    resolveUi,
    artifactsDir: config.artifactsDir,
    runControl,
  };

  const worker = createJobWorker(repos.jobs, pipelineDeps);

  const services = createAppServices({
    settings: repos.settings,
    cases: repos.cases,
    suites: repos.suites,
    jobs: repos.jobs,
    runs: repos.runs,
    browser,
    ui: await resolveUi().catch(() =>
      createUiTools(noopUi, { driverMode: "noop-unconfigured" }),
    ),
    artifactsDir: config.artifactsDir,
    worker,
    runControl,
    resolveLlm,
    resolveMidscene,
    resolveUi,
    resolveJira,
    resolveJiraConfig: resolveJiraConfigFn,
    launchChromeWithCdp: (cdpUrl) => launchChromeWithCdp({ cdpUrl }),
  });

  const jiraProbe = await resolveJiraConfigFn();
  if (jiraProbe) {
    console.log(
      `[baa] jira ready: base=${jiraProbe.baseUrl} source=${jiraProbe.source}`,
    );
  } else {
    console.log(
      "[baa] jira not configured — 导入需在设置/环境变量中配置 JIRA_*",
    );
  }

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
    // Prefer midscene when configured; otherwise still default to midscene
    // so missing config fails loudly instead of silent noop acceptance.
    const envMode = process.env.BAA_UI_DRIVER?.trim().toLowerCase();
    if (envMode === "noop" || envMode === "stub" || envMode === "midscene") {
      await repos.settings.set("ui_driver_mode", envMode);
    } else {
      const midOk = isMidsceneConfigured({
        baseUrl: await repos.settings.get("midscene_base_url"),
        apiKey: await repos.settings.get("midscene_api_key"),
        model: await repos.settings.get("midscene_model"),
        family: await repos.settings.get("midscene_model_family"),
      });
      await repos.settings.set(
        "ui_driver_mode",
        midOk ? "midscene" : "midscene",
      );
      if (!midOk) {
        console.log(
          "[baa] seeded ui_driver_mode=midscene（未配置模型时执行将提示配置，不会默默 noop）",
        );
      }
    }
  }

  // Phase 2 suite seeds (smoke / full)
  await seedWorkbenchSuites(repos);
}

async function seedWorkbenchSuites(repos: AppRepos): Promise<void> {
  const ensureSuite = async (slug: string, name: string) => {
    const existing = await repos.suites.getBySlug(slug);
    if (existing) return existing;
    return repos.suites.create({
      id: newId(),
      slug,
      name,
      onCaseFail: "continue",
      status: "active",
      caseIds: [],
    });
  };

  const smoke = await ensureSuite("smoke", "冒烟集");
  const full = await ensureSuite("full", "全量集");

  // Attach active cases to full suite when empty
  if (full.caseIds.length === 0) {
    const cases = await repos.cases.list({ status: "active" });
    if (cases.length > 0) {
      await repos.suites.setCases(
        full.id,
        cases.map((c) => c.id),
      );
    }
  }

  // Bind suite ids into settings if missing
  if (!(await repos.settings.get("smoke_suite_id"))) {
    await repos.settings.set("smoke_suite_id", smoke.id);
  }
  if (!(await repos.settings.get("full_suite_id"))) {
    await repos.settings.set("full_suite_id", full.id);
  }
  if (!(await repos.settings.get("app_display_name"))) {
    await repos.settings.set("app_display_name", "业务验收");
  }
}
