import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDateAct } from "./date-act.js";
import { parseDropdownAct } from "./dropdown-act.js";
import { promoteQuotedClicks } from "./field-state.js";
import { canonicalizeFormBody } from "./compile-source.js";
import { compileByRules } from "./compile-rules.js";
import { caseYamlToForm, type CaseFormModel } from "./plain-case.js";
import { parseCaseYaml } from "./parse-case.js";

function formOf(
  steps: Array<{ action: string; expected?: string }>,
): CaseFormModel {
  return {
    name: "t",
    slug: "t",
    preconditions: ["session.ready"],
    steps: steps.map((s, i) => ({
      key: String(i),
      kind: "step" as const,
      action: s.action,
      expected: s.expected ?? "",
    })),
  };
}

const goldDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../data/cases",
);

describe("compileByRules", () => {
  it("rewrites 恢复全量列表 from last 搜索框 输入为", () => {
    const { steps } = compileByRules(
      formOf([
        { action: "将「搜索框」输入为「自动化测试-周度」" },
        { action: "点击「搜索图标」", expected: "列表只剩名称含该关键字的行，分页回到第 1 页" },
        { action: "将「搜索框」清空" },
        { action: "点击「搜索图标」", expected: "恢复全量列表" },
      ]),
    );
    expect(steps[1]!.expected).toBe(
      "列表「名称」均含「自动化测试-周度」；分页在第 1 页",
    );
    expect(steps[3]!.expected).toBe(
      "列表「名称」不只含「自动化测试-周度」",
    );
  });

  it("does not guess oral dropdown; leaves 选择中心编号271183 for LLM", () => {
    const { steps } = compileByRules(
      formOf([{ action: "选择中心编号271183" }]),
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]!.action).toBe("选择中心编号271183");
    expect(parseDropdownAct(steps[0]!.action)).toBeNull();
    expect(steps[0]!.expected).toBe("");
  });

  it("does not guess field from previous step for 选择为 271183", () => {
    const { steps } = compileByRules(
      formOf([
        { action: "将「生成任务的中心」选择为「1」" },
        { action: "选择为 271183" },
      ]),
    );
    expect(steps[1]!.action).toBe("选择为 271183");
    expect(parseDropdownAct(steps[1]!.action)).toBeNull();
  });

  it("does not wrap unquoted dates into catalog sentences", () => {
    const single = compileByRules(
      formOf([{ action: "将报告日期填 2026-07-01" }]),
    );
    expect(single.steps[0]!.action).toBe("将报告日期填 2026-07-01");
    expect(parseDateAct(single.steps[0]!.action)).toBeNull();

    const range = compileByRules(
      formOf([{ action: "个例任务分发时间 2026-07-01 到 2026-07-10" }]),
    );
    expect(range.steps[0]!.action).toBe(
      "个例任务分发时间 2026-07-01 到 2026-07-10",
    );
    expect(parseDateAct(range.steps[0]!.action)).toBeNull();
  });

  it("does not write a single-date sentence for a range field", () => {
    const { steps } = compileByRules(
      formOf([{ action: "将「分发时间」填 2026-07-01" }]),
    );
    expect(steps[0]!.action).toBe("将「分发时间」填 2026-07-01");
  });

  it("does not rewrite datetime / week-month as a date sentence", () => {
    const { steps } = compileByRules(
      formOf([{ action: "将「报告日期」填 2026-07-01 12:00" }]),
    );
    expect(steps[0]!.action).toBe("将「报告日期」填 2026-07-01 12:00");
  });

  it("does not invent an empty expected", () => {
    const { steps } = compileByRules(
      formOf([{ action: "选择中心编号271183", expected: "" }]),
    );
    expect(steps[0]!.expected).toBe("");
  });

  it("splits 类型选 then 点击保存; expected stays on the last part", () => {
    const { steps } = compileByRules(
      formOf([
        {
          action: "类型选「按项目」，然后点击「保存」",
          expected: "弹窗关闭",
        },
      ]),
    );
    expect(steps).toHaveLength(2);
    expect(steps[0]!.action).toBe("类型选「按项目」");
    expect(steps[0]!.expected).toBe("");
    expect(steps[0]!.splitOffset).toBe(0);
    expect(steps[1]!.action).toBe("点击「保存」");
    expect(steps[1]!.expected).toBe("弹窗关闭");
    expect(steps[1]!.sourceIndex).toBe(0);
    expect(steps[1]!.splitOffset).toBe(1);
  });

  it("does not split a range date on a Chinese comma", () => {
    const action =
      "将「个例任务分发时间」开始填 2026-07-01，结束填 2026-07-10";
    const { steps } = compileByRules(formOf([{ action }]));
    expect(steps).toHaveLength(1);
    expect(steps[0]!.action).toContain("开始填");
    expect(steps[0]!.splitOffset).toBe(0);
  });

  it("rewrites oral 弹出…字段为 into catalog required/optional, still one step", () => {
    const { steps } = compileByRules(
      formOf([
        {
          action: "点击「新增」",
          expected:
            "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
        },
      ]),
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]!.action).toBe("点击「新增」");
    expect(steps[0]!.expected).toBe(
      "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填",
    );
  });

  it("promotes 点击保存 to quoted click; already quoted stays", () => {
    const bare = compileByRules(formOf([{ action: "点击保存" }]));
    expect(bare.steps[0]!.action).toBe("点击「保存」");
    const quoted = compileByRules(formOf([{ action: "点击「保存」" }]));
    expect(quoted.steps[0]!.action).toBe("点击「保存」");
  });

  it("is idempotent on gold 生成任务 YAML (form fields)", () => {
    const files = [
      "sheng-cheng-ren-wu-bi-tian.yaml",
      "sheng-cheng-ren-wu-an-xiang-mu.yaml",
      "sheng-cheng-ren-wu-an-hua-he-wu.yaml",
    ];
    for (const file of files) {
      const text = fs.readFileSync(path.join(goldDir, file), "utf8");
      const parsed = parseCaseYaml(text);
      expect(parsed.ok, file).toBe(true);
      if (!parsed.ok) continue;
      const form = caseYamlToForm(parsed.data);
      promoteQuotedClicks(form);
      const before = canonicalizeFormBody(form);
      const compiled = compileByRules(form);
      const after = canonicalizeFormBody({
        preconditions: compiled.preconditions,
        steps: compiled.steps,
      });
      expect(after, file).toBe(before);
    }
  });
});
