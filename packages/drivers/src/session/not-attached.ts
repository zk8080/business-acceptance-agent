import type {
  PageInfo,
  SelectPageCriteria,
  SessionProvider,
  SessionStatusResult,
} from "@baa/ports";

/**
 * M1 scaffold: CDP attach not wired yet.
 * Composition root can swap in CdpAttachProvider later without changing skills.
 */
export class NotAttachedSessionProvider implements SessionProvider {
  private cdpUrl: string | undefined;

  async attach(cdpUrl: string): Promise<void> {
    this.cdpUrl = cdpUrl;
  }

  async listPages(): Promise<PageInfo[]> {
    return [];
  }

  async selectPage(_criteria: SelectPageCriteria): Promise<PageInfo> {
    throw new Error(
      "Session provider not implemented: CDP attach comes in the next slice",
    );
  }

  async status(): Promise<SessionStatusResult> {
    return {
      ready: false,
      cdpUrl: this.cdpUrl,
      reason:
        "CDP session provider is scaffold-only. Connect real CdpAttachProvider next.",
    };
  }

  async detach(): Promise<void> {
    this.cdpUrl = undefined;
  }
}
