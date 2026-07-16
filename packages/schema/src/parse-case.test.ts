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
});
