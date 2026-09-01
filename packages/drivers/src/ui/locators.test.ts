import { describe, expect, it, vi } from "vitest";
import type { Locator } from "playwright-core";
import {
  extractQuotedName,
  extractUntilRef,
  isDismissControlRef,
  literalClickInstruction,
  looseNameRe,
  parseUrlSentence,
  routeAct,
  routeAssert,
  routeInputTarget,
  routeWaitFor,
  visibleCount,
} from "./locators.js";

describe("extractQuotedName (act — keep VIS_SUFFIX words)", () => {
  it("keeps 显示 inside quotes", () => {
    expect(extractQuotedName("点击「显示」")).toBe("显示");
  });

  it("keeps 字段 inside quotes", () => {
    expect(extractQuotedName("点击「更多字段」")).toBe("更多字段");
  });

  it("extracts and normalizes quoted act names", () => {
    expect(extractQuotedName("点击「保存」")).toBe("保存");
    expect(extractQuotedName('点击"保存"')).toBe("保存");
    expect(extractQuotedName("点击【保存】")).toBe("保存");
    expect(extractQuotedName("点击「 保存 」")).toBe("保存");
  });

  it("returns null without a quoted name", () => {
    expect(extractQuotedName("点击保存")).toBeNull();
    expect(extractQuotedName("合同编号字段可见")).toBeNull();
  });
});

describe("extractUntilRef (until/assert/input — strip VIS_SUFFIX)", () => {
  it("strips 字段可见 from unquoted until text", () => {
    expect(extractUntilRef("合同编号字段可见")).toBe("合同编号");
  });

  it("strips visibility/field suffixes", () => {
    expect(extractUntilRef("合同编号可见")).toBe("合同编号");
    expect(extractUntilRef("合同编号出现")).toBe("合同编号");
    expect(extractUntilRef("合同编号显示")).toBe("合同编号");
    expect(extractUntilRef("合同编号能看到")).toBe("合同编号");
    expect(extractUntilRef("合同编号表单项")).toBe("合同编号");
    expect(extractUntilRef("合同编号输入框")).toBe("合同编号");
    expect(extractUntilRef("合同编号字段")).toBe("合同编号");
  });

  it("prefers quotes then strips suffix on the capture only", () => {
    expect(extractUntilRef("「合同编号」可见")).toBe("合同编号");
    expect(extractUntilRef("「合同编号字段」可见")).toBe("合同编号");
    expect(extractUntilRef("合同编号")).toBe("合同编号");
  });

  it("does not re-require quotes on an unquoted capture", () => {
    expect(extractUntilRef("合同编号")).toBe("合同编号");
  });

  it("returns null when only a suffix remains or text is too long", () => {
    expect(extractUntilRef("可见")).toBeNull();
    expect(extractUntilRef("字段")).toBeNull();
    expect(extractUntilRef("")).toBeNull();
    expect(extractUntilRef("甲".repeat(41))).toBeNull();
  });
});

describe("extractQuotedName vs extractUntilRef", () => {
  it("does not strip 显示/字段 for act quotes", () => {
    expect(extractQuotedName("点击「显示」")).toBe("显示");
    expect(extractUntilRef("点击「显示」")).toBeNull();
    expect(extractQuotedName("点击「更多字段」")).toBe("更多字段");
    expect(extractUntilRef("点击「更多字段」")).toBe("更多");
  });
});

describe("visibleCount", () => {
  it("counts via filter({ visible: true }), not bare locator.count", async () => {
    const count = vi.fn(async () => 1);
    const filter = vi.fn((opts: { visible: boolean }) => {
      expect(opts).toEqual({ visible: true });
      return { count };
    });
    const loc = { filter } as unknown as Locator;
    await expect(visibleCount(loc)).resolves.toBe(1);
    expect(filter).toHaveBeenCalledOnce();
    expect(count).toHaveBeenCalledOnce();
  });
});

/** Quoted-click corpus: tryDom = attempt DOM; otherwise VL with no DOM attempt. */
const ACT_CORPUS: Array<{
  n: number;
  input: string;
  tryDom: boolean;
  ref?: string;
}> = [
  { n: 1, input: "点击「保存」", tryDom: true, ref: "保存" },
  { n: 2, input: "点开「新建」", tryDom: true, ref: "新建" },
  { n: 3, input: "单击「确定」", tryDom: true, ref: "确定" },
  { n: 4, input: "按下「提交」", tryDom: true, ref: "提交" },
  { n: 5, input: "点击保存", tryDom: false },
  { n: 6, input: "点击「保存」然后点击「取消」", tryDom: false },
  { n: 7, input: "在弹窗中，点击「保存」", tryDom: false },
  { n: 8, input: "打开并选择「项目」", tryDom: false },
  { n: 9, input: "展开「生成任务的中心」下拉并选择", tryDom: false },
  { n: 10, input: "点击「保存」和「取消」", tryDom: false },
  { n: 11, input: "如果出现「保存」则点击", tryDom: false },
  { n: 12, input: "点击「生成任务的项目」", tryDom: true, ref: "生成任务的项目" },
  { n: 13, input: "搜索并选择多个选项", tryDom: false },
  { n: 14, input: "点击「 保存 」", tryDom: true, ref: "保存" },
  { n: 15, input: "hover「更多」", tryDom: false },
  { n: 16, input: "双击「行」", tryDom: false },
  { n: 17, input: "点击「确定」按钮", tryDom: true, ref: "确定" },
  { n: 18, input: "点击「显示」", tryDom: true, ref: "显示" },
  { n: 19, input: "点击「更多字段」", tryDom: true, ref: "更多字段" },
  { n: 20, input: "点击「搜索图标」", tryDom: true, ref: "搜索图标" },
  { n: 21, input: "点击「导出类型」列筛选", tryDom: false },
  { n: 22, input: "点击「漏斗图标」", tryDom: true, ref: "漏斗图标" },
];

