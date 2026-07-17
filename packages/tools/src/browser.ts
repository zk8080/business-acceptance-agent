import type {
  PageInfo,
  SelectPageCriteria,
  SelectPageOptions,
  SessionProvider,
  SessionStatusResult,
} from "@baa/ports";

export interface BrowserTools {
  attach(cdpUrl: string): Promise<void>;
  listPages(): Promise<PageInfo[]>;
  selectPage(
    criteria: SelectPageCriteria,
    options?: SelectPageOptions,
  ): Promise<PageInfo>;
  status(): Promise<SessionStatusResult>;
  detach(): Promise<void>;
}

export function createBrowserTools(session: SessionProvider): BrowserTools {
  return {
    attach: (cdpUrl) => session.attach(cdpUrl),
    listPages: () => session.listPages(),
    selectPage: (criteria, options) => session.selectPage(criteria, options),
    status: () => session.status(),
    detach: () => session.detach(),
  };
}
