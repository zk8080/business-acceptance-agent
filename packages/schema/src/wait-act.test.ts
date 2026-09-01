import { describe, expect, it } from "vitest";
import { formatWaitSleep, parseWaitSleep } from "./wait-act.js";

describe("parseWaitSleep", () => {
  it("parses 等待 N 秒 / 毫秒", () => {
    expect(parseWaitSleep("等待 2 秒")).toEqual({ ms: 2000 });
    expect(parseWaitSleep("等待2秒")).toEqual({ ms: 2000 });
    expect(parseWaitSleep("等 3 秒钟")).toEqual({ ms: 3000 });
    expect(parseWaitSleep("等待 1.5 秒")).toEqual({ ms: 1500 });
    expect(parseWaitSleep("等待 500 毫秒")).toEqual({ ms: 500 });
    expect(parseWaitSleep("等待 1ms")).toEqual({ ms: 1 });
    expect(parseWaitSleep("等待：2秒")).toEqual({ ms: 2000 });
  });

  it("rejects vague wait and zero", () => {
    expect(parseWaitSleep("等待刷新")).toBeNull();
    expect(parseWaitSleep("等待一会儿")).toBeNull();
    expect(parseWaitSleep("等待 0 秒")).toBeNull();
    expect(parseWaitSleep("点击「保存」")).toBeNull();
  });
});

describe("formatWaitSleep", () => {
  it("uses seconds when divisible by 1000", () => {
    expect(formatWaitSleep(2000)).toBe("等待 2 秒");
    expect(formatWaitSleep(500)).toBe("等待 500 毫秒");
  });
});
