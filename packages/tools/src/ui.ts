import type {
  AssertParams,
  InputParams,
  QueryParams,
  UiDriver,
  WaitParams,
} from "@baa/ports";

export interface UiTools {
  act(instruction: string): Promise<void>;
  input(params: InputParams): Promise<void>;
  assert(params: AssertParams): Promise<void>;
  query(params: QueryParams): Promise<string | null>;
  wait(params: WaitParams): Promise<void>;
  screenshot(label?: string): Promise<string | null>;
}

export function createUiTools(driver: UiDriver): UiTools {
  return {
    act: (instruction) => driver.act(instruction),
    input: (params) => driver.input(params),
    assert: (params) => driver.assert(params),
    query: (params) => driver.query(params),
    wait: (params) => driver.wait(params),
    screenshot: (label) => driver.screenshot(label),
  };
}
