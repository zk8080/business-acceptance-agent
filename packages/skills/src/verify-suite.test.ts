import { describe, expect, it } from "vitest";
import { ExecuteAborted } from "@baa/schema";
import type { UiTools } from "@baa/tools";
import { verifySuite } from "./verify-suite.js";

function mockUi(): UiTools {
  return {
    driverMode: "mock",
    async act() {},
    async input() {},
    async assert() {},
    async assertDom() {},
    async query() {
      return null;
    },
    async wait() {},
    async scroll() {},
    async screenshot() {
      return null;
    },
    async finalize() {
      return null;
    },
    getReportPath() {
      return null;
    },
  };
}

const YAML = `
id: t
name: t
steps:
  - act: "点击「保存」"
`;

describe("verifySuite abort", () => {
  it("marks the started case aborted and skips the rest", async () => {
    const cases = [
      { id: "a", slug: "a", name: "A", yamlBody: YAML },
      { id: "b", slug: "b", name: "B", yamlBody: YAML },
    ];
    let gates = 0;
    const onCase: string[] = [];
    const result = await verifySuite({
      ui: mockUi(),
      cases,
      onCaseFail: "continue",
      beforeStep: async () => {
        gates += 1;
        if (gates >= 2) throw new ExecuteAborted();
      },
      onCase: (e) => {
        onCase.push(`${e.caseSlug}:${e.status}`);
      },
    });
    expect(result.aborted).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.caseResults.map((c) => `${c.caseSlug}:${c.status}`)).toEqual([
      "a:aborted",
      "b:skipped",
    ]);
    expect(onCase).toEqual(["a:running", "a:aborted", "b:skipped"]);
  });

  it("skips a case that never started", async () => {
    const result = await verifySuite({
      ui: mockUi(),
      cases: [{ id: "a", slug: "a", name: "A", yamlBody: YAML }],
      onCaseFail: "continue",
      beforeStep: async () => {
        throw new ExecuteAborted();
      },
    });
    expect(result.aborted).toBe(true);
    expect(result.caseResults[0]?.status).toBe("skipped");
  });
});
