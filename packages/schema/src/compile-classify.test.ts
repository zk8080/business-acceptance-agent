import { describe, expect, it } from "vitest";
import { classifyAfterRules } from "./compile-classify.js";
import { compileByRules } from "./compile-rules.js";
import type { CaseFormModel, CaseFormStep } from "./plain-case.js";

function formOf(steps: CaseFormStep[]): CaseFormModel {
  return {
    name: "t",
    slug: "t",
    preconditions: ["session.ready"],
    steps,
  };
}

function step(action: string, expected = ""): CaseFormStep {
  return { key: "1", kind: "step", action, expected };
}

function afterRules(
  action: string,
  extra?: { expected?: string; prev?: CaseFormStep },
) {
  const steps: CaseFormStep[] = [];
  if (extra?.prev) steps.push(extra.prev);
  steps.push(step(action, extra?.expected ?? ""));
  const compiled = compileByRules(formOf(steps));
  const last = compiled.steps[compiled.steps.length - 1]!;
  const prev =
    compiled.steps.length > 1
      ? compiled.steps[compiled.steps.length - 2]
      : extra?.prev;
  return { last, classified: classifyAfterRules(last, prev) };
}

describe("classifyAfterRules gold table", () => {
  it("选择中心编号271183 → try_llm (rules no longer guess oral dropdown)", () => {
    const { last, classified } = afterRules("选择中心编号271183");
    expect(last.action).toBe("选择中心编号271183");
    expect(classified).toEqual({ kind: "try_llm" });
  });

  it("选择为 271183 with previous field → try_llm", () => {
    const { last, classified } = afterRules("选择为 271183", {
      prev: step("将「生成任务的中心」选择为「1」"),
    });
    expect(last.action).toBe("选择为 271183");
    expect(classified.kind).toBe("try_llm");
  });

  it("选择一个中心 → no_option", () => {
    const { last, classified } = afterRules("选择一个中心");
    expect(last.action).toBe("选择一个中心");
    expect(classified).toEqual({ kind: "keep_grey", reason: "no_option" });
  });

  it("任意一个 → first_visible", () => {
    const { last, classified } = afterRules("任意一个");
    expect(last.action).toBe("任意一个");
    expect(classified).toEqual({
      kind: "keep_grey",
      reason: "first_visible",
    });
  });

  it("选择报告日期 → no_date", () => {
    const { last, classified } = afterRules("选择报告日期");
    expect(last.action).toBe("选择报告日期");
    expect(classified).toEqual({ kind: "keep_grey", reason: "no_date" });
  });

  it("打开项目进度配置页 → nav", () => {
    const { classified } = afterRules("打开项目进度配置页");
    expect(classified).toEqual({ kind: "keep_grey", reason: "nav" });
  });

  it("系统判定为满足 → business", () => {
    const { classified } = afterRules("系统判定为满足");
    expect(classified).toEqual({ kind: "keep_grey", reason: "business" });
  });

  it("将「名称」输入为「周度」 → canonical", () => {
    const { last, classified } = afterRules("将「名称」输入为「周度」");
    expect(last.action).toBe("将「名称」输入为「周度」");
    expect(classified).toEqual({ kind: "canonical" });
  });

  it("填写合同编号 → plain_input", () => {
    const { classified } = afterRules("填写合同编号");
    expect(classified).toEqual({ kind: "keep_grey", reason: "plain_input" });
  });

  it("将「分发时间」填 2026-07-01 → range_as_single", () => {
    const { last, classified } = afterRules("将「分发时间」填 2026-07-01");
    expect(last.action).toBe("将「分发时间」填 2026-07-01");
    expect(classified).toEqual({
      kind: "keep_grey",
      reason: "range_as_single",
    });
  });

  it("将「个例任务分发时间」填 2026-07-01 → range_as_single", () => {
    const { classified } = afterRules(
      "将「个例任务分发时间」填 2026-07-01",
    );
    expect(classified).toEqual({
      kind: "keep_grey",
      reason: "range_as_single",
    });
  });

  it("把项目改成 219606 → try_llm", () => {
    const { last, classified } = afterRules("把项目改成 219606");
    expect(last.action).toBe("把项目改成 219606");
    expect(classified).toEqual({ kind: "try_llm" });
  });

  it("选择 271183 with no prev field → no_field, not LLM", () => {
    const { last, classified } = afterRules("选择 271183");
    expect(last.action).toBe("选择 271183");
    expect(classified).toEqual({ kind: "keep_grey", reason: "no_field" });
  });
});
