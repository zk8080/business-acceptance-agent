import { describe, expect, it } from "vitest";
import {
  parseRowActionClick,
  rewriteOralRowAction,
} from "./row-action-act.js";

describe("parseRowActionClick", () => {
  it("parses catalog 点击「列」为「值」的「操作」", () => {
    expect(
      parseRowActionClick("点击「名称」为「自动化测试-周度」的「删除」"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-周度",
      action: "删除",
    });
    expect(
      parseRowActionClick("点开「化合物」是「A10」的「下载」"),
    ).toEqual({
      column: "化合物",
      value: "A10",
      action: "下载",
    });
    expect(
      parseRowActionClick("单击「名称」等于「自动化测试-月度」的「编辑」图标"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-月度",
      action: "编辑",
    });
  });

  it("parses 行的 / 这一行的", () => {
    expect(
      parseRowActionClick("点击「名称」为「自动化测试-周度」行的「删除」"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-周度",
      action: "删除",
    });
    expect(
      parseRowActionClick(
        "点击「名称」为「自动化测试-周度」这一行的「删除」",
      ),
    ).toEqual({
      column: "名称",
      value: "自动化测试-周度",
      action: "删除",
    });
  });

  it("collapses whitespace in the cell value, keeps punctuation", () => {
    expect(
      parseRowActionClick("点击「名称」为「自动化测试 - 周度」的「删除」"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-周度",
      action: "删除",
    });
  });

  it("rejects quoted click, first-row, 任意, and 列筛选", () => {
    expect(parseRowActionClick("点击「删除」")).toBeNull();
    expect(parseRowActionClick("点击「保存」")).toBeNull();
    expect(parseRowActionClick("点击列表第一行「删除」")).toBeNull();
    expect(
      parseRowActionClick("点击「名称」为任意一个的「删除」"),
    ).toBeNull();
    expect(parseRowActionClick("点击「导出类型」列筛选")).toBeNull();
    expect(
      parseRowActionClick("将「名称」输入为「自动化测试-周度」"),
    ).toBeNull();
  });
});

describe("rewriteOralRowAction", () => {
  it("rewrites 等于/行的/图标 to catalog", () => {
    expect(
      rewriteOralRowAction(
        "点击「名称」等于「自动化测试-周度」的「删除」图标",
      ),
    ).toBe("点击「名称」为「自动化测试-周度」的「删除」");
    expect(
      rewriteOralRowAction("点击「名称」为「自动化测试-周度」行的「删除」"),
    ).toBe("点击「名称」为「自动化测试-周度」的「删除」");
  });

  it("does not rewrite catalog or unrelated clicks", () => {
    expect(
      rewriteOralRowAction("点击「名称」为「自动化测试-周度」的「删除」"),
    ).toBeNull();
    expect(rewriteOralRowAction("点击「删除」")).toBeNull();
    expect(rewriteOralRowAction("点击列表第一行「删除」")).toBeNull();
    expect(rewriteOralRowAction("点击「保存」")).toBeNull();
  });
});
