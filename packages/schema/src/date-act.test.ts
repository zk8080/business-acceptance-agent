import { describe, expect, it } from "vitest";
import { parseDateAct, parseDateRangeAct } from "./date-act.js";

describe("parseDateAct", () => {
  it("parses RangePicker 开始填 / 结束填", () => {
    expect(
      parseDateAct(
        "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10（开始早于结束）",
      ),
    ).toEqual({
      kind: "range",
      field: "个例任务分发时间",
      start: "2026-07-01",
      end: "2026-07-10",
    });
  });

  it("parses single DatePicker 填 ISO", () => {
    expect(parseDateAct("将「报告日期」填 2026-07-01")).toEqual({
      kind: "single",
      field: "报告日期",
      date: "2026-07-01",
    });
    expect(parseDateAct("将「Day0」填写 2026-01-31")).toEqual({
      kind: "single",
      field: "Day0",
      date: "2026-01-31",
    });
    expect(parseDateAct("把「首次报告日期」选择 2026-08-19")).toEqual({
      kind: "single",
      field: "首次报告日期",
      date: "2026-08-19",
    });
  });

  it("does not steal dropdown 选择为", () => {
    expect(parseDateAct("将「类型」选择为「按项目生成中心任务」")).toBeNull();
  });

  it("parses DateTime YYYY-MM-DD HH:mm:ss (HH:mm pads seconds)", () => {
    expect(parseDateAct("将「开始时间」填 2026-08-24 10:00:00")).toEqual({
      kind: "single",
      field: "开始时间",
      date: "2026-08-24",
      time: "10:00:00",
    });
    expect(parseDateAct("将「结束时间」选择 2026-08-20 9:59:59")).toEqual({
      kind: "single",
      field: "结束时间",
      date: "2026-08-20",
      time: "09:59:59",
    });
    expect(parseDateAct("将「报告日期」填 2026-07-01 12:00")).toEqual({
      kind: "single",
      field: "报告日期",
      date: "2026-07-01",
      time: "12:00:00",
    });
  });

  it("parses range DateTime when both sides have a clock", () => {
    expect(
      parseDateAct(
        "将「个例任务分发时间」开始填 2026-07-01 10:00:00、结束填 2026-07-10 18:30:00",
      ),
    ).toEqual({
      kind: "range",
      field: "个例任务分发时间",
      start: "2026-07-01",
      end: "2026-07-10",
      startTime: "10:00:00",
      endTime: "18:30:00",
    });
    expect(
      parseDateAct(
        "将「个例任务分发时间」开始填 2026-07-01 10:00:00、结束填 2026-07-10",
      ),
    ).toBeNull();
  });

  it("rejects invalid clocks and 选择为 dropdown", () => {
    expect(parseDateAct("将「开始时间」填 2026-08-20 24:00:00")).toBeNull();
    expect(parseDateAct("将「开始时间」填 12:00:00")).toBeNull();
  });

  it("rejects first-visible / incomplete range / no quotes", () => {
    expect(
      parseDateAct("将「个例任务分发时间」开始填第一个可见日期"),
    ).toBeNull();
    expect(parseDateAct("将「个例任务分发时间」开始填 2026-07-01")).toBeNull();
    expect(parseDateAct("将报告日期填 2026-07-01")).toBeNull();
    expect(parseDateAct("点击「保存」")).toBeNull();
  });
});

describe("parseDateRangeAct", () => {
  it("only returns range sentences", () => {
    expect(
      parseDateRangeAct("将「报告日期」开始填 2026-01-01,结束填 2026-01-31"),
    ).toEqual({
      field: "报告日期",
      start: "2026-01-01",
      end: "2026-01-31",
    });
    expect(parseDateRangeAct("将「报告日期」填 2026-07-01")).toBeNull();
  });
});
