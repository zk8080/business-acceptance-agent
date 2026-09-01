import { describe, expect, it } from "vitest";
import { parseCaseYaml, stepTypeOf } from "./parse-case.js";

const sample = `
id: sample-smoke-001
name: 示例主路径
preconditions:
  - session.ready
steps:
  - act: "点击入口"
  - input:
      target: "名称"
      text: "验收数据"
  - assert: "出现成功提示"
`;

describe("parseCaseYaml", () => {
  it("parses valid case", () => {
    const result = parseCaseYaml(sample);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.id).toBe("sample-smoke-001");
    expect(result.data.steps).toHaveLength(3);
    expect(stepTypeOf(result.data.steps[0]!)).toBe("act");
  });

  it("rejects empty", () => {
    expect(parseCaseYaml("").ok).toBe(false);
  });

  it("rejects missing steps", () => {
    const result = parseCaseYaml(`
id: x
name: y
steps: []
`);
    expect(result.ok).toBe(false);
  });

  it("parses scroll step", () => {
    const result = parseCaseYaml(`
id: with-scroll
name: 弹窗滚动
steps:
  - act: 打开弹窗
  - scroll:
      target: 弹窗表单区域
      direction: down
      until: 合同编号可见
  - assert: 弹窗中显示合同编号
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(stepTypeOf(result.data.steps[1]!)).toBe("scroll");
  });

  it("parses assertDom step", () => {
    const result = parseCaseYaml(`
id: with-dom
name: DOM 显隐
steps:
  - act: 打开弹窗
  - assertDom:
      scope: 生成任务
      mustShow:
        - 项目
      mustHide:
        - 化合物
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(stepTypeOf(result.data.steps[1]!)).toBe("assertDom");
  });

  it("parses assertDom fields value and disabled", () => {
    const result = parseCaseYaml(`
id: with-dom-field
name: 只读默认值
steps:
  - assertDom:
      scope: 生成任务
      fields:
        - name: 生成任务类型
          value: 汇总分发
          disabled: true
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const step = result.data.steps[0];
    expect(step && "assertDom" in step && step.assertDom.fields?.[0]).toEqual({
      name: "生成任务类型",
      value: "汇总分发",
      disabled: true,
    });
  });

  it("parses assertDom fields.error", () => {
    const result = parseCaseYaml(`
id: with-dom-error
name: 必填红框
steps:
  - assertDom:
      scope: 生成任务
      fields:
        - name: 项目
          error: true
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const step = result.data.steps[0];
    expect(step && "assertDom" in step && step.assertDom.fields?.[0]).toEqual({
      name: "项目",
      error: true,
    });
  });
});
