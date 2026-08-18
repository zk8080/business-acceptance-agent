import { describe, expect, it, vi } from "vitest";
import type { UiStepExecMeta } from "@baa/ports";
import type { UiTools } from "@baa/tools";
import { verifyCase, type VerifyCaseStepEvent } from "./verify-case.js";

function mockUi(): UiTools & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async act(instruction) {
      calls.push(`act:${instruction}`);
    },
    async input(params) {
      calls.push(`input:${params.target}`);
    },
    async assert(params) {
      calls.push(`assert:${params.instruction}`);
    },
    async assertDom(params) {
      calls.push(
        `assertDom:${(params.mustShow ?? []).join("+")}/${(params.mustHide ?? []).join("-")}`,
      );
    },
    async query(params) {
      calls.push(`query:${params.name}`);
      return "v1";
    },
    async wait(params) {
      calls.push(`wait:${params.ms ?? params.for ?? ""}`);
    },
    async scroll(params) {
      calls.push(
        `scroll:${params.target ?? ""}:${params.direction ?? "down"}`,
      );
    },
    async screenshot() {
      return null;
    },
    async finalize() {
      return null;
    },
    getReportPath() {
      return null;
    },
    driverMode: "mock",
  };
}

describe("verifyCase", () => {
  it("runs steps in order", async () => {
    const ui = mockUi();
    const result = await verifyCase({
      ui,
      yamlBody: `
id: t1
name: t
steps:
  - act: "A"
  - assert: "B"
  - wait:
      ms: 1
  - scroll:
      target: "弹窗表单"
      direction: down
  - assertDom:
      scope: 生成任务
      mustShow:
        - 项目
      mustHide:
        - 化合物
`,
    });
    expect(result.passed).toBe(true);
    expect(ui.calls).toEqual([
      "act:A",
      "assert:B",
      "wait:1",
      "scroll:弹窗表单:down",
      "assertDom:项目/化合物",
    ]);
  });

  it("stops on failure", async () => {
    const ui = mockUi();
    ui.assert = async () => {
      throw new Error("boom");
    };
    const result = await verifyCase({
      ui,
      yamlBody: `
id: t1
name: t
steps:
  - act: "A"
  - assert: "B"
  - act: "C"
`,
    });
    expect(result.passed).toBe(false);
    expect(result.failedAt).toBe(1);
    expect(ui.calls).toEqual(["act:A"]);
  });

  it("attaches exec on pass/fail only and does not read lastExec while running", async () => {
    let lastExec: UiStepExecMeta | null = null;
    const getLastExec = vi.fn(() => lastExec);
    const ui: UiTools = {
      ...mockUi(),
      async act() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiAct" };
      },
      async scroll() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiScroll" };
      },
      getLastExec,
    };
    const events: VerifyCaseStepEvent[] = [];
    const result = await verifyCase({
      ui,
      yamlBody: `
id: t1
name: t
steps:
  - act: "A"
  - scroll:
      target: "弹窗"
`,
      onStep: (event) => {
        events.push(event);
      },
    });
    expect(result.passed).toBe(true);
    const running = events.filter((e) => e.status === "running");
    const done = events.filter((e) => e.status !== "running");
    expect(running).toHaveLength(2);
    for (const ev of running) {
      expect(ev.exec).toBeUndefined();
    }
    expect(done).toHaveLength(2);
    expect(done[0]!.exec).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiAct",
    });
    expect(done[1]!.exec).toEqual({
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiScroll",
    });
    expect(getLastExec).toHaveBeenCalledTimes(2);
  });

  it("failed scroll keeps this-step exec, not previous act", async () => {
    let lastExec: UiStepExecMeta | null = {
      backend: "midscene",
      modelCalls: 1,
      strategy: "aiAct",
    };
    const ui: UiTools = {
      ...mockUi(),
      async act() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiAct" };
      },
      async scroll() {
        lastExec = { backend: "midscene", modelCalls: 1, strategy: "aiScroll" };
        throw new Error("vl scroll");
      },
      getLastExec: () => lastExec,
    };
    const events: VerifyCaseStepEvent[] = [];
    const result = await verifyCase({
      ui,
      yamlBody: `
id: t1
name: t
steps:
  - act: "A"
  - scroll:
      target: "弹窗"
`,
      onStep: (event) => {
        events.push(event);
      },
    });
    expect(result.passed).toBe(false);
    const failed = events.find((e) => e.status === "failed");
    expect(failed).toBeDefined();
    expect(failed!.exec).toBeDefined();
    expect(failed!.exec!.backend).toBe("midscene");
    expect(failed!.exec!.strategy).toContain("aiScroll");
    expect(failed!.exec!.strategy).not.toContain("aiAct");
  });

  it("calls beforeStep before each step", async () => {
    const ui = mockUi();
    const gates: number[] = [];
    await verifyCase({
      ui,
      yamlBody: `
id: t1
name: t
steps:
  - act: "A"
  - act: "B"
`,
      beforeStep: () => {
        gates.push(ui.calls.length);
      },
    });
    expect(gates).toEqual([0, 1]);
    expect(ui.calls).toEqual(["act:A", "act:B"]);
  });
});
