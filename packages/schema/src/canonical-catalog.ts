import type { CaseFormStep } from "./plain-case.js";

/** One sentence the frozen parsers already accept as Playwright-first. */
export interface CanonicalCatalogEntry {
  id: string;
  title: string;
  step: Pick<
    CaseFormStep,
    | "kind"
    | "action"
    | "expected"
    | "scrollTarget"
    | "scrollDirection"
    | "scrollUntil"
  >;
}

function act(action: string, expected = ""): CanonicalCatalogEntry["step"] {
  return { kind: "step", action, expected };
}

/**
 * Single source of authoring 规范句. generate-case / compile-rewrite prompts
 * are built from this list. Execution parsers stay the source of truth —
 * every `step` here must pass `compileGate`.
 */
export const CANONICAL_CATALOG: CanonicalCatalogEntry[] = [
  {
    id: "dropdown",
    title: "精确下拉",
    step: act("将「化合物」选择为「A1」和「A10」"),
  },
  {
    id: "dropdown_box",
    title: "选择框 + 编号",
    step: act(
      "在弹窗中操作「项目」选择框：打开选项并明确选择试验编号 219606",
    ),
  },
  {
    id: "date_single",
    title: "单日",
    step: act("将「报告日期」填 2026-07-01"),
  },
  {
    id: "date_range",
    title: "区间日期",
    step: act(
      "将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10",
    ),
  },
  {
    id: "text_input",
    title: "普通输入",
    step: act("将「名称」输入为「自动化测试-周度」"),
  },
  {
    id: "search_input",
    title: "搜索框",
    step: act("将「搜索框」输入为「自动化测试-周度」"),
  },
  {
    id: "search_submit",
    title: "搜索图标",
    step: act("点击「搜索图标」"),
  },
  {
    id: "text_clear",
    title: "清空",
    step: act("将「描述」清空"),
  },
  {
    id: "checkbox",
    title: "精确勾选",
    step: act("勾选「邮件」"),
  },
  {
    id: "checkbox_group",
    title: "组内勾选",
    step: act("在「汇总文件要求」中勾选「邮件」和「递交信」"),
  },
  {
    id: "click",
    title: "引号点击",
    step: act("点击「保存」"),
  },
  {
    id: "field_state",
    title: "只读/默认值",
    step: act("", "「生成任务类型」为「汇总分发」且不可改"),
  },
  {
    id: "field_error",
    title: "校验失败红框",
    step: act("", "「项目」校验失败"),
  },
  {
    id: "field_required",
    title: "必填/选填星号",
    step: act(
      "",
      "「新增」弹窗：「名称」、「导出类型」、「化合物」必填；「描述」选填",
    ),
  },
  {
    id: "visible",
    title: "可见",
    step: act("", "「类型」可见"),
  },
  {
    id: "hidden",
    title: "消失",
    step: act("", "「保存」消失"),
  },
  {
    id: "dialog_closed",
    title: "弹窗关闭",
    step: act("", "弹窗关闭，提示「新增成功」"),
  },
  {
    id: "first_row",
    title: "列表第一行",
    step: act("", "列表第一行「任务列表」为 0"),
  },
  {
    id: "list_all_contain",
    title: "列表均含",
    step: act("", "列表「名称」均含「自动化测试-周度」"),
  },
  {
    id: "list_not_all_contain",
    title: "列表不只含",
    step: act("", "列表「名称」不只含「自动化测试-周度」"),
  },
  {
    id: "pagination_page",
    title: "分页页码",
    step: act("", "分页在第 1 页"),
  },
  {
    id: "url",
    title: "地址包含",
    step: act("", "地址包含 /export"),
  },
  {
    id: "scroll",
    title: "滚动直到可见",
    step: {
      kind: "scroll",
      action: "",
      expected: "",
      scrollTarget: "弹窗表单区域",
      scrollDirection: "down",
      scrollUntil: "合同编号",
    },
  },
];

/** Short hint for the paste import pane. */
export const CANONICAL_CATALOG_HINT =
  "有精确值才走页面结构：将「字段」选择为「选项」；将「名称」输入为「文案」；将「搜索框」输入为「文案」；将「描述」清空；将「日期」填 YYYY-MM-DD（「填」只跟日期，不要用来写普通文本）；勾选「x」；点击「保存」（不要加「按钮」）；点击「搜索图标」；列表「名称」均含「关键字」；列表「名称」不只含「关键字」；分页在第 1 页；「字段」校验失败；「名称」、「导出类型」必填；「描述」选填；弹窗关闭，提示「新增成功」；「名称」可见/消失。带时分秒的日期时间仍走视觉。";

function lineOf(entry: CanonicalCatalogEntry): string {
  const s = entry.step;
  if (s.kind === "scroll") {
    const until = (s.scrollUntil ?? "").trim();
    const target = (s.scrollTarget ?? "").trim();
    return target
      ? `kind=scroll，target「${target}」，until「${until}」`
      : `kind=scroll，until「${until}」`;
  }
  const action = (s.action ?? "").trim();
  const expected = (s.expected ?? "").trim();
  if (action && expected) return `${action} ／ 期望 ${expected}`;
  return action || expected;
}

/** Shared system-prompt fragment. Do not teach 大白话 as the output dialect. */
export function canonicalCatalogPrompt(): string {
  const lines = CANONICAL_CATALOG.map((e) => `- ${lineOf(e)}`).join("\n");
  return `规范句目录（有精确值时执行走页面结构，不要写「对截图」）。能写成下列句式的必须写；写不出则保持原文，不要编造。

${lines}

滚动：kind=scroll + until（要滚到可见的名称）；distance 恒为 null；不要输出 scrollType，除非用户明确要求滚到底/顶（scrollToBottom / scrollToTop）。

字段别名（只许用下列对应，禁止发明表外字段名）：
- 中心编号/中心 → 生成任务的中心
- 试验编号/项目 → 项目
- 化合物；类型；生成任务类型（二者不得互换）
- 角色/接收方角色 → 接收方角色
- 个例任务分发时间/分发时间；报告日期；汇总文件要求

禁止：
- 编造原文没有的选项名、日期、期望、输入文案
- 写「任意一个可见」「第一个可见」「打开并选择一个选项」
- 带时分秒或周/月的日期时间：保持原文，禁止收成「将「字段」填 YYYY-MM-DD」或区间开始填/结束填（会丢掉时刻）
- 用「填」写普通文本（「填」只跟 YYYY-MM-DD / 开始填 / 结束填）。普通输入必须「输入为」；留空必须「清空」
- 点击句引号后不要加「按钮」「链接」：写 点击「新增」，不要 点击「新增」按钮
- 列表搜索拆两步：将「搜索框」输入为「文案」只填不提交；提交写成 点击「搜索图标」（走 Input.Search 按钮/图标，不是按字面找「搜索图标」四个字）。不要把回车焊进输入为
- 打开弹窗时的星号写 「名称」、「导出类型」必填；「描述」选填（可前缀「新增」弹窗：）。「校验失败」只用于保存后红框。不要输出「弹出…字段为：名称（必填）」这种口语段落
- 看列表用 列表第一行「任务列表」为 0（关键词是「列表第一行」，会先等弹窗关再读表）。不要用「新增成功」当路由
- 搜索结果：列表「名称」均含「关键字」；分页在第 1 页。清空后再搜：列表「名称」不只含「关键字」。不要写「恢复全量列表」「该关键字」（执行看不懂指代，也不要编造共 N 条）
- 保存后弹窗消失写 弹窗关闭，提示「新增成功」
- 入口/导航、业务结果（系统判定为满足）保持原文
- 已经是规范句的不要改写`;
}
