export interface InputParams {
  target: string;
  text: string;
}

export interface AssertParams {
  instruction: string;
}

/** DOM form-label visibility (viewport-independent). */
export interface AssertDomParams {
  /** Scope hint: dialog title keywords, e.g. 生成任务 */
  scope?: string;
  mustShow?: string[];
  mustHide?: string[];
}

export interface QueryParams {
  name: string;
  prompt: string;
  optional?: boolean;
}

export interface WaitParams {
  ms?: number;
  for?: string;
}

export interface ScrollParams {
  /** Scroll container (dialog / form); omit = page */
  target?: string;
  direction?: "up" | "down" | "left" | "right";
  scrollType?:
    | "singleAction"
    | "scrollToBottom"
    | "scrollToTop"
    | "scrollToRight"
    | "scrollToLeft";
  distance?: number;
  /** After scroll, wait until visible / true */
  until?: string;
}

export interface UiDriver {
  act(instruction: string): Promise<void>;
  input(params: InputParams): Promise<void>;
  assert(params: AssertParams): Promise<void>;
  assertDom(params: AssertDomParams): Promise<void>;
  query(params: QueryParams): Promise<string | null>;
  wait(params: WaitParams): Promise<void>;
  scroll(params: ScrollParams): Promise<void>;
  screenshot(label?: string): Promise<string | null>;
  /**
   * Optional: flush reports / release resources after a suite run.
   * Returns absolute path to a report file when available.
   */
  finalize?(): Promise<string | null>;
  /** Optional: path to Midscene (or other) HTML report if already known. */
  getReportPath?(): string | null;
}
