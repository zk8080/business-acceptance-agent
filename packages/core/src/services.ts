import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import type { SessionStatus, UpdateSettings } from "@baa/schema";
import { sessionReady } from "@baa/skills";
import type { BrowserTools } from "@baa/tools";
import { DomainError } from "./errors.js";
import { ErrorCode } from "@baa/schema";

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
  getSettingsPublic(): Promise<Record<string, string | boolean | object | null>>;
  updateSettings(input: UpdateSettings): Promise<Record<string, string | boolean | object | null>>;
}

async function readBusinessPage(settings: SettingsRepo): Promise<{
  urlIncludes?: string[];
  titleIncludes?: string[];
}> {
  const businessRaw = await settings.get("business_page");
  if (!businessRaw) return {};
  try {
    return JSON.parse(businessRaw) as {
      urlIncludes?: string[];
      titleIncludes?: string[];
    };
  } catch {
    return {};
  }
}

export function createAppServices(ctx: AppContext): AppServices {
  return {
    async getSessionStatus() {
      const cdpUrl =
        (await ctx.settings.get("cdp_url")) ?? "http://127.0.0.1:9222";
      const { urlIncludes, titleIncludes } = await readBusinessPage(
        ctx.settings,
      );

      const result = await sessionReady(ctx.browser, {
        cdpUrl,
        urlIncludes,
        titleIncludes,
      });

      return {
        ready: result.ok,
        connected: result.status.connected,
        cdpUrl: result.status.cdpUrl ?? cdpUrl,
        url: result.status.url,
        title: result.status.title,
        reason: result.status.reason,
        pages: result.status.pages,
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
      let business_page: object | null = null;
      if (all.business_page) {
        try {
          business_page = JSON.parse(all.business_page) as object;
        } catch {
          business_page = { raw: all.business_page };
        }
      }
      return {
        cdp_url: all.cdp_url ?? null,
        business_page,
        on_case_fail_default: all.on_case_fail_default ?? "continue",
        midscene_configured: all.midscene_configured === "true",
        jira_configured: all.jira_configured === "true",
        generator_configured: all.generator_configured === "true",
      };
    },

    async updateSettings(input) {
      if (
        input.cdp_url === undefined &&
        input.business_page === undefined &&
        input.on_case_fail_default === undefined
      ) {
        throw new DomainError(
          ErrorCode.VALIDATION_FAILED,
          "No settings fields to update",
          400,
        );
      }
      if (input.cdp_url !== undefined) {
        await ctx.settings.set("cdp_url", input.cdp_url.trim());
      }
      if (input.business_page !== undefined) {
        await ctx.settings.set(
          "business_page",
          JSON.stringify({
            urlIncludes: input.business_page.urlIncludes ?? [],
            titleIncludes: input.business_page.titleIncludes ?? [],
          }),
        );
      }
      if (input.on_case_fail_default !== undefined) {
        await ctx.settings.set(
          "on_case_fail_default",
          input.on_case_fail_default,
        );
      }
      return this.getSettingsPublic();
    },
  };
}
