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
  cdpUrl?: string;
  url?: string;
  title?: string;
  reason?: string;
}

export interface SessionProvider {
  attach(cdpUrl: string): Promise<void>;
  listPages(): Promise<PageInfo[]>;
  selectPage(criteria: SelectPageCriteria): Promise<PageInfo>;
  status(): Promise<SessionStatusResult>;
  detach(): Promise<void>;
}
