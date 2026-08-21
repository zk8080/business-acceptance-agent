export const COMPILE_GATE_POLICY = "playwright_first" as const;
export const COMPILE_WALL_MS = 60_000;
export const COMPILE_LLM_MS = 45_000;

export type CompileKeepGreyReason =
  | "nav"
  | "business"
  | "first_visible"
  | "no_option"
  | "no_date"
  | "datetime"
  | "plain_input"
  | "no_field"
  | "range_as_single"
  | "no_generator"
  | "llm_rejected"
  | "llm_failed";

export type ClassifyKind = "canonical" | "keep_grey" | "try_llm";

export const COMPILE_KEEP_GREY_COPY: Record<CompileKeepGreyReason, string> = {
  nav: "入口/导航，保持视觉",
  business: "业务结果断言，保持视觉",
  first_visible: "任意一个/第一个可见，禁止收成精确点击",
  no_option: "缺精确选项",
  no_date: "缺精确日期",
  datetime: "日期时间/周月未支持",
  plain_input: "普通输入未写成「输入为」/「清空」",
  no_field: "缺字段名",
  range_as_single: "区间字段不能用单日句",
  no_generator: "未配置生成模型",
  llm_rejected: "模型输出未通过句式校验",
  llm_failed: "生成模型失败或超时，保持原文",
};

export const COMPILE_GREEN_HINT =
  "「将走 Playwright」只表示句式能被识别、运行时会走页面结构。页面上没有该字段、选项不存在或重名时仍会失败，且不会改走视觉。编译成功不等于运行通过。";

export function keepGreyReasonText(code: CompileKeepGreyReason): string {
  return COMPILE_KEEP_GREY_COPY[code];
}

export function aliasAppliedReason(from: string, to: string): string {
  return `将「${from}」对应为「${to}」`;
}
