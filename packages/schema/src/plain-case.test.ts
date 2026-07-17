import { describe, expect, it } from "vitest";
import {
  formToCaseYaml,
  formToYamlString,
  importPlainTestCase,
} from "./plain-case.js";

const sample = `
步骤 1
  - 步骤：用户有热线管理权限和报告列表新增报告权限
  热线管理存在一条热线
  接通状态为未接通
  无录音文件无报告记录
  - 期望结果：（无）

  步骤 2
  - 步骤：点击该条记录的流水号
  - 期望结果：进入热线详情页

  步骤 3
  - 步骤：查看左侧录音区和右侧报告列表区
  - 期望结果：左侧录音区显示暂无数据
`;

describe("importPlainTestCase", () => {
  it("imports jira-style step table", () => {
    const { form, warnings } = importPlainTestCase(sample, {
      name: "热线详情无录音",
    });
    expect(form.steps.length).toBeGreaterThanOrEqual(2);
    expect(form.preconditions.some((p) => p.includes("热线管理权限"))).toBe(
      true,
    );
    const yaml = formToCaseYaml(form);
    expect(yaml.steps.some((s) => "act" in s)).toBe(true);
    expect(yaml.steps.some((s) => "assert" in s)).toBe(true);
    expect(formToYamlString(form)).toContain("id:");
    expect(warnings.length).toBeGreaterThan(0);
  });
});

describe("formToCaseYaml", () => {
  it("pairs action + expected", () => {
    const yaml = formToCaseYaml({
      name: "t",
      slug: "t1",
      preconditions: ["session.ready"],
      steps: [
        { key: "1", action: "点击提交", expected: "提示成功" },
      ],
    });
    expect(yaml.steps).toEqual([
      { act: "点击提交" },
      { assert: "提示成功" },
    ]);
  });
});
