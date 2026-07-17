/** Avoid index signature fighting required props — use intersection */
export type JiraIssueFields = {
  summary: string;
  issuetype: { name: string; id?: string };
  description?: unknown;
} & Record<string, unknown>;

export interface JiraIssue {
  key: string;
  id: string;
  fields: JiraIssueFields;
}

/** SynapseRT public steps API item */
export interface SynapseTestStep {
  ID?: number | string;
  tcId?: number | string;
  step?: string;
  expectedResult?: string | null;
  sequenceNumber?: number;
}

export interface JiraRestClient {
  getMyself(): Promise<{ name?: string; displayName?: string }>;
  getIssue(key: string, fields?: string[]): Promise<JiraIssue>;
  getTestCaseSteps(key: string): Promise<SynapseTestStep[]>;
}

export type CasePriority = "p0" | "p1" | "p2";

export interface JiraNormalizedCase {
  key: string;
  name: string;
  browseUrl: string;
  priority: CasePriority;
  groupKey: string | null;
  summary: string | null;
  preconditions: string[];
  steps: { action: string; expected: string }[];
  warnings: string[];
  mappingSource: "synapse_steps" | "llm_fallback" | "rules_fallback";
}

export class JiraHttpError extends Error {
  readonly status: number;
  readonly code:
    | "JIRA_AUTH_FAILED"
    | "JIRA_ISSUE_NOT_FOUND"
    | "JIRA_NETWORK_ERROR"
    | "JIRA_UPSTREAM_ERROR"
    | "JIRA_IMPORT_CANCELLED";

  constructor(
    code: JiraHttpError["code"],
    message: string,
    status: number,
  ) {
    super(message);
    this.name = "JiraHttpError";
    this.code = code;
    this.status = status;
  }
}
