import { describe, expect, it } from "vitest";
import { formatExecCounts, NO_VL_REPORT, visualReport } from "./exec-display";

describe("visualReport", () => {
  it("keeps the Midscene HTML link", () => {
    expect(visualReport(true, "/api/runs/1/report", 0)).toEqual({
      kind: "link",
      href: "/api/runs/1/report",
      label: "打开 Midscene 报告",
    });
  });

  it("uses the exact VL sentence only when vlCalls === 0", () => {
    expect(visualReport(false, "/api/runs/1/report", 0)).toEqual({
      kind: "none",
      text: NO_VL_REPORT,
    });
    expect(visualReport(false, null, 0)).toEqual({
      kind: "none",
      text: NO_VL_REPORT,
    });
  });

  it("stays neutral when VL is unknown or > 0 and HTML is missing", () => {
    expect(visualReport(false, null, undefined)).toEqual({
      kind: "none",
      text: "本轮无报告文件",
    });
    expect(
      visualReport(false, "/api/runs/1/report", 3, { hideWhenUnknown: true }),
    ).toEqual({ kind: "hidden" });
    expect(
      visualReport(false, null, undefined, { missingLabel: "暂无报告" }),
    ).toEqual({ kind: "none", text: "暂无报告" });
  });
});

describe("formatExecCounts", () => {
  it("omits zero PW/混合 tokens", () => {
    expect(
      formatExecCounts(5, {
        playwright: 0,
        midscene: 5,
        playwright_then_midscene: 0,
      }),
    ).toBe("VL 5");
    expect(
      formatExecCounts(0, {
        playwright: 8,
        midscene: 0,
        playwright_then_midscene: 1,
      }),
    ).toBe("VL 0 · PW 8 · 混合 1");
    expect(formatExecCounts()).toBeNull();
  });
});
