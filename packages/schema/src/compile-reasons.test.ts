import { describe, expect, it } from "vitest";
import {
  COMPILE_KEEP_GREY_COPY,
  aliasAppliedReason,
  keepGreyReasonText,
} from "./compile-reasons.js";

describe("compile keep-grey copy", () => {
  it("locks PRD reason strings", () => {
    expect(keepGreyReasonText("nav")).toBe("入口/导航，保持视觉");
    expect(keepGreyReasonText("business")).toBe("业务结果断言，保持视觉");
    expect(keepGreyReasonText("first_visible")).toBe(
      "任意一个/第一个可见，禁止收成精确点击",
    );
    expect(keepGreyReasonText("no_option")).toBe("缺精确选项");
    expect(keepGreyReasonText("no_date")).toBe("缺精确日期");
    expect(keepGreyReasonText("datetime")).toBe("日期时间/周月未支持");
    expect(keepGreyReasonText("plain_input")).toBe(
      "普通输入未写成「输入为」/「清空」",
    );
    expect(keepGreyReasonText("no_field")).toBe("缺字段名");
    expect(keepGreyReasonText("range_as_single")).toBe("区间字段不能用单日句");
    expect(keepGreyReasonText("no_generator")).toBe("未配置生成模型");
    expect(keepGreyReasonText("llm_rejected")).toBe("模型输出未通过句式校验");
    expect(keepGreyReasonText("llm_failed")).toBe(
      "生成模型失败或超时，保持原文",
    );
    expect(Object.keys(COMPILE_KEEP_GREY_COPY)).toHaveLength(12);
    expect(aliasAppliedReason("中心编号", "生成任务的中心")).toBe(
      "将「中心编号」对应为「生成任务的中心」",
    );
  });
});
