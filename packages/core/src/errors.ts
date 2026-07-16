import type { ErrorCodeValue } from "@baa/schema";

export class DomainError extends Error {
  readonly code: ErrorCodeValue;
  readonly httpStatus: number;

  constructor(code: ErrorCodeValue, message: string, httpStatus = 400) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}
