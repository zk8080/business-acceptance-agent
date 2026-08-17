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
 * Development / pipeline driver: steps succeed without real UI.
 * Enable via settings ui_driver_mode=noop (not for production acceptance).
 */
export class NoopUiDriver implements UiDriver {
  readonly log: string[] = [];

  async act(instruction: string): Promise<void> {
    this.log.push(`act:${instruction}`);
  }

  async input(params: InputParams): Promise<void> {
    this.log.push(`input:${params.target}=${params.text}`);
  }

  async assert(params: AssertParams): Promise<void> {
    this.log.push(`assert:${params.instruction}`);
  }

  async assertDom(params: AssertDomParams): Promise<void> {
    this.log.push(
      `assertDom:${params.scope ?? ""}:show=${(params.mustShow ?? []).join(",")}:hide=${(params.mustHide ?? []).join(",")}`,
    );
  }

  async query(params: QueryParams): Promise<string | null> {
    this.log.push(`query:${params.name}`);
    return `noop-${params.name}`;
  }

  async wait(params: WaitParams): Promise<void> {
    const ms = params.ms ?? 0;
    if (ms > 0) {
      await new Promise((r) => setTimeout(r, Math.min(ms, 5_000)));
    }
    this.log.push(`wait:${JSON.stringify(params)}`);
  }

  async scroll(params: ScrollParams): Promise<void> {
    this.log.push(
      `scroll:${params.target ?? ""}:${params.direction ?? "down"}:${params.until ?? ""}`,
    );
  }

  async screenshot(label?: string): Promise<string | null> {
    this.log.push(`screenshot:${label ?? ""}`);
    return null;
  }
}
