export class ExecuteAborted extends Error {
  readonly code = "EXECUTE_ABORTED";
  constructor(message = "用户中止") {
    super(message);
    this.name = "ExecuteAborted";
  }
}

export function isExecuteAborted(err: unknown): err is ExecuteAborted {
  return (
    err instanceof ExecuteAborted ||
    (err instanceof Error &&
      (err.name === "ExecuteAborted" ||
        (err as { code?: string }).code === "EXECUTE_ABORTED"))
  );
}

export const ErrorCode = {
  SESSION_NOT_READY: "SESSION_NOT_READY",
  EXECUTE_BUSY: "EXECUTE_BUSY",
  EXECUTE_ABORTED: "EXECUTE_ABORTED",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  GENERATOR_NOT_CONFIGURED: "GENERATOR_NOT_CONFIGURED",
  GENERATOR_FAILED: "GENERATOR_FAILED",
  MIDSCENE_NOT_CONFIGURED: "MIDSCENE_NOT_CONFIGURED",
  MIDSCENE_FAILED: "MIDSCENE_FAILED",
  INTERNAL: "INTERNAL",
  DAEMON_UNAVAILABLE: "DAEMON_UNAVAILABLE",
  /** Jira baseUrl/username/token incomplete */
  JIRA_NOT_CONFIGURED: "JIRA_NOT_CONFIGURED",
  /** 401/403 from Jira */
  JIRA_AUTH_FAILED: "JIRA_AUTH_FAILED",
  JIRA_ISSUE_NOT_FOUND: "JIRA_ISSUE_NOT_FOUND",
  JIRA_WRONG_ISSUE_TYPE: "JIRA_WRONG_ISSUE_TYPE",
  /** No executable steps after normalize */
  JIRA_STEPS_EMPTY: "JIRA_STEPS_EMPTY",
  JIRA_INVALID_ISSUE: "JIRA_INVALID_ISSUE",
  JIRA_NETWORK_ERROR: "JIRA_NETWORK_ERROR",
  JIRA_UPSTREAM_ERROR: "JIRA_UPSTREAM_ERROR",
  /** Wall-clock budget exceeded for remaining keys */
  JIRA_IMPORT_CANCELLED: "JIRA_IMPORT_CANCELLED",
  COMPILE_TIMEOUT: "COMPILE_TIMEOUT",
  COMPILE_FAILED: "COMPILE_FAILED",
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];
