import { describe, expect, it } from "vitest";
import { parseDropdownAct } from "./dropdown-act.js";
import {
  caseYamlToForm,
  emptyCaseForm,
  expandDropdownVerifySteps,
  formToCaseYaml,
  formToYamlString,
  importPlainTestCase,
  parseScrollHint,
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

const mashedAgentPaste = `入口：导出管理列表 → 某行“新增导出任务”或任务中心里“编辑”，频率选循环发生
步骤1: 步骤：开始时间选 08-20 10:00:00，结束时间直接选一样的 08-20 10:00:00，保存，期望结果：能保存成功，不报错步骤2: 步骤：结束时间先选个大的（如 08-21 10:00:00），再重新打开结束时间面板改回 08-20 10:00:00（和开始时间完全一样），保存，期望结果：能保存成功，不报错（这是原 bug 的复现路径，改之前这里会误报“结束时间必须大于等于开始时间”）步骤3: 步骤：结束时间改成比开始时间早 1 秒（如 10:00:00 改成 09:59:59），保存，期望结果：报错“结束时间必须大于等于开始时间”步骤4: 步骤：结束时间比开始时间晚 1 秒（如 10:00:01），保存，期望结果：能保存成功，不报错步骤5: 步骤：结束时间留空直接保存，期望结果：提示“必填”（原有逻辑，别被改坏）步骤6: 步骤：频率选“一次”，期望结果：页面上根本不出现结束时间，只有开始时间（原有逻辑，别被改坏）`;

const linedAgentPaste = `入口：导出管理列表 → 某行“新增导出任务”或任务中心里“编辑”，频率选循环发生
步骤1: 步骤：开始时间选 08-20 10:00:00，结束时间直接选一样的 08-20 10:00:00，保存，期望结果：能保存成功，不报错
步骤2: 步骤：结束时间先选个大的（如 08-21 10:00:00），再重新打开结束时间面板改回 08-20 10:00:00（和开始时间完全一样），保存，期望结果：能保存成功，不报错（这是原 bug 的复现路径，改之前这里会误报“结束时间必须大于等于开始时间”）
步骤3: 步骤：结束时间改成比开始时间早 1 秒（如 10:00:00 改成 09:59:59），保存，期望结果：报错“结束时间必须大于等于开始时间”
步骤4: 步骤：结束时间比开始时间晚 1 秒（如 10:00:01），保存，期望结果：能保存成功，不报错
步骤5: 步骤：结束时间留空直接保存，期望结果：提示“必填”（原有逻辑，别被改坏）
步骤6: 步骤：频率选“一次”，期望结果：页面上根本不出现结束时间，只有开始时间（原有逻辑，别被改坏）`;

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

  it("splits mashed 步骤N + inline 期望结果 from chat/agent paste", () => {
    const { form } = importPlainTestCase(mashedAgentPaste);
    const ops = form.steps.filter((s) => s.kind !== "scroll");
    expect(ops[0]?.action).toContain("导出管理列表");
    expect(ops[0]?.action).toContain("频率选循环发生");
    const numbered = ops.slice(1);
    expect(numbered).toHaveLength(6);
    expect(numbered[0]?.action).toContain("开始时间选 08-20 10:00:00");
    expect(numbered[0]?.action).not.toContain("期望结果");
    expect(numbered[0]?.expected).toBe("能保存成功，不报错");
    expect(numbered[1]?.action).toContain("再重新打开结束时间面板");
    expect(numbered[1]?.expected).toContain("能保存成功，不报错");
    expect(numbered[2]?.expected).toContain("结束时间必须大于等于开始时间");
    expect(numbered[3]?.action).toContain("10:00:01");
    expect(numbered[3]?.expected).toBe("能保存成功，不报错");
    expect(numbered[4]?.action).toContain("结束时间留空直接保存");
    expect(numbered[4]?.expected).toContain("必填");
    expect(numbered[5]?.action).toContain("一次");
    expect(numbered[5]?.expected).toContain("不出现结束时间");
    expect(form.name).toBe("导出管理列表");
  });

  it("splits per-line 步骤N with inline 期望结果", () => {
    const { form } = importPlainTestCase(linedAgentPaste);
    expect(form.steps.filter((s) => s.kind !== "scroll")).toHaveLength(7);
    expect(form.steps.some((s) => s.expected.includes("必填"))).toBe(true);
    expect(form.steps.every((s) => !s.action.includes("期望结果"))).toBe(true);
  });
});

