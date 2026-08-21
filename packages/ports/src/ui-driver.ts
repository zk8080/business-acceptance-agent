export interface InputParams {
  target: string;
  text: string;
}

export interface AssertParams {
  instruction: string;
}

export interface AssertDomField {
  name: string;
  value?: string;
  disabled?: boolean;
  readonly?: boolean;
  /**
   * Form.Item validation state. true/false = has / does not have
   * `*-form-item-has-error` or `*-form-item-explain-error`. Copy is ignored.
   */
  error?: boolean;
  /**
   * Label required mark. true/false = has / does not have
   * `*-form-item-required` (antd/susar asterisk class). Copy is ignored.
   */
  required?: boolean;
}

/** DOM form-label visibility and field state (viewport-independent). */
export interface AssertDomParams {
  /** Scope hint: dialog title keywords, e.g. 生成任务 */
  scope?: string;
  mustShow?: string[];
  mustHide?: string[];
  fields?: AssertDomField[];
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
  /** Until this text/field is visible in the scroll container. Preferred over distance/scrollType. */
  until?: string;
}

export type UiExecBackend = "playwright" | "midscene" | "playwright_then_midscene";

export interface UiStepExecMeta {
  backend: UiExecBackend;
  /** Each aiAct/aiInput/aiAssert/aiWaitFor/aiScroll/aiLocate/aiString/aiClearInput counts as 1. */
  modelCalls: number;
  strategy?: string;
  fallbackReason?: string;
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
  /** Last completed (or thrown) public method's exec meta. Screenshot does not clobber. */
  getLastExec?(): UiStepExecMeta | null;
}
