import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import type { SessionStatus } from "@baa/schema";
import { sessionReady } from "@baa/skills";
import type { BrowserTools } from "@baa/tools";

export interface AppContext {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
  browser: BrowserTools;
}

export interface AppServices {
  getSessionStatus(): Promise<SessionStatus>;
  listCases(): Promise<
    {
      id: string;
      slug: string;
      name: string;
      status: string;
      updatedAt: string;
    }[]
  >;
  listSuites(): Promise<
    {
      id: string;
      slug: string;
      name: string;
      onCaseFail: string;
      caseIds: string[];
      updatedAt: string;
    }[]
  >;
  listRuns(limit?: number): Promise<
    {
      id: string;
      status: string;
      targetType: string;
      targetId: string;
      startedAt: string;
      finishedAt: string | null;
    }[]
  >;
  getSettingsPublic(): Promise<Record<string, string | boolean | null>>;
}

export function createAppServices(ctx: AppContext): AppServices {
  return {
    async getSessionStatus() {
      const cdpUrl =
        (await ctx.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
      const businessRaw = await ctx.settings.get("business_page");
      let urlIncludes: string[] | undefined;
      let titleIncludes: string[] | undefined;
      if (businessRaw) {
        try {
          const parsed = JSON.parse(businessRaw) as {
            urlIncludes?: string[];
            titleIncludes?: string[];
          };
          urlIncludes = parsed.urlIncludes;
          titleIncludes = parsed.titleIncludes;
        } catch {
          /* ignore invalid settings json */
        }
      }

      const result = await sessionReady(ctx.browser, {
        cdpUrl,
        urlIncludes,
        titleIncludes,
      });

      return {
        ready: result.ok,
        cdpUrl: result.status.cdpUrl ?? cdpUrl,
        url: result.status.url,
        title: result.status.title,
        reason: result.status.reason,
      };
    },

    async listCases() {
      const rows = await ctx.cases.list({ status: undefined });
      return rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        status: c.status,
        updatedAt: c.updatedAt,
      }));
    },

    async listSuites() {
      const rows = await ctx.suites.list();
      return rows.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        onCaseFail: s.onCaseFail,
        caseIds: s.caseIds,
        updatedAt: s.updatedAt,
      }));
    },

    async listRuns(limit = 20) {
      const rows = await ctx.runs.list({ limit });
      return rows.map((r) => ({
        id: r.id,
        status: r.status,
        targetType: r.targetType,
        targetId: r.targetId,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
      }));
    },

    async getSettingsPublic() {
      const all = await ctx.settings.getAll();
      return {
        cdp_url: all.cdp_url ?? null,
        business_page: all.business_page ?? null,
        on_case_fail_default: all.on_case_fail_default ?? "continue",
        midscene_configured: all.midscene_configured === "true",
        jira_configured: all.jira_configured === "true",
        generator_configured: all.generator_configured === "true",
      };
    },
  };
}
