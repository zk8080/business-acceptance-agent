export const DEFAULT_JIRA_FIELDS = {
  priority: "customfield_12851",
  suite: "customfield_12746",
  precondition: "customfield_12859",
} as const;

export const DEFAULT_TEST_ISSUE_TYPE_NAME = "测试用例";
export const DEFAULT_JIRA_TIMEOUT_MS = 30_000;

export interface JiraConfig {
  baseUrl: string;
  username: string;
  apiToken: string;
  timeoutMs: number;
  source: "settings" | "env" | "mixed";
  fields: {
    priority: string;
    suite: string;
    precondition: string;
  };
  testIssueTypeName: string;
  apiIssuePathPrefix: "/rest/api/2";
  synapseStepsPath: (key: string) => string;
}

function pick(
  stored: string | null | undefined,
  ...envKeys: string[]
): { value: string; from: "settings" | "env" | null } {
  const s = stored?.trim();
  if (s) return { value: s, from: "settings" };
  for (const k of envKeys) {
    const v = process.env[k]?.trim();
    if (v) return { value: v, from: "env" };
  }
  return { value: "", from: null };
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export function resolveJiraConfig(stored: {
  baseUrl?: string | null;
  username?: string | null;
  apiToken?: string | null;
  fieldPriority?: string | null;
  fieldSuite?: string | null;
  fieldPrecondition?: string | null;
  testIssueTypeName?: string | null;
  timeoutMs?: number | null;
}): JiraConfig | null {
  const base = pick(stored.baseUrl, "BAA_JIRA_URL", "JIRA_URL");
  const user = pick(stored.username, "BAA_JIRA_USERNAME", "JIRA_USERNAME");
  const token = pick(stored.apiToken, "BAA_JIRA_API_TOKEN", "JIRA_API_TOKEN");

  if (!base.value || !user.value || !token.value) {
    return null;
  }

  const sources = [base.from, user.from, token.from].filter(Boolean);
  const unique = new Set(sources);
  let source: JiraConfig["source"] = "mixed";
  if (unique.size === 1 && unique.has("settings")) source = "settings";
  else if (unique.size === 1 && unique.has("env")) source = "env";

  const fields = {
    priority:
      stored.fieldPriority?.trim() || DEFAULT_JIRA_FIELDS.priority,
    suite: stored.fieldSuite?.trim() || DEFAULT_JIRA_FIELDS.suite,
    precondition:
      stored.fieldPrecondition?.trim() || DEFAULT_JIRA_FIELDS.precondition,
  };

  const testIssueTypeName =
    stored.testIssueTypeName?.trim() || DEFAULT_TEST_ISSUE_TYPE_NAME;

  const timeoutMs =
    typeof stored.timeoutMs === "number" && stored.timeoutMs > 0
      ? stored.timeoutMs
      : DEFAULT_JIRA_TIMEOUT_MS;

  const baseUrl = stripTrailingSlash(base.value);

  return {
    baseUrl,
    username: user.value,
    apiToken: token.value,
    timeoutMs,
    source,
    fields,
    testIssueTypeName,
    apiIssuePathPrefix: "/rest/api/2",
    synapseStepsPath: (key: string) =>
      `/rest/synapse/latest/public/testCase/${encodeURIComponent(key)}/steps`,
  };
}

export function jiraBrowseUrl(baseUrl: string, key: string): string {
  return `${stripTrailingSlash(baseUrl)}/browse/${key}`;
}
