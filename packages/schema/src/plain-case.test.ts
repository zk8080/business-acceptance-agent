import { describe, expect, it } from "vitest";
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
      { act: "点击「提交」" },
      { assert: "提示成功" },
    ]);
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
  it("splits dictionary assert into open-dropdown then assert", () => {
    const form = emptyCaseForm({
      name: "t",
      slug: "t",
      steps: [
        {
          key: "1",
          kind: "step",
          action:
            "类型选「按项目」，项目选试验编号 A，展开「生成任务的中心」下拉，再改选另一项目 B",
          expected: "中心字典为所选项目下的中心编号；切换项目后中心字典刷新",
        },
      ],
    });
    expandDropdownVerifySteps(form);
    const yaml = formToCaseYaml(form);
    const acts = yaml.steps.filter((s) => "act" in s) as { act: string }[];
    const asserts = yaml.steps.filter((s) => "assert" in s) as {
      assert: string;
    }[];
    // open+select merged: two select-in-dropdown acts around a project switch
    expect(
      acts.filter((a) => a.act.includes("中心") && a.act.includes("打开")).length,
    ).toBeGreaterThanOrEqual(2);
    expect(acts.some((a) => a.act.includes("改选") || a.act.includes("切换"))).toBe(
      true,
    );
    expect(asserts.length).toBeGreaterThanOrEqual(2);
  });
});
