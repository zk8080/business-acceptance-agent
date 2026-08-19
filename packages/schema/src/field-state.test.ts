import { describe, expect, it } from "vitest";
import {
  formatAssertDomPlain,
  inferFieldNameFromContext,
  parseDomAssertAct,
  parseFieldErrorAsserts,
  parseFieldStateAssert,
  previewFormStep,
  promoteCaseYamlSteps,
  promoteFieldStateAsserts,
  promoteQuotedClicks,
} from "./field-state.js";
import { caseYamlToForm, emptyCaseForm, formToCaseYaml } from "./plain-case.js";

describe("parseFieldStateAssert", () => {
  it("parses quoted field + value + locked", () => {
    expect(parseFieldStateAssert("「生成任务类型」为「汇总分发」且不可改")).toEqual({
      name: "生成任务类型",
      value: "汇总分发",
      disabled: true,
    });
  });

  it("parses 字段只读，默认「汇总分发」 without name", () => {
    const parsed = parseFieldStateAssert("字段只读，默认「汇总分发」，不可改");
    expect(parsed).toMatchObject({
      name: "",
      value: "汇总分发",
      disabled: true,
      readonly: true,
    });
  });

  it("ignores visibility-only asserts", () => {
    expect(parseFieldStateAssert("「生成任务类型」可见")).toBeNull();
    expect(parseFieldStateAssert("布局不错")).toBeNull();
  });

  it("ignores 只读 as a side clause on a compound business assert", () => {
    expect(
      parseFieldStateAssert(
        "生成任务的中心字段已有选中值；「生成任务的中心名称」有自动带出的名称且只读",
      ),
    ).toBeNull();
  });
});

describe("parseFieldErrorAsserts", () => {
  it("parses 下方提示必填 for one or more quoted fields", () => {
    expect(parseFieldErrorAsserts("「项目」下方提示必填")).toEqual([
      { name: "项目", error: true },
    ]);
    expect(
      parseFieldErrorAsserts(
        "「项目」、「个例任务分发时间」、「生成任务的中心」、「汇总文件要求」下方提示必填",
      ),
    ).toEqual([
      { name: "项目", error: true },
      { name: "个例任务分发时间", error: true },
      { name: "生成任务的中心", error: true },
      { name: "汇总文件要求", error: true },
    ]);
  });

  it("does not swallow 然后点击保存", () => {
    expect(
      parseFieldErrorAsserts("类型选「按项目」，所有字段留空，然后点击「保存」"),
    ).toBeNull();
  });
});

describe("formatAssertDomPlain", () => {
  it("renders locked name as 大白话", () => {
    expect(
      formatAssertDomPlain({
        mustShow: ["生成任务的中心名称"],
        fields: [{ name: "生成任务的中心名称", disabled: true }],
      }),
    ).toEqual({
      action: "",
      expected: "「生成任务的中心名称」不可改",
    });
  });

  it("renders value + locked as 大白话", () => {
    expect(
      formatAssertDomPlain({
        mustShow: ["生成任务类型"],
        fields: [
          { name: "生成任务类型", value: "汇总分发", disabled: true },
        ],
      }),
    ).toEqual({
      action: "",
      expected: "「生成任务类型」为「汇总分发」且不可改",
    });
  });
});

describe("parseDomAssertAct", () => {
  it("parses leftover act DOM断言 field=", () => {
    expect(
      parseDomAssertAct("DOM断言 scope=生成任务 field=生成任务的中心名称"),
    ).toEqual({
      scope: "生成任务",
      fields: [{ name: "生成任务的中心名称" }],
    });
  });

  it("returns null for ordinary act", () => {
    expect(parseDomAssertAct("点击「保存」")).toBeNull();
  });
});

describe("inferFieldNameFromContext", () => {
  it("uses previous scroll until", () => {
    expect(
      inferFieldNameFromContext({ scrollUntil: "生成任务类型" }),
    ).toBe("生成任务类型");
  });

  it("uses previous quoted visible assert", () => {
    expect(
      inferFieldNameFromContext({ expected: "「生成任务类型」可见" }),
    ).toBe("生成任务类型");
  });
});

describe("promoteFieldStateAsserts", () => {
  it("rewrites 只读 default using previous until", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [
        {
          key: "a",
          kind: "scroll",
          action: "",
          expected: "",
          scrollUntil: "生成任务类型",
          scrollTarget: "弹窗表单区域",
        },
        {
          key: "b",
          kind: "step",
          action: "",
          expected: "字段只读，默认「汇总分发」，不可改",
        },
      ],
    });
    promoteFieldStateAsserts(form);
    const last = form.steps[form.steps.length - 1]!;
    expect(last.action).toContain("field=生成任务类型");
    expect(last.expected).toContain("应取值：汇总分发");
    expect(last.expected).toContain("应禁用");
  });
});

describe("promoteQuotedClicks", () => {
  it("wraps 点击保存", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [{ key: "a", kind: "step", action: "点击保存", expected: "" }],
    });
    promoteQuotedClicks(form);
    expect(form.steps[0]!.action).toBe("点击「保存」");
  });

  it("does not wrap dropdown acts", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [
        {
          key: "a",
          kind: "step",
          action: "类型选「按项目」",
          expected: "",
        },
      ],
    });
    promoteQuotedClicks(form);
    expect(form.steps[0]!.action).toBe("类型选「按项目」");
  });
});

