export interface PageInfo {
  index: number;
  url: string;
  title: string;
}

export interface SelectPageCriteria {
  urlIncludes?: string[];
  titleIncludes?: string[];
}

export interface SelectPageOptions {
  /**
   * Whether to call page.bringToFront().
   * Default false — status polling must not steal OS window focus.
   * Use true only for explicit connect / before execute.
   */
  bringToFront?: boolean;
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
  selectPage(
    criteria: SelectPageCriteria,
    options?: SelectPageOptions,
  ): Promise<PageInfo>;
  status(): Promise<SessionStatusResult>;
  detach(): Promise<void>;
}
