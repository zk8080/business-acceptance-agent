import { describe, expect, it } from "vitest";
import {
  CANONICAL_CATALOG,
  canonicalCatalogPrompt,
} from "./canonical-catalog.js";
import { compileGate } from "./compile-gate.js";

describe("canonical catalog", () => {
  it("every example passes compileGate", () => {
    for (const entry of CANONICAL_CATALOG) {
      const s = entry.step;
      const gate = compileGate({
        key: entry.id,
        kind: s.kind ?? "step",
        action: s.action ?? "",
        expected: s.expected ?? "",
        scrollTarget: s.scrollTarget,
        scrollDirection: s.scrollDirection,
        scrollUntil: s.scrollUntil,
      });
      expect(gate.ok, `${entry.id}: ${gate.vetoReason ?? gate.preview.hint}`).toBe(
        true,
      );
      expect(gate.preview.backend).toBe("playwright");
    }
  });

  it("prompt lists catalog sentences and forbids stripping time", () => {
    const p = canonicalCatalogPrompt();
    expect(p).toContain("将「化合物」选择为「A1」和「A10」");
    expect(p).toContain("点击「搜索图标」");
    expect(p).toContain("点击「导出类型」列筛选");
    expect(p).toContain("点击「名称」为「自动化测试-周度」的「删除」");
    expect(p).toContain("不要写 点击「删除」或 点击列表第一行「删除」");
    expect(p).toContain("「名称」为「自动化测试-月度」的「任务列表」加 1");
    expect(p).toContain("不要写成表单");
    expect(p).toContain("将「筛选项搜索」输入为「A10」");
    expect(p).toContain("不要写 点击「漏斗图标」");
    expect(p).toContain("只填不提交");
    expect(p).toContain("列表「名称」均含");
    expect(p).toContain("列表「名称」不只含");
    expect(p).toContain("列表「导出类型」均为");
    expect(p).toContain("不要写「恢复全量列表」");
    expect(p).toContain("将「报告日期」填");
    expect(p).toContain("将「开始时间」填 2026-08-24 10:00:00");
    expect(p).toContain("等待 2 秒");
    expect(p).toContain("禁止收成单日");
    expect(p).toContain("开始填");
    expect(p).toContain("kind=scroll + until");
    expect(p).toContain("distance 恒为 null");
    expect(p).toMatch(/不要输出 scrollType/);
    expect(p).toContain("禁止收成");
    expect(p).not.toContain("任意一个可见的试验编号");
  });
});
