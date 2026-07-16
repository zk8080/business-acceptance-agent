import type {
  AssertParams,
  InputParams,
  QueryParams,
  UiDriver,
  WaitParams,
} from "@baa/ports";

/**
 * Scaffold UiDriver — real Midscene implementation lands in a later slice.
 */
export class StubUiDriver implements UiDriver {
  async act(_instruction: string): Promise<void> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async input(_params: InputParams): Promise<void> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async assert(_params: AssertParams): Promise<void> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async query(_params: QueryParams): Promise<string | null> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async wait(_params: WaitParams): Promise<void> {
    /* no-op for scaffold */
  }

  async screenshot(_label?: string): Promise<string | null> {
    return null;
  }
}
