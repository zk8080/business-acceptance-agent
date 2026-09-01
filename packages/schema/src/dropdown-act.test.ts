import { describe, expect, it } from "vitest";
import { parseDropdownAct } from "./dropdown-act.js";

describe("parseDropdownAct", () => {
  it("parses 类型选择为 quoted option", () => {
    expect(parseDropdownAct("在弹框中将类型选择为「按项目生成中心任务」")).toEqual({
      field: "类型",
      options: ["按项目生成中心任务"],
    });
  });

  it("parses 类型切换为 / 切回", () => {
    expect(parseDropdownAct("将类型切换为「按化合物生成中心任务」")).toEqual({
      field: "类型",
      options: ["按化合物生成中心任务"],
    });
    expect(parseDropdownAct("将类型切回「按项目生成中心任务」")).toEqual({
      field: "类型",
      options: ["按项目生成中心任务"],
    });
  });

  it("parses 操作选择框 + 试验编号", () => {
    expect(
      parseDropdownAct(
        "在弹窗中操作「项目」选择框：打开选项并明确选择试验编号 219606",
      ),
    ).toEqual({ field: "项目", options: ["219606"] });
  });

  it("parses 操作选择框 + 中心编号 without a space", () => {
    expect(
      parseDropdownAct(
        "在弹窗中操作「生成任务的中心」选择框：打开选项并明确选择中心编号271183",
      ),
    ).toEqual({ field: "生成任务的中心", options: ["271183"] });
  });

  it("parses several exact options like checkbox multi", () => {
    expect(parseDropdownAct("将「化合物」选择为「甲」和「乙」")).toEqual({
      field: "化合物",
      options: ["甲", "乙"],
    });
    expect(
      parseDropdownAct("在弹窗中操作「化合物」选择框：选择「甲」、「乙」"),
    ).toEqual({
      field: "化合物",
      options: ["甲", "乙"],
    });
  });

  it("rejects first-visible / unnamed multi / filter-without-name", () => {
    expect(
      parseDropdownAct(
        "在弹窗中操作「生成任务的中心」选择框：打开选项并选择列表中第一个可见的中心编号",
      ),
    ).toBeNull();
    expect(
      parseDropdownAct(
        "在弹窗中操作「化合物」选择框：打开选项，可筛选后选择至少两个不同的化合物",
      ),
    ).toBeNull();
    expect(
      parseDropdownAct("在弹窗中操作「接收方角色」选择框：选择任意一个角色"),
    ).toBeNull();
    expect(
      parseDropdownAct("在弹窗中操作「化合物」选择框：打开选项，可筛选后选择"),
    ).toBeNull();
    expect(
      parseDropdownAct("类型选「按项目」，所有字段留空，点击「保存」"),
    ).toBeNull();
  });
});
