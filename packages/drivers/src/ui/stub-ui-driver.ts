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

const STUB_EXEC: UiStepExecMeta = {
  backend: "midscene",
  modelCalls: 0,
  strategy: "stub",
};

/**
 * Scaffold UiDriver — real Midscene implementation lands in a later slice.
 */
export class StubUiDriver implements UiDriver {
  private lastExec: UiStepExecMeta | null = null;

  getLastExec(): UiStepExecMeta | null {
    return this.lastExec;
  }

  async act(_instruction: string): Promise<void> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async input(_params: InputParams): Promise<void> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async assert(_params: AssertParams): Promise<void> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async assertDom(_params: AssertDomParams): Promise<void> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async query(_params: QueryParams): Promise<string | null> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async wait(params: WaitParams): Promise<void> {
    const exec: UiStepExecMeta = params.for
      ? { ...STUB_EXEC }
      : { backend: "playwright", modelCalls: 0 };
    try {
      const ms = params.ms ?? 0;
      if (ms > 0) {
        await new Promise((r) => setTimeout(r, Math.min(ms, 30_000)));
      }
    } finally {
      this.lastExec = exec;
    }
  }

  async scroll(_params: ScrollParams): Promise<void> {
    const exec = { ...STUB_EXEC };
    try {
      throw new Error("UiDriver not implemented: Midscene wiring pending");
    } finally {
      this.lastExec = exec;
    }
  }

  async screenshot(_label?: string): Promise<string | null> {
    const prev = this.lastExec;
    try {
      return null;
    } finally {
      this.lastExec = prev;
    }
  }
}
