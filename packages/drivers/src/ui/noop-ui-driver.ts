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

const NOOP_EXEC: UiStepExecMeta = {
  backend: "playwright",
  modelCalls: 0,
  strategy: "noop",
};

/**
 * Development / pipeline driver: steps succeed without real UI.
 * Enable via settings ui_driver_mode=noop (not for production acceptance).
 */
export class NoopUiDriver implements UiDriver {
  readonly log: string[] = [];
  private lastExec: UiStepExecMeta | null = null;

  getLastExec(): UiStepExecMeta | null {
    return this.lastExec;
  }

  async act(instruction: string): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(`act:${instruction}`);
    } finally {
      this.lastExec = exec;
    }
  }

  async input(params: InputParams): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(`input:${params.target}=${params.text}`);
    } finally {
      this.lastExec = exec;
    }
  }

  async assert(params: AssertParams): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(`assert:${params.instruction}`);
    } finally {
      this.lastExec = exec;
    }
  }

  async assertDom(params: AssertDomParams): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(
        `assertDom:${params.scope ?? ""}:show=${(params.mustShow ?? []).join(",")}:hide=${(params.mustHide ?? []).join(",")}`,
      );
    } finally {
      this.lastExec = exec;
    }
  }

  async query(params: QueryParams): Promise<string | null> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(`query:${params.name}`);
      return `noop-${params.name}`;
    } finally {
      this.lastExec = exec;
    }
  }

  async wait(params: WaitParams): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      const ms = params.ms ?? 0;
      if (ms > 0) {
        await new Promise((r) => setTimeout(r, Math.min(ms, 5_000)));
      }
      this.log.push(`wait:${JSON.stringify(params)}`);
    } finally {
      this.lastExec = exec;
    }
  }

  async scroll(params: ScrollParams): Promise<void> {
    const exec = { ...NOOP_EXEC };
    try {
      this.log.push(
        `scroll:${params.target ?? ""}:${params.direction ?? "down"}:${params.until ?? ""}`,
      );
    } finally {
      this.lastExec = exec;
    }
  }

  async screenshot(label?: string): Promise<string | null> {
    const prev = this.lastExec;
    try {
      this.log.push(`screenshot:${label ?? ""}`);
      return null;
    } finally {
      this.lastExec = prev;
    }
  }
}
