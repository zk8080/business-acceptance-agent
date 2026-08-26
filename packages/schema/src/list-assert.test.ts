import { describe, expect, it } from "vitest";
import {
  parseListFilterAssert,
  rewriteOralListFilter,
} from "./list-assert.js";

describe("parseListFilterAssert", () => {
  it("parses 均含 / 不只含 / 分页", () => {
    expect(parseListFilterAssert("列表「名称」均含「自动化测试-周度」")).toEqual({
      contains: {
        column: "名称",
        needle: "自动化测试-周度",
        mode: "all",
      },
    });
    expect(
      parseListFilterAssert("列表「名称」不只含「自动化测试-周度」"),
    ).toEqual({
      contains: {
        column: "名称",
        needle: "自动化测试-周度",
        mode: "not_all",
      },
    });
    expect(parseListFilterAssert("分页在第 1 页")).toEqual({ page: 1 });
  });

  it("parses 均为 as an exact set of at least two values", () => {
    expect(
      parseListFilterAssert("列表「导出类型」均为「周度存档」或「月度存档」"),
    ).toEqual({
      inSet: {
        column: "导出类型",
        values: ["周度存档", "月度存档"],
      },
    });
    expect(
      parseListFilterAssert(
        "列表「导出类型」均为「周度存档」或「月度存档」；分页在第 1 页",
      ),
    ).toEqual({
      inSet: {
        column: "导出类型",
        values: ["周度存档", "月度存档"],
      },
      page: 1,
    });
    expect(
      parseListFilterAssert("列表「导出类型」均为「周度存档」"),
    ).toBeNull();
    expect(
      parseListFilterAssert(
        "列表「导出类型」均含「周度存档」；列表「导出类型」均为「周度存档」或「月度存档」",
      ),
    ).toBeNull();
  });

  it("parses combined 均含 plus page", () => {
    expect(
      parseListFilterAssert(
        "列表「名称」均含「自动化测试-周度」；分页在第 1 页",
      ),
    ).toEqual({
      contains: {
        column: "名称",
        needle: "自动化测试-周度",
        mode: "all",
      },
      page: 1,
    });
    expect(
      parseListFilterAssert(
        "列表「名称」均含「自动化测试-周度」，分页在第 1 页",
      ),
    ).toEqual({
      contains: {
        column: "名称",
        needle: "自动化测试-周度",
        mode: "all",
      },
      page: 1,
    });
  });

  it("rejects first-row / 任意 / two contains clauses", () => {
    expect(parseListFilterAssert("列表第一行「任务列表」为 0")).toBeNull();
    expect(parseListFilterAssert("恢复全量列表")).toBeNull();
    expect(
      parseListFilterAssert("列表「名称」均含任意一个「周度」"),
    ).toBeNull();
    expect(
      parseListFilterAssert(
        "列表「名称」均含「甲」；列表「名称」不只含「甲」",
      ),
    ).toBeNull();
  });
});

describe("rewriteOralListFilter", () => {
  const prev = [
    "将「搜索框」输入为「自动化测试-周度」",
    "点击「搜索图标」",
  ];

  it("rewrites 该关键字 + 分页 using last search fill", () => {
    expect(
      rewriteOralListFilter(
        "列表只剩名称含该关键字的行，分页回到第 1 页",
        prev,
      ),
    ).toBe("列表「名称」均含「自动化测试-周度」；分页在第 1 页");
  });

  it("rewrites 恢复全量列表 using last non-empty search fill", () => {
    expect(
      rewriteOralListFilter("恢复全量列表", [
        ...prev,
        "将「搜索框」清空",
        "点击「搜索图标」",
      ]),
    ).toBe("列表「名称」不只含「自动化测试-周度」");
  });

  it("does not invent a keyword", () => {
    expect(rewriteOralListFilter("恢复全量列表", ["点击「搜索图标」"])).toBeNull();
    expect(parseListFilterAssert("列表「名称」均含「自动化测试-周度」")).not.toBeNull();
    expect(
      rewriteOralListFilter("列表「名称」均含「自动化测试-周度」", prev),
    ).toBeNull();
  });
});
