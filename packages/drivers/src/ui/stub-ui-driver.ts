import type {
  AssertDomParams,
  AssertParams,
  InputParams,
  QueryParams,
  ScrollParams,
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

  async assertDom(_params: AssertDomParams): Promise<void> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async query(_params: QueryParams): Promise<string | null> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async wait(params: WaitParams): Promise<void> {
    const ms = params.ms ?? 0;
    if (ms > 0) {
      await new Promise((r) => setTimeout(r, Math.min(ms, 30_000)));
    }
  }

  async scroll(_params: ScrollParams): Promise<void> {
    throw new Error("UiDriver not implemented: Midscene wiring pending");
  }

  async screenshot(_label?: string): Promise<string | null> {
    return null;
  }
}
