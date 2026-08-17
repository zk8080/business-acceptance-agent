import { describe, expect, it, vi } from "vitest";
import type { Locator } from "playwright-core";
import {
  extractQuotedName,
  extractUntilRef,
  visibleCount,
} from "./locators.js";

describe("extractQuotedName (act — keep VIS_SUFFIX words)", () => {
  it("keeps 显示 inside quotes", () => {
    expect(extractQuotedName("点击「显示」")).toBe("显示");
  });

  it("keeps 字段 inside quotes", () => {
    expect(extractQuotedName("点击「更多字段」")).toBe("更多字段");
  });

  it("extracts and normalizes quoted act names", () => {
    expect(extractQuotedName("点击「保存」")).toBe("保存");
    expect(extractQuotedName('点击"保存"')).toBe("保存");
    expect(extractQuotedName("点击【保存】")).toBe("保存");
    expect(extractQuotedName("点击「 保存 」")).toBe("保存");
  });

  it("returns null without a quoted name", () => {
    expect(extractQuotedName("点击保存")).toBeNull();
    expect(extractQuotedName("合同编号字段可见")).toBeNull();
  });
});

describe("extractUntilRef (until/assert/input — strip VIS_SUFFIX)", () => {
  it("strips 字段可见 from unquoted until text", () => {
    expect(extractUntilRef("合同编号字段可见")).toBe("合同编号");
  });

  it("strips visibility/field suffixes", () => {
    expect(extractUntilRef("合同编号可见")).toBe("合同编号");
    expect(extractUntilRef("合同编号出现")).toBe("合同编号");
    expect(extractUntilRef("合同编号显示")).toBe("合同编号");
    expect(extractUntilRef("合同编号能看到")).toBe("合同编号");
    expect(extractUntilRef("合同编号表单项")).toBe("合同编号");
    expect(extractUntilRef("合同编号输入框")).toBe("合同编号");
    expect(extractUntilRef("合同编号字段")).toBe("合同编号");
  });

  it("prefers quotes then strips suffix on the capture only", () => {
    expect(extractUntilRef("「合同编号」可见")).toBe("合同编号");
    expect(extractUntilRef("「合同编号字段」可见")).toBe("合同编号");
    expect(extractUntilRef("合同编号")).toBe("合同编号");
  });

  it("does not re-require quotes on an unquoted capture", () => {
    expect(extractUntilRef("合同编号")).toBe("合同编号");
  });

  it("returns null when only a suffix remains or text is too long", () => {
    expect(extractUntilRef("可见")).toBeNull();
    expect(extractUntilRef("字段")).toBeNull();
    expect(extractUntilRef("")).toBeNull();
    expect(extractUntilRef("甲".repeat(41))).toBeNull();
  });
});

describe("extractQuotedName vs extractUntilRef", () => {
  it("does not strip 显示/字段 for act quotes", () => {
    expect(extractQuotedName("点击「显示」")).toBe("显示");
    expect(extractUntilRef("点击「显示」")).toBeNull();
    expect(extractQuotedName("点击「更多字段」")).toBe("更多字段");
    expect(extractUntilRef("点击「更多字段」")).toBe("更多");
  });
});

describe("visibleCount", () => {
  it("counts via filter({ visible: true }), not bare locator.count", async () => {
    const count = vi.fn(async () => 1);
    const filter = vi.fn((opts: { visible: boolean }) => {
      expect(opts).toEqual({ visible: true });
      return { count };
    });
    const loc = { filter } as unknown as Locator;
    await expect(visibleCount(loc)).resolves.toBe(1);
    expect(filter).toHaveBeenCalledOnce();
    expect(count).toHaveBeenCalledOnce();
  });
});
