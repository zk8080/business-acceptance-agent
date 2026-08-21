import { describe, expect, it } from "vitest";
import { createRunControl } from "./run-control.js";

describe("RunControl", () => {
  it("waitIfPaused returns immediately when not paused", async () => {
    const c = createRunControl(10);
    const t0 = Date.now();
    await c.waitIfPaused("j1");
    expect(Date.now() - t0).toBeLessThan(50);
  });

  it("waitIfPaused unblocks after resume", async () => {
    const c = createRunControl(20);
    c.pause("j1");
    const p = c.waitIfPaused("j1");
    expect(c.isPaused("j1")).toBe(true);
    setTimeout(() => c.resume("j1"), 40);
    await p;
    expect(c.isPaused("j1")).toBe(false);
  });

  it("abort unblocks pause and waitIfPaused throws", async () => {
    const c = createRunControl(15);
    c.pause("j1");
    const p = c.waitIfPaused("j1");
    c.abort("j1");
    expect(c.isPaused("j1")).toBe(false);
    expect(c.isAborted("j1")).toBe(true);
    await expect(p).rejects.toMatchObject({ name: "ExecuteAborted" });
  });

  it("waitIfPaused throws immediately after abort", async () => {
    const c = createRunControl(10);
    c.abort("j1");
    await expect(c.waitIfPaused("j1")).rejects.toMatchObject({
      name: "ExecuteAborted",
    });
  });
});