describe("formToCaseYaml", () => {
  it("does not call expandDropdownVerifySteps", () => {
    const yaml = formToCaseYaml({
      name: "t",
      slug: "t1",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "step",
          action: "展开化合物下拉",
          expected: "化合物下拉选项可见",
        },
      ],
    });
    const blob = JSON.stringify(yaml.steps);
    expect(blob).not.toContain("打开并选择一个选项");
    expect(blob).not.toContain("选择一个可选值");
    expect(blob).toContain("展开化合物下拉");
  });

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

  it("saves 等待 2 秒 as wait.ms and loads it back", () => {
    const yaml = formToCaseYaml({
      name: "t",
      slug: "t-wait",
      preconditions: ["session.ready"],
      steps: [{ key: "1", kind: "step", action: "等待 2 秒", expected: "" }],
    });
    expect(yaml.steps).toEqual([{ wait: { ms: 2000 } }]);
    const form = caseYamlToForm(yaml);
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]?.action).toBe("等待 2 秒");
  });

  it("keeps 等待 2 秒 + expected on one card after save/load", () => {
    const yaml = formToCaseYaml({
      name: "t",
      slug: "t-wait-expect",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "step",
          action: "等待 2 秒",
          expected: "「名称」为「自动化测试-月度」的「任务列表」加 1",
        },
      ],
    });
    expect(yaml.steps).toEqual([
      { wait: { ms: 2000 } },
      { assert: "「名称」为「自动化测试-月度」的「任务列表」加 1" },
    ]);
    const form = caseYamlToForm(yaml);
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]?.action).toBe("等待 2 秒");
    expect(form.steps[0]?.expected).toBe(
      "「名称」为「自动化测试-月度」的「任务列表」加 1",
    );
  });
});

