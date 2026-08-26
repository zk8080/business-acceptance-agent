import { describe, expect, it } from "vitest";
import {
  formatAssertDomPlain,
  inferFieldNameFromContext,
  parseDialogFieldsAssert,
  parseDismissResultAssert,
  parseFirstRowAssert,
  parseRequiredMarkAsserts,
  rewriteOralFieldMarks,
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

describe("parseDismissResultAssert", () => {
  it("parses catalog 弹窗关闭 / 提示 / combined", () => {
    expect(parseDismissResultAssert("弹窗关闭")).toEqual({
      closeDialog: true,
    });
    expect(parseDismissResultAssert("提示「新增成功」")).toEqual({
      closeDialog: false,
      toast: "新增成功",
    });
    expect(parseDismissResultAssert("弹窗关闭，提示「新增成功」")).toEqual({
      closeDialog: true,
      toast: "新增成功",
    });
  });

  it("keeps table prose as remainder so 存量 still waits for the dialog", () => {
    expect(
      parseDismissResultAssert(
        "弹窗关闭，提示「新增成功」，列表第一行出现该数据，任务列表数字为 0",
      ),
    ).toEqual({
      closeDialog: true,
      toast: "新增成功",
      remainder: "列表第一行出现该数据，任务列表数字为 0",
    });
  });

  it("uses 列表第一行 as the gate, 新增成功 only as toast", () => {
    expect(
      parseDismissResultAssert(
        "新增成功，且数据排到列表第一行（新建数据在最前）",
      ),
    ).toEqual({
      closeDialog: true,
      toast: "新增成功",
      remainder: "数据排到列表第一行（新建数据在最前）",
    });
    expect(parseDismissResultAssert("新增成功")).toBeNull();
    expect(parseDismissResultAssert("列表第一行「任务列表」为 0")).toEqual({
      closeDialog: true,
      remainder: "列表第一行「任务列表」为 0",
    });
  });
});

describe("parseFirstRowAssert", () => {
  it("parses catalog 列表第一行「列」为 值", () => {
    expect(parseFirstRowAssert("列表第一行「任务列表」为 0")).toEqual({
      column: "任务列表",
      value: "0",
    });
  });

  it("rewrites oral 任务列表数字为 0", () => {
    expect(
      parseFirstRowAssert(
        "列表第一行出现该数据，任务列表数字为 0",
      ),
    ).toEqual({
      column: "任务列表",
      value: "0",
    });
  });
});

describe("parseRequiredMarkAsserts", () => {
  const fields = [
    { name: "名称", required: true },
    { name: "导出类型", required: true },
    { name: "化合物", required: true },
    { name: "描述", required: false },
  ];

  it("parses catalog 「字段」必填；「字段」选填 in one step", () => {
    expect(
      parseRequiredMarkAsserts(
        "「名称」、「导出类型」、「化合物」必填；「描述」选填",
      ),
    ).toEqual({ fields });
    expect(
      parseRequiredMarkAsserts(
        "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填",
      ),
    ).toEqual({ scope: "新增", fields });
  });

  it("does not treat oral 弹出…字段为 as catalog", () => {
    expect(
      parseRequiredMarkAsserts(
        "弹出「新增」弹窗，字段为：名称（必填）、描述（选填）",
      ),
    ).toBeNull();
  });
});

describe("rewriteOralFieldMarks + parseDialogFieldsAssert", () => {
  it("rewrites oral inventory into catalog, still one step", () => {
    expect(
      rewriteOralFieldMarks(
        "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
      ),
    ).toBe(
      "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填",
    );
    expect(
      parseDialogFieldsAssert(
        "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
      ),
    ).toEqual({
      scope: "新增",
      fields: [
        { name: "名称", required: true },
        { name: "导出类型", required: true },
        { name: "化合物", required: true },
        { name: "描述", required: false },
      ],
    });
  });

  it("rejects compound success / close sentences", () => {
    expect(
      parseDialogFieldsAssert(
        "弹出「新增」弹窗，字段为：名称（必填），提示成功",
      ),
    ).toBeNull();
    expect(parseDialogFieldsAssert("弹出「新增」弹窗")).toBeNull();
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

  it("caseYamlToForm pairs act + assertDom onto one 操作+期望 card", () => {
    const form = caseYamlToForm({
      id: "t",
      name: "t",
      preconditions: ["session.ready"],
      steps: [
        { act: "点击「保存」" },
        {
          assertDom: {
            scope: "弹窗",
            fields: [{ name: "名称", value: "自动化测试-周度" }],
          },
        },
      ],
    });
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]?.action).toBe("点击「保存」");
    expect(form.steps[0]?.expected).toBe("「名称」为「自动化测试-周度」");
  });

  it("save/load keeps 点击保存 + 名称期望 on one card", () => {
    const yaml = formToCaseYaml(
      emptyCaseForm({
        name: "t",
        slug: "t-save-expect",
        steps: [
          {
            key: "a",
            kind: "step",
            action: "点击「保存」",
            expected: "「名称」为「自动化测试-周度」",
          },
        ],
      }),
    );
    expect(yaml.steps).toEqual([
      { act: "点击「保存」" },
      { assert: "「名称」为「自动化测试-周度」" },
    ]);
    const form = caseYamlToForm(yaml);
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]?.action).toBe("点击「保存」");
    expect(form.steps[0]?.expected).toBe("「名称」为「自动化测试-周度」");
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

  it("renders required/optional marks as catalog, still one step", () => {
    expect(
      formatAssertDomPlain({
        scope: "新增",
        mustShow: ["名称", "描述"],
        fields: [
          { name: "名称", required: true },
          { name: "描述", required: false },
        ],
      }),
    ).toEqual({
      action: "",
      expected: "「新增」弹窗：「名称」必填；「描述」选填",
    });
  });

  it("promotes dialog field inventory into assertDom", () => {
    const yaml = promoteCaseYamlSteps({
      id: "t",
      name: "t",
      preconditions: ["session.ready"],
      steps: [
        { act: "点击「新增」" },
        {
          assert:
            "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
        },
      ],
    });
    expect(yaml.steps[1]).toEqual({
      assertDom: {
        scope: "新增",
        mustShow: ["名称", "导出类型", "化合物", "描述"],
        fields: [
          { name: "名称", required: true },
          { name: "导出类型", required: true },
          { name: "化合物", required: true },
          { name: "描述", required: false },
        ],
      },
    });
  });

  it("form save keeps 操作+期望 as act + assert (no save-time promote)", () => {
    const yaml = formToCaseYaml(
      emptyCaseForm({
        name: "t",
        slug: "t-dialog-fields",
        steps: [
          {
            key: "a",
            kind: "step",
            action: "点击「新增」",
            expected:
              "弹出「新增」弹窗，字段为：名称（必填）、描述（选填）",
          },
        ],
      }),
    );
    expect(yaml.steps).toEqual([
      { act: "点击「新增」" },
      {
        assert:
          "弹出「新增」弹窗，字段为：名称（必填）、描述（选填）",
      },
    ]);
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

  it("form save keeps 只读 expected as assert (no save-time promote)", () => {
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
    expect(yaml.steps.some((s) => "assertDom" in s)).toBe(false);
    expect(yaml.steps.some((s) => "assert" in s && s.assert.includes("汇总分发"))).toBe(
      true,
    );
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

  it("marks 等待 2 秒 as PW", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "等待 2 秒",
        expected: "",
      }).backend,
    ).toBe("playwright");
  });

  it("marks DateTime fill as PW when policy is on", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「开始时间」填 2026-08-24 10:00:00",
        expected: "",
      }).backend,
    ).toBe("playwright");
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

  it("marks 输入为 / 清空 as PW, and 点击「新增」按钮 as quoted click", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「名称」输入为「自动化测试-周度」",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「描述」清空",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「名称」填「自动化测试」",
        expected: "",
      }).backend,
    ).toBe("midscene");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「新增」按钮",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「搜索框」输入为「自动化测试-周度」",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「搜索图标」",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「导出类型」列筛选",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "再次点击「化合物」列筛选",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「名称」为「自动化测试-周度」的「删除」",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击列表第一行「删除」",
        expected: "",
      }).backend,
    ).toBe("midscene");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "在「在筛选项中搜索」输入「A10」",
        expected: "",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "将「筛选项搜索」输入为「A10」",
        expected: "",
      }).backend,
    ).toBe("playwright");
  });

  it("marks 「字段」必填/选填 as PW, including click + inventory", () => {
    const expected =
      "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填";
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected,
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「新增」",
        expected,
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected:
          "弹出「新增」弹窗，字段为：名称（必填）、导出类型（必填）、化合物（必填）、描述（选填）",
      }).backend,
    ).toBe("playwright");
  });

  it("marks 弹窗关闭，提示 and first-row cell as PW", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected: "弹窗关闭，提示「新增成功」",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「保存」",
        expected:
          "弹窗关闭，提示「新增成功」，列表第一行出现该数据，任务列表数字为 0",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected: "列表第一行「任务列表」为 0",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected: "「名称」为「自动化测试-月度」的「任务列表」加 1",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "等待 2 秒",
        expected: "「名称」为「自动化测试-月度」的任务列表数字加1",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「保存」",
        expected:
          "弹窗关闭，提示「保存成功」，「名称」为「自动化测试-月度」的任务列表数字加1",
      }).backend,
    ).toBe("playwright");
  });

  it("does not paint a click green when the expected is still VL", () => {
    const preview = previewFormStep({
      key: "s",
      kind: "step",
      action: "点击「保存」",
      expected: "弹窗关闭，提示「新增成功」，列表第一行出现该数据",
    });
    expect(preview.backend).toBe("midscene");
    expect(preview.mixed).toBe(true);
    expect(preview.label).toBe("操作 Playwright · 期望视觉");
    expect(preview.hint).toMatch(/期望仍走视觉/);
  });

  it("pairs 点击「搜索图标」 with a list-filter expected as mixed, not all-VL", () => {
    const preview = previewFormStep({
      key: "s",
      kind: "step",
      action: "点击「搜索图标」",
      expected: "列表只剩名称含该关键字的行，分页回到第 1 页",
    });
    expect(preview.backend).toBe("midscene");
    expect(preview.mixed).toBe(true);
    expect(preview.label).toBe("操作 Playwright · 期望视觉");
  });

  it("marks catalog list-filter expected as PW, including click + 均含", () => {
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "",
        expected: "列表「名称」均含「自动化测试-周度」；分页在第 1 页",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「搜索图标」",
        expected: "列表「名称」不只含「自动化测试-周度」",
      }).backend,
    ).toBe("playwright");
    expect(
      previewFormStep({
        key: "s",
        kind: "step",
        action: "点击「导出类型」列筛选",
        expected: "列表「导出类型」均为「周度存档」或「月度存档」",
      }).backend,
    ).toBe("playwright");
  });
});
