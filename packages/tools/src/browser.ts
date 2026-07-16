import type {
  PageInfo,
  SelectPageCriteria,
  SessionProvider,
  SessionStatusResult,
} from "@baa/ports";

export interface BrowserTools {
  attach(cdpUrl: string): Promise<void>;
  listPages(): Promise<PageInfo[]>;
  selectPage(criteria: SelectPageCriteria): Promise<PageInfo>;
  status(): Promise<SessionStatusResult>;
  detach(): Promise<void>;
}

export function createBrowserTools(session: SessionProvider): BrowserTools {
  return {
    attach: (cdpUrl) => session.attach(cdpUrl),
    listPages: () => session.listPages(),
    selectPage: (criteria) => session.selectPage(criteria),
    status: () => session.status(),
    detach: () => session.detach(),
  };
}