describe("scroll recognition", () => {
  it("importPlainTestCase maps 滚动 description to scroll yaml", () => {
    const sample = `
步骤 1
  - 步骤：打开新建弹窗
  - 期望结果：弹窗出现

步骤 2
  - 步骤：在弹窗表单区域向下滚动直到合同编号可见
  - 期望结果：（无）

步骤 3
  - 步骤：填写合同编号
  - 期望结果：保存按钮可点
`;
    const { form, warnings } = importPlainTestCase(sample, {
      name: "弹窗滚动",
    });
    const yaml = formToCaseYaml(form);
    expect(yaml.steps.some((s) => "scroll" in s)).toBe(true);
    const scroll = yaml.steps.find((s) => "scroll" in s) as {
      scroll: { target?: string; direction?: string; until?: string };
    };
    expect(scroll.scroll.direction).toBe("down");
    expect(scroll.scroll.until).toMatch(/合同编号/);
    expect(warnings.some((w) => w.includes("滚动"))).toBe(true);
  });

  it("parseScrollHint extracts container and until", () => {
    const h = parseScrollHint(
      "在「弹窗表单区域」中向下滚动，直到「合同编号」可见",
    );
    expect(h).not.toBeNull();
    expect(h!.scrollTarget).toContain("弹窗");
    expect(h!.scrollDirection).toBe("down");
    expect(h!.scrollUntil).toContain("合同编号");
  });

  it("parseScrollHint fills distance only for explicit px/像素", () => {
    const bare = parseScrollHint(
      "步骤 2 在弹窗向下滚动 400 直到合同编号可见",
    );
    expect(bare).not.toBeNull();
    expect(bare!.scrollDistance).toBe("");
    expect(bare!.scrollUntil).toContain("合同编号");

    const px = parseScrollHint("在弹窗向下滚动 400px 直到合同编号可见");
    expect(px!.scrollDistance).toBe(400);

    const han = parseScrollHint("在弹窗向下滚动 400像素");
    expect(han!.scrollDistance).toBe(400);

    const tooSmall = parseScrollHint("在弹窗向下滚动 20px");
    expect(tooSmall!.scrollDistance).toBe("");
  });

  it("formToCaseYaml omits default scrollType when until is set", () => {
    const yaml = formToCaseYaml({
      name: "t",
      slug: "t-scroll",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "scroll",
          action: "",
          expected: "",
          scrollTarget: "弹窗表单区域",
          scrollDirection: "down",
          scrollType: "singleAction",
          scrollDistance: "",
          scrollUntil: "合同编号",
        },
      ],
    });
    expect(yaml.steps).toEqual([
      {
        scroll: {
          target: "弹窗表单区域",
          direction: "down",
          until: "合同编号",
        },
      },
    ]);
  });

  it("formToCaseYaml keeps distance/scrollType on old assets", () => {
    const noUntil = formToCaseYaml({
      name: "t",
      slug: "t-old",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "scroll",
          action: "",
          expected: "",
          scrollTarget: "弹窗表单区域",
          scrollDirection: "down",
          scrollType: "singleAction",
          scrollDistance: 400,
          scrollUntil: "",
        },
      ],
    });
    expect(noUntil.steps).toEqual([
      {
        scroll: {
          target: "弹窗表单区域",
          direction: "down",
          scrollType: "singleAction",
          distance: 400,
        },
      },
    ]);

    const withUntilAndBottom = formToCaseYaml({
      name: "t",
      slug: "t-bottom",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "scroll",
          action: "",
          expected: "",
          scrollTarget: "弹窗",
          scrollDirection: "down",
          scrollType: "scrollToBottom",
          scrollDistance: 800,
          scrollUntil: "金额",
        },
      ],
    });
    expect(withUntilAndBottom.steps[0]).toEqual({
      scroll: {
        target: "弹窗",
        direction: "down",
        scrollType: "scrollToBottom",
        distance: 800,
        until: "金额",
      },
    });
  });

  it("round-trips old yaml that already has distance and scrollType", () => {
    const original = {
      name: "旧滚动",
      slug: "old-scroll",
      preconditions: ["session.ready"],
      steps: [
        {
          key: "1",
          kind: "scroll" as const,
          action: "",
          expected: "",
          scrollTarget: "弹窗表单区域",
          scrollDirection: "down" as const,
          scrollType: "singleAction" as const,
          scrollDistance: 400,
          scrollUntil: "",
        },
      ],
    };
    const yaml = formToCaseYaml(original);
    const back = caseYamlToForm(yaml);
    const again = formToCaseYaml(back);
    expect(again.steps).toEqual(yaml.steps);
    expect(again.steps[0]).toMatchObject({
      scroll: {
        scrollType: "singleAction",
        distance: 400,
      },
    });
  });
});

describe("expandDropdownVerifySteps", () => {
  it("keeps dualSwitch without exact options as original (no fake pick)", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [
        {
          key: "1",
          kind: "step",
          action: "展开生成任务的中心下拉，再改选另一项目",
          expected: "中心字典刷新",
        },
      ],
    });
    expandDropdownVerifySteps(form);
    const yaml = formToCaseYaml(form);
    const blob = JSON.stringify(yaml.steps);
    expect(blob).not.toContain("选择一个可选值");
    expect(blob).not.toContain("打开并选择一个选项");
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]!.action).toContain("展开生成任务的中心下拉");
  });

  it("rewrites single-phase dictionary verify with quoted option to canonical select", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [
        {
          key: "1",
          kind: "step",
          action: "展开「化合物」下拉，选择「A1」",
          expected: "化合物下拉选项可见",
        },
      ],
    });
    expandDropdownVerifySteps(form);
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]!.action).toBe("将「化合物」选择为「A1」");
    expect(parseDropdownAct(form.steps[0]!.action)).toEqual({
      field: "化合物",
      options: ["A1"],
    });
    const yaml = formToCaseYaml(form);
    const blob = JSON.stringify(yaml.steps);
    expect(blob).not.toContain("打开并选择一个选项");
    expect(blob).not.toContain("选择一个可选值");
  });
});
