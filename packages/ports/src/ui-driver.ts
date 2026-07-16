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

export interface UiDriver {
  act(instruction: string): Promise<void>;
  input(params: InputParams): Promise<void>;
  assert(params: AssertParams): Promise<void>;
  query(params: QueryParams): Promise<string | null>;
  wait(params: WaitParams): Promise<void>;
  screenshot(label?: string): Promise<string | null>;
}
