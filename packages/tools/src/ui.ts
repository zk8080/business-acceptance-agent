import type {
  AssertDomParams,
  AssertParams,
  InputParams,
  QueryParams,
  ScrollParams,
  UiDriver,
  UiStepExecMeta,
  WaitParams,
} from "@baa/ports";

export interface UiTools {
  act(instruction: string): Promise<void>;
  input(params: InputParams): Promise<void>;
  assert(params: AssertParams): Promise<void>;
  assertDom(params: AssertDomParams): Promise<void>;
  query(params: QueryParams): Promise<string | null>;
  wait(params: WaitParams): Promise<void>;
  scroll(params: ScrollParams): Promise<void>;
  screenshot(label?: string): Promise<string | null>;
  /** Flush driver resources / reports after a suite. */
  finalize(): Promise<string | null>;
  getReportPath(): string | null;
  /** Resolved driver mode label for logs / workbench. */
  readonly driverMode: string;
  getLastExec?(): UiStepExecMeta | null;
}

export function createUiTools(
  driver: UiDriver,
  meta: { driverMode: string } = { driverMode: "unknown" },
): UiTools {
  return {
    driverMode: meta.driverMode,
    act: (instruction) => driver.act(instruction),
    input: (params) => driver.input(params),
    assert: (params) => driver.assert(params),
    assertDom: (params) => driver.assertDom(params),
    query: (params) => driver.query(params),
    wait: (params) => driver.wait(params),
    scroll: (params) => driver.scroll(params),
    screenshot: (label) => driver.screenshot(label),
    finalize: async () => {
      if (driver.finalize) return driver.finalize();
      return driver.getReportPath?.() ?? null;
    },
    getReportPath: () => driver.getReportPath?.() ?? null,
    getLastExec: () => driver.getLastExec?.() ?? null,
  };
}
