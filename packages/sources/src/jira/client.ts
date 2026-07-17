import type { JiraConfig } from "./config.js";
import { JiraHttpError, type JiraIssue, type JiraRestClient, type SynapseTestStep } from "./types.js";

function basicAuthHeader(username: string, apiToken: string): string {
  const token = Buffer.from(`${username}:${apiToken}`, "utf8").toString("base64");
  return `Basic ${token}`;
}

function mapHttpStatus(status: number, body: string): JiraHttpError {
  if (status === 401 || status === 403) {
    return new JiraHttpError(
      "JIRA_AUTH_FAILED",
      `Jira 鉴权失败 (${status})`,
      status,
    );
  }
  if (status === 404) {
    return new JiraHttpError(
      "JIRA_ISSUE_NOT_FOUND",
      `Jira issue 不存在 (${status})`,
      status,
    );
  }
  if (status >= 500) {
    return new JiraHttpError(
      "JIRA_UPSTREAM_ERROR",
      `Jira 上游错误 (${status}): ${body.slice(0, 200)}`,
      status,
    );
  }
  return new JiraHttpError(
    "JIRA_UPSTREAM_ERROR",
    `Jira 请求失败 (${status}): ${body.slice(0, 200)}`,
    status,
  );
}

export function createJiraRestClient(
  config: JiraConfig,
  fetchImpl: typeof fetch = fetch,
  outerSignal?: AbortSignal,
): JiraRestClient {
  const auth = basicAuthHeader(config.username, config.apiToken);

  async function request<T>(
    path: string,
    init?: RequestInit,
  ): Promise<T> {
    const ctrl = new AbortController();
    const onOuterAbort = () => ctrl.abort();
    if (outerSignal) {
      if (outerSignal.aborted) {
        throw new JiraHttpError(
          "JIRA_IMPORT_CANCELLED",
          "导入已取消或超时",
          0,
        );
      }
      outerSignal.addEventListener("abort", onOuterAbort, { once: true });
    }
    const timer = setTimeout(() => ctrl.abort(), config.timeoutMs);
    try {
      const url = `${config.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
      const res = await fetchImpl(url, {
        ...init,
        headers: {
          Accept: "application/json",
          Authorization: auth,
          ...(init?.headers ?? {}),
        },
        signal: ctrl.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        throw mapHttpStatus(res.status, text);
      }
      if (!text) return undefined as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new JiraHttpError(
          "JIRA_UPSTREAM_ERROR",
          "Jira 返回非 JSON",
          res.status,
        );
      }
    } catch (err) {
      if (err instanceof JiraHttpError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        if (outerSignal?.aborted) {
          throw new JiraHttpError(
            "JIRA_IMPORT_CANCELLED",
            "导入已取消或超时",
            0,
          );
        }
        throw new JiraHttpError(
          "JIRA_NETWORK_ERROR",
          `Jira 请求超时 (${config.timeoutMs}ms)`,
          0,
        );
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new JiraHttpError(
        "JIRA_NETWORK_ERROR",
        `Jira 网络错误: ${message}`,
        0,
      );
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener("abort", onOuterAbort);
    }
  }

  return {
    async getMyself() {
      return request<{ name?: string; displayName?: string }>(
        `${config.apiIssuePathPrefix}/myself`,
      );
    },

    async getIssue(key, fields) {
      const fieldList =
        fields?.join(",") ??
        [
          "summary",
          "issuetype",
          "description",
          config.fields.priority,
          config.fields.suite,
          config.fields.precondition,
        ].join(",");
      const path = `${config.apiIssuePathPrefix}/issue/${encodeURIComponent(key)}?fields=${encodeURIComponent(fieldList)}`;
      const raw = await request<{
        key: string;
        id: string;
        fields: Record<string, unknown>;
      }>(path);
      return {
        key: raw.key,
        id: raw.id,
        fields: {
          summary: String(raw.fields?.summary ?? ""),
          issuetype: (raw.fields?.issuetype as { name: string }) ?? {
            name: "",
          },
          description: raw.fields?.description,
          ...raw.fields,
        },
      } satisfies JiraIssue;
    },

    async getTestCaseSteps(key) {
      const path = config.synapseStepsPath(key);
      const raw = await request<unknown>(path);
      if (!raw) return [];
      if (Array.isArray(raw)) return raw as SynapseTestStep[];
      // Some versions wrap in { steps: [...] }
      if (
        typeof raw === "object" &&
        raw !== null &&
        Array.isArray((raw as { steps?: unknown }).steps)
      ) {
        return (raw as { steps: SynapseTestStep[] }).steps;
      }
      return [];
    },
  };
}
