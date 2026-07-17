export interface InputParams {
  target: string;
  text: string;
}

export interface AssertParams {
  instruction: string;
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
