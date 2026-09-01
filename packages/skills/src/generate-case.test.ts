import { describe, expect, it } from "vitest";
import { generateCaseFromPlain, type LlmComplete } from "./generate-case.js";

describe("generateCaseFromPlain", () => {
  it("falls back to rules when llm not configured", async () => {
    const llm: LlmComplete = {
      configured: false,
      model: null,
      async complete() {
        throw new Error("should not call");
      },
    };
    const result = await generateCaseFromPlain(llm, {
      plainText: `
步骤 1
  - 步骤：点击提交
  - 期望结果：提示成功
`,
      fallbackRules: true,
    });
    expect(result.source).toBe("rules");
    expect(result.form.steps.length).toBeGreaterThan(0);
    expect(result.yamlBody).toContain("act:");
  });

  it("uses llm json when configured", async () => {
    const llm: LlmComplete = {
      configured: true,
      model: "mock-model",
      async complete() {
        return JSON.stringify({
          id: "llm-case",
          name: "LLM 用例",
          preconditions: ["session.ready"],
          steps: [{ action: "点击保存", expected: "成功" }],
        });
      },
    };
    const result = await generateCaseFromPlain(llm, {
      plainText: "随便一段原文",
      fallbackRules: false,
    });
    expect(result.source).toBe("llm");
    expect(result.model).toBe("mock-model");
    expect(result.form.slug).toBe("llm-case");
    expect(result.yamlBody).toContain("点击「保存」");
  });

  it("maps llm kind=scroll and free-text scroll action", async () => {
    const llm: LlmComplete = {
      configured: true,
      model: "mock-model",
      async complete() {
        return JSON.stringify({
          id: "scroll-case",
          name: "滚动用例",
          preconditions: ["session.ready"],
          steps: [
            { kind: "step", action: "打开弹窗", expected: "弹窗可见" },
            {
              kind: "scroll",
              target: "弹窗表单区域",
              direction: "down",
              until: "合同编号",
            },
            {
              action: "在弹窗内向下滚动直到金额字段可见",
              expected: "",
            },
          ],
        });
      },
    };
    const result = await generateCaseFromPlain(llm, {
      plainText: "含滚动的用例",
      fallbackRules: false,
    });
    expect(result.source).toBe("llm");
    expect(result.yamlBody).toContain("scroll:");
    expect(result.yamlBody).toMatch(/合同编号|金额/);
    expect(result.form.steps.filter((s) => s.kind === "scroll").length).toBeGreaterThanOrEqual(2);
  });

  it("prompts for kind=scroll + until and distance null", async () => {
    let system = "";
    const llm: LlmComplete = {
      configured: true,
      model: "mock-model",
      async complete(messages) {
        system = messages[0]?.content ?? "";
        return JSON.stringify({
          id: "until-case",
          name: "until 优先",
          preconditions: ["session.ready"],
          steps: [
            {
              kind: "scroll",
              target: "弹窗表单区域",
              direction: "down",
              distance: null,
              until: "合同编号",
            },
          ],
        });
      },
    };
    const result = await generateCaseFromPlain(llm, {
      plainText: "在弹窗滚到合同编号可见",
      fallbackRules: false,
    });
    expect(system).toContain("kind=scroll + until");
    expect(system).toContain("distance 恒为 null");
    expect(system).toMatch(/不要输出 scrollType/);
    expect(system).toContain("开始填");
    expect(system).toContain("将「报告日期」填");
    expect(system).toContain("将「开始时间」填 2026-08-24 10:00:00");
    expect(system).toContain("等待 2 秒");
    expect(system).toContain("将「名称」输入为");
    expect(system).toContain("点击「导出类型」列筛选");
    expect(system).toContain("点击「名称」为「自动化测试-周度」的「删除」");
    expect(system).toContain("不要写 点击「删除」或 点击列表第一行「删除」");
    expect(system).toContain("将「筛选项搜索」输入为");
    expect(system).toContain("列表「导出类型」均为");
    expect(system).toContain("将「描述」清空");
    expect(system).toContain("「名称」、「导出类型」、「化合物」必填；「描述」选填");
    expect(system).toContain("弹窗关闭，提示「新增成功」");
    expect(system).toContain("列表第一行「任务列表」为 0");
    expect(system).toContain("「名称」为「自动化测试-月度」的「任务列表」加 1");
    expect(system).toContain("用「填」写普通文本");
    expect(system).toContain("不要用大白话当最终步骤");
    expect(system).toContain("禁止收成");
    expect(system).not.toContain("任意一个可见的试验编号");
    expect(system).not.toContain("普通文本输入（合同编号、流水号等）保持原文");
    expect(result.yamlBody).toContain("until:");
    expect(result.yamlBody).toContain("合同编号");
    expect(result.yamlBody).not.toMatch(/scrollType:/);
    expect(result.yamlBody).not.toMatch(/distance:/);
  });

  it("keeps LLM distance in the form without encouraging it", async () => {
    const llm: LlmComplete = {
      configured: true,
      model: "mock-model",
      async complete() {
        return JSON.stringify({
          id: "dist-case",
          name: "仍带距离",
          preconditions: ["session.ready"],
          steps: [
            {
              kind: "scroll",
              target: "弹窗表单区域",
              direction: "down",
              distance: 400,
              until: "合同编号",
            },
          ],
        });
      },
    };
    const result = await generateCaseFromPlain(llm, {
      plainText: "滚动直到合同编号可见",
      fallbackRules: false,
    });
    const scroll = result.form.steps.find((s) => s.kind === "scroll");
    expect(scroll?.scrollDistance).toBe(400);
    expect(scroll?.scrollUntil).toBe("合同编号");
    expect(result.warnings.join("\n")).not.toMatch(/距离|px|像素/);
  });
});
