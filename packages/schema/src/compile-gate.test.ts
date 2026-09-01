import { describe, expect, it } from "vitest";
import { compileGate } from "./compile-gate.js";

describe("compileGate", () => {
  it("marks exact dropdown green without a policy argument", () => {
    const g = compileGate({
      key: "1",
      kind: "step",
      action: "将「化合物」选择为「A1」和「A10」",
      expected: "",
    });
    expect(g.ok).toBe(true);
    expect(g.preview.backend).toBe("playwright");
    expect(g.vetoReason).toBeUndefined();
  });

  it("vetoes range field written as a single date, including 分发时间 alias", () => {
    const full = compileGate({
      key: "1",
      kind: "step",
      action: "将「个例任务分发时间」填 2026-07-01",
      expected: "",
    });
    expect(full.ok).toBe(false);
    expect(full.vetoReason).toBe("range_as_single");

    const alias = compileGate({
      key: "1",
      kind: "step",
      action: "将「分发时间」填 2026-07-01",
      expected: "",
    });
    expect(alias.ok).toBe(false);
    expect(alias.vetoReason).toBe("range_as_single");
  });

  it("accepts DateTime YYYY-MM-DD HH:mm:ss", () => {
    const g = compileGate({
      key: "1",
      kind: "step",
      action: "将「开始时间」填 2026-08-24 10:00:00",
      expected: "",
    });
    expect(g.ok).toBe(true);
    expect(g.preview.backend).toBe("playwright");
    expect(g.vetoReason).toBeUndefined();
  });

  it("vetoes time-only / week-month fill sentences", () => {
    const g = compileGate({
      key: "1",
      kind: "step",
      action: "将「开始时间」填 10:00:00",
      expected: "",
    });
    expect(g.ok).toBe(false);
    expect(g.vetoReason).toBe("datetime");
    expect(g.preview.backend).toBe("midscene");
  });

  it("accepts a real range sentence", () => {
    const g = compileGate({
      key: "1",
      kind: "step",
      action: "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10",
      expected: "",
    });
    expect(g.ok).toBe(true);
  });
});