describe("looseNameRe / literalClickInstruction", () => {
  it("matches antd spaced two-char buttons", () => {
    expect(looseNameRe("保存").test("保存")).toBe(true);
    expect(looseNameRe("保存").test("保 存")).toBe(true);
    expect(looseNameRe("保存").test(" 保  存 ")).toBe(true);
    expect(looseNameRe("保存").test("保存在")).toBe(false);
    expect(looseNameRe("取消").test("取 消")).toBe(true);
  });

  it("tells VL a quoted click is one tap, not save-succeeded", () => {
    expect(literalClickInstruction("保存")).toMatch(/只点击/);
    expect(literalClickInstruction("保存")).toMatch(/不要重试/);
  });

  it("treats 保存/取消 as dismiss controls", () => {
    expect(isDismissControlRef("保存")).toBe(true);
    expect(isDismissControlRef("取 消")).toBe(true);
    expect(isDismissControlRef("生成任务")).toBe(false);
  });
});

describe("routeAct quoted-click corpus", () => {
  it.each(ACT_CORPUS)("$n $input", ({ input, tryDom, ref }) => {
    const routed = routeAct(input);
    expect(routed.tryDom).toBe(tryDom);
    if (tryDom) {
      expect(routed).toEqual({ tryDom: true, ref });
    }
  });

  it("quoted 显示/字段 stay intact (extractQuotedName, not VIS_SUFFIX)", () => {
    expect(routeAct("点击「显示」")).toEqual({ tryDom: true, ref: "显示" });
    expect(extractQuotedName("点击「显示」")).toBe("显示");
    expect(routeAct("点击「更多字段」")).toEqual({
      tryDom: true,
      ref: "更多字段",
    });
    expect(extractQuotedName("点击「更多字段」")).toBe("更多字段");
  });
});

describe("routeAssert / routeWaitFor visibility and URL corpus", () => {
  it("quoted visibility is pw and strips 字段 via extractUntilRef", () => {
    expect(routeAssert("「合同编号」可见")).toEqual({
      tryDom: true,
      kind: "visible",
      ref: "合同编号",
    });
    expect(routeAssert("「合同编号字段」可见")).toEqual({
      tryDom: true,
      kind: "visible",
      ref: "合同编号",
    });
    expect(routeAssert("出现「成功」")).toEqual({
      tryDom: true,
      kind: "visible",
      ref: "成功",
    });
    expect(routeAssert("「保存」消失")).toEqual({
      tryDom: true,
      kind: "hidden",
      ref: "保存",
    });
    expect(routeWaitFor("「合同编号」可见")).toEqual(routeAssert("「合同编号」可见"));
  });

  it("unquoted visibility / prose is vl", () => {
    expect(routeAssert("合同编号可见").tryDom).toBe(false);
    expect(routeAssert("出现成功提示").tryDom).toBe(false);
    expect(routeAssert("布局不错").tryDom).toBe(false);
    expect(routeAssert("「生成任务类型」为「汇总分发」且不可改")).toEqual({
      tryDom: true,
      kind: "field-state",
      field: {
        name: "生成任务类型",
        value: "汇总分发",
        disabled: true,
      },
    });
    expect(
      routeAssert("「名称」为「自动化测试-月度」的任务列表数字加1").tryDom,
    ).toBe(false);
  });

  it("URL sentences and bare paths are pw", () => {
    expect(routeAssert("地址包含 /tasks")).toEqual({
      tryDom: true,
      kind: "url",
      pattern: "**/tasks**",
    });
    expect(routeWaitFor("地址包含 /tasks")).toEqual({
      tryDom: true,
      kind: "url",
      pattern: "**/tasks**",
    });
    expect(routeAssert("页面地址为 /tasks")).toEqual({
      tryDom: true,
      kind: "url",
      pattern: "**/tasks",
    });
    expect(routeAssert("URL是 https://example.com/x")).toEqual({
      tryDom: true,
      kind: "url",
      pattern: "https://example.com/x",
    });
    expect(routeAssert("/tasks")).toEqual({
      tryDom: true,
      kind: "url",
      pattern: "**/tasks",
    });
  });
});

describe("parseUrlSentence", () => {
  it("maps 包含 to **path** and 为/是 to **path or exact", () => {
    expect(parseUrlSentence("地址包含 /tasks")).toEqual({
      pattern: "**/tasks**",
    });
    expect(parseUrlSentence("路径为 /foo")).toEqual({ pattern: "**/foo" });
    expect(parseUrlSentence("页面URL是 /bar")).toEqual({ pattern: "**/bar" });
    expect(parseUrlSentence("/only")).toEqual({ pattern: "**/only" });
  });
});

describe("routeInputTarget", () => {
  it("allows unquoted short targets and strips VIS_SUFFIX", () => {
    expect(routeInputTarget("合同编号")).toEqual({
      tryDom: true,
      ref: "合同编号",
    });
    expect(routeInputTarget("合同编号字段可见")).toEqual({
      tryDom: true,
      ref: "合同编号",
    });
  });

  it("rejects 然后 / 下拉 / over-long targets", () => {
    expect(routeInputTarget("然后填合同编号").tryDom).toBe(false);
    expect(routeInputTarget("项目下拉").tryDom).toBe(false);
    expect(routeInputTarget("甲".repeat(41)).tryDom).toBe(false);
  });
});
