import { ErrorCode } from "@baa/schema";
import type { BrowserTools } from "@baa/tools";
import type { SessionStatusResult } from "@baa/ports";

export interface SessionReadyInput {
  cdpUrl: string;
  urlIncludes?: string[];
  titleIncludes?: string[];
}

export interface SessionReadyResult {
  ok: boolean;
  status: SessionStatusResult;
  errorCode?: string;
}

/**
 * Playbook: attach → (optional select_page) → status.
 * Real select_page wiring activates once CDP provider is implemented.
 */
export async function sessionReady(
  browser: BrowserTools,
  input: SessionReadyInput,
): Promise<SessionReadyResult> {
  await browser.attach(input.cdpUrl);
  const status = await browser.status();
  if (!status.ready) {
    return {
      ok: false,
      status,
      errorCode: ErrorCode.SESSION_NOT_READY,
    };
  }
  return { ok: true, status };
}
