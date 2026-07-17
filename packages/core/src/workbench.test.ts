import { describe, expect, it } from "vitest";
import { reasonV1 } from "./workbench.js";

describe("reasonV1", () => {
  it("builds step-level reason", () => {
    const r = reasonV1("登录", "timeout", {
      position: 1,
      stepType: "assert",
      payload: { assert: "页面显示成功" },
    });
    expect(r).toContain("步骤 2");
    expect(r).toContain("assert");
    expect(r).toContain("页面显示成功");
  });

  it("falls back to case error", () => {
    const r = reasonV1("登录", "boom");
    expect(r).toContain("登录");
    expect(r).toContain("boom");
  });

  it("returns null when no error", () => {
    expect(reasonV1("x", null)).toBeNull();
  });

  it("uses screenshot-oriented wording when evidence exists", () => {
    const r = reasonV1(
      "登录",
      "not found",
      { position: 0, stepType: "act", payload: { act: "点登录" } },
      { hasEvidence: true },
    );
    expect(r).toContain("根据失败时截图");
    expect(r).toContain("点登录");
  });
});
