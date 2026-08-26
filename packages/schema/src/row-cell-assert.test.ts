import { describe, expect, it } from "vitest";
import { parseFieldStateAssert } from "./field-state.js";
import {
  formatRowCellAssert,
  parseRowCellAssert,
  rewriteOralRowCellAssert,
} from "./row-cell-assert.js";

describe("parseRowCellAssert", () => {
  it("parses catalog 加 N and 为 N", () => {
    expect(
      parseRowCellAssert("「名称」为「自动化测试-月度」的「任务列表」加 1"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-月度",
      target: "任务列表",
      mode: "add",
      delta: 1,
    });
    expect(
      parseRowCellAssert("「名称」为「自动化测试-月度」的「任务列表」为 1"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-月度",
      target: "任务列表",
      mode: "eq",
      expected: "1",
    });
  });

  it("parses oral 任务列表数字加1", () => {
    expect(
      parseRowCellAssert("「名称」为「自动化测试-月度」的任务列表数字加1"),
    ).toEqual({
      column: "名称",
      value: "自动化测试-月度",
      target: "任务列表",
      mode: "add",
      delta: 1,
    });
  });

  it("rejects first-row / 任意 / form-field / 加 0", () => {
    expect(parseRowCellAssert("列表第一行「任务列表」为 0")).toBeNull();
    expect(
      parseRowCellAssert("「名称」为任意一个的「任务列表」加 1"),
    ).toBeNull();
    expect(parseRowCellAssert("「生成任务类型」为「汇总分发」且不可改")).toBeNull();
    expect(
      parseRowCellAssert("「名称」为「自动化测试-月度」的「任务列表」加 0"),
    ).toBeNull();
  });
});

describe("rewriteOralRowCellAssert", () => {
  it("rewrites 数字加1 to catalog", () => {
    expect(
      rewriteOralRowCellAssert("「名称」为「自动化测试-月度」的任务列表数字加1"),
    ).toBe("「名称」为「自动化测试-月度」的「任务列表」加 1");
    expect(
      rewriteOralRowCellAssert("「名称」为「自动化测试-月度」的「任务列表」加 1"),
    ).toBeNull();
  });
});

describe("formatRowCellAssert", () => {
  it("quotes non-numeric eq values", () => {
    expect(
      formatRowCellAssert({
        column: "名称",
        value: "自动化测试-月度",
        target: "导出类型",
        mode: "eq",
        expected: "月度存档",
      }),
    ).toBe("「名称」为「自动化测试-月度」的「导出类型」为「月度存档」");
  });
});

describe("parseFieldStateAssert vs row cell", () => {
  it("does not treat 任务列表数字加1 as a form field", () => {
    expect(
      parseFieldStateAssert("「名称」为「自动化测试-月度」的任务列表数字加1"),
    ).toBeNull();
    expect(
      parseFieldStateAssert("「名称」为「自动化测试-月度」的「任务列表」加 1"),
    ).toBeNull();
    expect(parseFieldStateAssert("「生成任务类型」为「汇总分发」且不可改")).toEqual(
      {
        name: "生成任务类型",
        value: "汇总分发",
        disabled: true,
      },
    );
  });
});
