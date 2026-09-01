import { describe, expect, it } from "vitest";
import { parseCheckboxAct } from "./checkbox-act.js";

describe("parseCheckboxAct", () => {
  it("parses 勾选「邮件」", () => {
    expect(parseCheckboxAct("勾选「邮件」")).toEqual({
      options: ["邮件"],
      checked: true,
    });
  });

  it("parses scoped group + option", () => {
    expect(parseCheckboxAct("在「汇总文件要求」中勾选「邮件」")).toEqual({
      group: "汇总文件要求",
      options: ["邮件"],
      checked: true,
    });
  });

  it("parses several exact options in one sentence", () => {
    expect(parseCheckboxAct("勾选「邮件」和「递交信」")).toEqual({
      options: ["邮件", "递交信"],
      checked: true,
    });
    expect(
      parseCheckboxAct("在「汇总文件要求」中勾选「邮件」、「递交信」和「汇总表」"),
    ).toEqual({
      group: "汇总文件要求",
      options: ["邮件", "递交信", "汇总表"],
      checked: true,
    });
  });

  it("parses 取消勾选", () => {
    expect(parseCheckboxAct("取消勾选「递交信」")).toEqual({
      options: ["递交信"],
      checked: false,
    });
  });

  it("does not treat 点击「邮件」 as a checkbox act", () => {
    expect(parseCheckboxAct("点击「邮件」")).toBeNull();
  });
});
