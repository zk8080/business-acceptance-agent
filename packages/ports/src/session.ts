export interface PageInfo {
  index: number;
  url: string;
  title: string;
}

export interface SelectPageCriteria {
  urlIncludes?: string[];
  titleIncludes?: string[];
}

export interface SessionStatusResult {
  ready: boolean;
  /** CDP connection established (may still be not ready for business page). */
  connected?: boolean;
  cdpUrl?: string;
  url?: string;
  title?: string;
  reason?: string;
  pages?: PageInfo[];
}

export interface SessionProvider {
  attach(cdpUrl: string): Promise<void>;
  listPages(): Promise<PageInfo[]>;
  selectPage(criteria: SelectPageCriteria): Promise<PageInfo>;
  status(): Promise<SessionStatusResult>;
  detach(): Promise<void>;
}
