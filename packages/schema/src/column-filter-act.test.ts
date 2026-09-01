import { describe, expect, it } from "vitest";
import {
  parseColumnFilterAct,
  rewriteOralColumnFilter,
} from "./column-filter-act.js";

describe("parseColumnFilterAct", () => {
  it("parses 点击/点开/打开 「列」列筛选", () => {
    expect(parseColumnFilterAct("点击「导出类型」列筛选")).toEqual({
      column: "导出类型",
    });
    expect(parseColumnFilterAct("点开「导出类型」列筛选")).toEqual({
      column: "导出类型",
    });
    expect(parseColumnFilterAct("打开「化合物」列筛选")).toEqual({
      column: "化合物",
    });
    expect(parseColumnFilterAct("再次点击「化合物」列筛选")).toEqual({
      column: "化合物",
    });
  });

  it("rejects 漏斗图标 without a column, extra prose, and 任意", () => {
    expect(parseColumnFilterAct("点击「漏斗图标」")).toBeNull();
    expect(parseColumnFilterAct("点击「导出类型」列头的漏斗图标")).toBeNull();
    expect(parseColumnFilterAct("点击任意一个列筛选")).toBeNull();
    expect(parseColumnFilterAct("将「导出类型」选择为「周度存档」")).toBeNull();
  });
});

describe("rewriteOralColumnFilter", () => {
  it("rewrites 列头漏斗口语 to catalog", () => {
    expect(rewriteOralColumnFilter("点击「导出类型」列头的漏斗图标")).toBe(
      "点击「导出类型」列筛选",
    );
    expect(rewriteOralColumnFilter("再次点击「导出类型」列头的漏斗图标")).toBe(
      "点击「导出类型」列筛选",
    );
    expect(rewriteOralColumnFilter("点击「导出类型」列头右侧的漏斗筛选图标")).toBe(
      "点击「导出类型」列筛选",
    );
  });

  it("does not invent a column for 漏斗图标 or rewrite catalog", () => {
    expect(rewriteOralColumnFilter("点击「漏斗图标」")).toBeNull();
    expect(rewriteOralColumnFilter("点击「导出类型」列筛选")).toBeNull();
    expect(rewriteOralColumnFilter("点击「确定」")).toBeNull();
  });
});
