import { ErrorCode } from "@baa/schema";
import type { BrowserTools } from "@baa/tools";
import type { SessionStatusResult } from "@baa/ports";

export interface SessionReadyInput {
  cdpUrl: string;
  urlIncludes?: string[];
  titleIncludes?: string[];
  /**
   * Bring the matched tab/window to front.
   * Default false for status polling; true for execute / explicit connect.
   */
  bringToFront?: boolean;
}

export interface SessionReadyResult {
  ok: boolean;
  status: SessionStatusResult;
  errorCode?: string;
}

function hasCriteria(input: SessionReadyInput): boolean {
  const urls = (input.urlIncludes ?? []).filter((s) => s.trim());
  const titles = (input.titleIncludes ?? []).filter((s) => s.trim());
  return urls.length > 0 || titles.length > 0;
}

/**
 * Playbook: attach → select_page (when criteria present) → status.
 * Does not steal window focus unless bringToFront is true.
 */
export async function sessionReady(
  browser: BrowserTools,
  input: SessionReadyInput,
): Promise<SessionReadyResult> {
  try {
    await browser.attach(input.cdpUrl);

    if (hasCriteria(input)) {
      try {
        await browser.selectPage(
          {
            urlIncludes: input.urlIncludes,
            titleIncludes: input.titleIncludes,
          },
          { bringToFront: Boolean(input.bringToFront) },
        );
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        let pages: SessionStatusResult["pages"];
        try {
          pages = await browser.listPages();
        } catch {
          pages = undefined;
        }
        return {
          ok: false,
          errorCode: ErrorCode.SESSION_NOT_READY,
          status: {
            ready: false,
            connected: true,
            cdpUrl: input.cdpUrl,
            reason,
            pages,
          },
        };
      }
    }

    const status = await browser.status();
    if (!status.ready) {
      return {
        ok: false,
        status,
        errorCode: ErrorCode.SESSION_NOT_READY,
      };
    }
    return { ok: true, status };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      errorCode: ErrorCode.SESSION_NOT_READY,
      status: {
        ready: false,
        connected: false,
        cdpUrl: input.cdpUrl,
        reason,
      },
    };
  }
}
