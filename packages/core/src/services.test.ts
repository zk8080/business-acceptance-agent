import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import type { BrowserTools, UiTools } from "@baa/tools";
import { DomainError } from "./errors.js";
import { createAppServices, type AppContext } from "./services.js";

function memorySettings(init: Record<string, string> = {}): SettingsRepo {
  const map = new Map(Object.entries(init));
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async getMany(keys) {
      return Object.fromEntries(keys.map((k) => [k, map.get(k) ?? null]));
    },
    async getAll() {
      return Object.fromEntries(map);
    },
  };
}

function unusedRepos(): {
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
} {
  const boom = async () => {
    throw new Error("unused");
  };
  return {
    cases: {
      get: async () => null,
      getBySlug: async () => null,
      getBySourceRef: async () => null,
      list: async () => [],
      create: boom as CaseRepo["create"],
      update: boom as CaseRepo["update"],
      softDelete: async () => {},
      restore: boom as CaseRepo["restore"],
    },
    suites: {
      get: async () => null,
      getBySlug: async () => null,
      list: async () => [],
      create: boom as SuiteRepo["create"],
      update: boom as SuiteRepo["update"],
      setCases: boom as SuiteRepo["setCases"],
      softDelete: async () => {},
    },
    jobs: {
      get: async () => null,
      create: boom as JobRepo["create"],
      list: async () => [],
      findActiveExecute: async () => null,
      transition: async () => null,
    },
    runs: {
      create: boom as RunRepo["create"],
      get: async () => null,
      list: async () => [],
      update: boom as RunRepo["update"],
      createRunCase: boom as RunRepo["createRunCase"],
      updateRunCase: boom as RunRepo["updateRunCase"],
      listRunCases: async () => [],
      createRunStep: boom as RunRepo["createRunStep"],
      updateRunStep: boom as RunRepo["updateRunStep"],
      listRunSteps: async () => [],
      listCaseHistory: async () => [],
      abortRunning: async () => 0,
    },
  };
}

function makeServices(settings: SettingsRepo) {
  const browser = {
    attach: async () => {},
    listPages: async () => [],
    selectPage: async () => ({ index: 0, url: "", title: "" }),
    status: async () => ({ ready: false }),
    detach: async () => {},
  } satisfies BrowserTools;
  const ui = {
    driverMode: "mock",
    act: async () => {},
    input: async () => {},
    assert: async () => {},
    assertDom: async () => {},
    query: async () => null,
    wait: async () => {},
    scroll: async () => {},
    screenshot: async () => null,
    finalize: async () => null,
    getReportPath: () => null,
  } satisfies UiTools;
  const ctx: AppContext = {
    settings,
    ...unusedRepos(),
    browser,
    ui,
    artifactsDir: "/tmp",
    worker: { kick() {}, start() {}, stop() {} },
    resolveLlm: async () => ({
      configured: false,
      model: null,
      complete: async () => "",
    }),
  };
  return createAppServices(ctx);
}

describe("ui_exec_policy settings", () => {
  const prev = process.env.BAA_UI_EXEC_POLICY;

  beforeEach(() => {
    delete process.env.BAA_UI_EXEC_POLICY;
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.BAA_UI_EXEC_POLICY;
    else process.env.BAA_UI_EXEC_POLICY = prev;
  });

  it("GET with no key is unset follow-default", async () => {
    const svc = makeServices(memorySettings());
    const pub = await svc.getSettingsPublic();
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy_stored).toBe("");
    expect(pub.ui_exec_policy).toBe("midscene_only");
  });

  it("PUT playwright_first stores and reports the explicit policy", async () => {
    const svc = makeServices(memorySettings());
    const pub = await svc.updateSettings({ ui_exec_policy: "playwright_first" });
    expect(pub.ui_exec_policy_set).toBe(true);
    expect(pub.ui_exec_policy_stored).toBe("playwright_first");
    expect(pub.ui_exec_policy).toBe("playwright_first");
  });

  it("PUT empty string unsets and follows STAGE_DEFAULT", async () => {
    const settings = memorySettings({ ui_exec_policy: "playwright_first" });
    const svc = makeServices(settings);
    const pub = await svc.updateSettings({ ui_exec_policy: "" });
    expect(await settings.get("ui_exec_policy")).toBe("");
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy_stored).toBe("");
    expect(pub.ui_exec_policy).toBe("midscene_only");
  });

  it("PUT clear_ui_exec_policy unsets a stored policy", async () => {
    const settings = memorySettings({ ui_exec_policy: "playwright_first" });
    const svc = makeServices(settings);
    const pub = await svc.updateSettings({ clear_ui_exec_policy: true });
    expect(await settings.get("ui_exec_policy")).toBe("");
    expect(pub.ui_exec_policy_set).toBe(false);
    expect(pub.ui_exec_policy).toBe("midscene_only");
  });

  it("hasAny is true when only ui_exec_policy or only clear is sent", async () => {
    const svc = makeServices(memorySettings());
    await expect(
      svc.updateSettings({ ui_exec_policy: "midscene_only" }),
    ).resolves.toMatchObject({ ui_exec_policy_stored: "midscene_only" });
    await expect(
      svc.updateSettings({ clear_ui_exec_policy: true }),
    ).resolves.toMatchObject({ ui_exec_policy_set: false });
    await expect(svc.updateSettings({})).rejects.toBeInstanceOf(DomainError);
  });
});