describe("promoteCaseYamlSteps + formToCaseYaml", () => {
  it("turns NL assert into assertDom fields", () => {
    const yaml = promoteCaseYamlSteps({
      id: "t",
      name: "t",
      preconditions: ["session.ready"],
      steps: [
        { scroll: { target: "弹窗表单区域", until: "生成任务类型" } },
        { assert: "字段只读，默认「汇总分发」，不可改" },
      ],
    });
    expect(yaml.steps[1]).toMatchObject({
      assertDom: {
        mustShow: ["生成任务类型"],
        fields: [
          {
            name: "生成任务类型",
            value: "汇总分发",
            disabled: true,
          },
        ],
      },
    });
  });

  it("caseYamlToForm shows 大白话 not DOM断言 scope=", () => {
    const form = caseYamlToForm({
      id: "t",
      name: "t",
      preconditions: ["session.ready"],
      steps: [
        {
          assertDom: {
            mustShow: ["生成任务的中心名称"],
            fields: [{ name: "生成任务的中心名称", disabled: true }],
          },
        },
      ],
    });
    expect(form.steps[0]?.action).toBe("");
    expect(form.steps[0]?.expected).toBe("「生成任务的中心名称」不可改");
    expect(form.steps[0]?.expected).not.toMatch(/DOM断言|scope=/);
  });

  it("renders several required errors as 校验失败", () => {
    expect(
      formatAssertDomPlain({
        fields: [
          { name: "项目", error: true },
          { name: "生成任务的中心", error: true },
        ],
      }),
    ).toEqual({
      action: "",
      expected: "「项目」、「生成任务的中心」校验失败",
    });
  });

  it("promotes 下方提示必填 into assertDom fields.error", () => {
    const yaml = promoteCaseYamlSteps({
      id: "t",
      name: "t",
      preconditions: ["session.ready"],
      steps: [
        { act: "点击「保存」" },
        {
          assert:
            "「项目」、「个例任务分发时间」、「生成任务的中心」、「汇总文件要求」下方提示必填",
        },
      ],
    });
    expect(yaml.steps[1]).toEqual({
      assertDom: {
        fields: [
          { name: "项目", error: true },
          { name: "个例任务分发时间", error: true },
          { name: "生成任务的中心", error: true },
          { name: "汇总文件要求", error: true },
        ],
      },
    });
  });

  it("form save compiles leftover act DOM断言 field-only into assertDom", () => {
    const yaml = formToCaseYaml(
      emptyCaseForm({
        name: "t",
        slug: "t-dom-act",
        steps: [
          {
            key: "a",
            kind: "step",
            action: "DOM断言 scope=生成任务 field=生成任务的中心名称",
            expected: "",
          },
        ],
      }),
    );
    expect(yaml.steps[0]).toMatchObject({
      assertDom: {
        scope: "生成任务",
        fields: [{ name: "生成任务的中心名称" }],
      },
    });
  });

  it("form save compiles 只读 expected", () => {
    const yaml = formToCaseYaml(
      emptyCaseForm({
        name: "t",
        slug: "t-save",
        steps: [
          {
            key: "a",
            kind: "scroll",
            action: "",
            expected: "",
            scrollUntil: "生成任务类型",
          },
          {
            key: "b",
            kind: "step",
            action: "",
            expected: "「生成任务类型」为「汇总分发」且不可改",
          },
        ],
      }),
    );
    const dom = yaml.steps.find((s) => "assertDom" in s);
    expect(dom).toBeTruthy();
    if (dom && "assertDom" in dom) {
      expect(dom.assertDom.fields?.[0]?.value).toBe("汇总分发");
    }
  });
});

describe("previewFormStep", () => {
  it("marks scroll+until as PW only when policy is on", () => {
    const step = {
      key: "s",
      kind: "scroll" as const,
      action: "",
      expected: "",
      scrollUntil: "汇总文件要求",
    };
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
  });

  it("marks exact dropdown as PW only when policy is on", () => {
    const step = {
      key: "s",
      kind: "step" as const,
      action: "在弹框中将类型选择为「按项目生成中心任务」",
      expected: "",
    };
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
  });

  it("marks 下方提示必填 as PW", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected: "「项目」、「汇总文件要求」下方提示必填",
      }).backend,
    ).toBe("playwright");
  });

  it("marks leftover act DOM断言 as PW", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "DOM断言 scope=生成任务 field=生成任务类型",
        expected: "",
      }).backend,
    ).toBe("playwright");
  });

  it("marks date range fill as PW when policy is on", () => {
    const step = {
      key: "s",
      kind: "step" as const,
      action:
        "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10（开始早于结束）",
      expected: "",
    };
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
  });

  it("marks single DatePicker fill as PW when policy is on", () => {
    const step = {
      key: "s",
      kind: "step" as const,
      action: "将「报告日期」填 2026-07-01",
      expected: "",
    };
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
  });

  it("marks 勾选「邮件」 as PW when policy is on", () => {
    const step = {
      key: "s",
      kind: "step" as const,
      action: "在「汇总文件要求」中勾选「邮件」",
      expected: "",
    };
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
  });

  it("marks first-visible dropdown as midscene", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action:
          "在弹窗中操作「生成任务的中心」选择框：打开选项并选择列表中第一个可见的中心编号",
        expected: "",
      }).backend,
    ).toBe("midscene");
  });

  it("marks exact multi dropdown as PW when policy is on", () => {
    const step = {
      key: "s",
      kind: "step" as const,
      action: "将「化合物」选择为「甲」和「乙」",
      expected: "",
    };
    expect(previewFormStep(step, { policy: "playwright_first" }).backend).toBe(
      "playwright",
    );
    expect(previewFormStep(step, { policy: "midscene_only" }).backend).toBe(
      "midscene",
    );
    expect(
      previewFormStep(
        {
          key: "s",
          kind: "step",
          action:
            "在弹窗中操作「化合物」选择框：打开选项，可筛选后选择至少两个不同的化合物",
          expected: "",
        },
        { policy: "playwright_first" },
      ).backend,
    ).toBe("midscene");
  });
});
