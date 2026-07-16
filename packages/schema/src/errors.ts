export const ErrorCode = {
  SESSION_NOT_READY: "SESSION_NOT_READY",
  EXECUTE_BUSY: "EXECUTE_BUSY",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  INTERNAL: "INTERNAL",
  DAEMON_UNAVAILABLE: "DAEMON_UNAVAILABLE",
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];
