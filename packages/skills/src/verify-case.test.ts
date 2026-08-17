import { describe, expect, it } from "vitest";
import type { UiTools } from "@baa/tools";
import { verifyCase } from "./verify-case.js";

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
});
