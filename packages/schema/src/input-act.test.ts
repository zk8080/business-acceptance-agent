import { describe, expect, it } from "vitest";
import {
  isFilterSearchField,
  isSearchInputField,
  isSearchSubmitRef,
  parseInputAct,
  rewriteOralFilterSearch,
} from "./input-act.js";
import { parseDateAct } from "./date-act.js";
import { parseDropdownAct } from "./dropdown-act.js";

describe("parseInputAct", () => {
  it("parses 输入为 with quoted field and value", () => {
    expect(parseInputAct("将「名称」输入为「自动化测试-周度」")).toEqual({
      field: "名称",
      text: "自动化测试-周度",
    });
    expect(parseInputAct('将「名称」输入为"月度"')).toEqual({
      field: "名称",
      text: "月度",
    });
  });

  it("parses 清空", () => {
    expect(parseInputAct("将「描述」清空")).toEqual({
      field: "描述",
      text: "",
    });
    expect(parseInputAct("将「名称」输入为「」")).toEqual({
      field: "名称",
      text: "",
    });
  });

  it("does not steal date 填 or dropdown 选择为", () => {
    expect(parseInputAct("将「报告日期」填 2026-07-01")).toBeNull();
    expect(parseDateAct("将「报告日期」填 2026-07-01")).not.toBeNull();
    expect(parseInputAct("将「导出类型」选择为「周度存档」")).toBeNull();
    expect(parseDropdownAct("将「导出类型」选择为「周度存档」")).not.toBeNull();
    expect(parseInputAct("将「名称」填「自动化测试」")).toBeNull();
    expect(parseInputAct("在「名称」输入框中输入“自动化测试-周度”")).toBeNull();
  });

  it("rejects compound / unnamed fills", () => {
    expect(parseInputAct("将「名称」输入为「甲」然后点击「保存」")).toBeNull();
    expect(parseInputAct("填写合同编号")).toBeNull();
    expect(parseInputAct("将名称输入为自动化测试")).toBeNull();
  });

  it("treats 搜索框 as a search widget name, not a form-item label", () => {
    expect(parseInputAct("将「搜索框」输入为「自动化测试-周度」")).toEqual({
      field: "搜索框",
      text: "自动化测试-周度",
    });
    expect(isSearchInputField("搜索框")).toBe(true);
    expect(isSearchInputField("名称")).toBe(false);
  });

  it("parses 筛选项搜索 inside the column-filter panel", () => {
    expect(parseInputAct("将「筛选项搜索」输入为「A10」")).toEqual({
      field: "筛选项搜索",
      text: "A10",
    });
    expect(parseInputAct("将「在筛选项中搜索」输入为「A10」")).toEqual({
      field: "在筛选项中搜索",
      text: "A10",
    });
    expect(parseInputAct("在「在筛选项中搜索」输入「A10」")).toEqual({
      field: "在筛选项中搜索",
      text: "A10",
    });
    expect(parseInputAct("在筛选项中搜索「A10」")).toEqual({
      field: "筛选项搜索",
      text: "A10",
    });
    expect(parseInputAct("将「筛选项搜索」清空")).toEqual({
      field: "筛选项搜索",
      text: "",
    });
    expect(isFilterSearchField("筛选项搜索")).toBe(true);
    expect(isFilterSearchField("在筛选项中搜索")).toBe(true);
    expect(isFilterSearchField("搜索框")).toBe(false);
    expect(rewriteOralFilterSearch("在「在筛选项中搜索」输入「A10」")).toBe(
      "将「筛选项搜索」输入为「A10」",
    );
  });

  it("treats 搜索图标 / 搜索按钮 as the search submit control", () => {
    expect(isSearchSubmitRef("搜索图标")).toBe(true);
    expect(isSearchSubmitRef("搜索按钮")).toBe(true);
    expect(isSearchSubmitRef("检索图标")).toBe(true);
    expect(isSearchSubmitRef("查询按钮")).toBe(true);
    expect(isSearchSubmitRef("搜索")).toBe(false);
    expect(isSearchSubmitRef("保存")).toBe(false);
  });
});
