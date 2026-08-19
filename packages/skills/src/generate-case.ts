import {
  emptyCaseForm,
  formToCaseYaml,
  formToYamlString,
  importPlainTestCase,
  expandDropdownVerifySteps,
  looksLikeScrollAction,
  parseScrollHint,
  promoteFieldStateAsserts,
  promoteQuotedClicks,
  promoteScrollSteps,
  scrollStepFromText,
  suggestSlug,
  type CaseFormModel,
  type CaseFormStep,
  type ScrollDirection,
  type ScrollType,
} from "@baa/schema";

export interface LlmComplete {
  configured: boolean;
  model: string | null;
  baseUrl?: string | null;
  source?: string | null;
  complete(messages: { role: "system" | "user" | "assistant"; content: string }[]): Promise<string>;
}

export interface GenerateCaseInput {
  plainText: string;
  name?: string;
  slug?: string;
  /** If true and LLM fails/unconfigured, fall back to rule importer */
  fallbackRules?: boolean;
}

export interface GenerateCaseResult {
  form: CaseFormModel;
  yamlBody: string;
  warnings: string[];
  source: "llm" | "rules";
  model: string | null;
}

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("模型输出中未找到合法 JSON 对象");
  }
}

const SYSTEM_PROMPT = `你是业务验收用例结构化助手。把用户给出的中文测试用例/步骤表整理成严格 JSON（不要 markdown，不要解释）。

目标 JSON schema：
{
  "id": "英文或拼音短横线 slug，稳定短 id",
  "name": "用例中文标题",
  "preconditions": ["前置条件字符串，..."],
  "steps": [
    { "kind": "step", "action": "页面上要做的操作（大白话）", "expected": "期望看到的结果，可空字符串" },
    {
      "kind": "scroll",
      "target": "滚动容器，如 弹窗表单区域（可空字符串=整页）",
      "direction": "down|up|left|right",
      "distance": null,
      "until": "要滚到可见的字段名或文案，如 合同编号"
    }
  ]
}

规则：
1. 权限、账号、数据准备、环境状态 → preconditions，不要写成点击类 steps。
2. 用户点击/输入/打开/查看等操作 → kind=step，填 action / expected。
3. 期望界面结果 → steps[].expected；没有期望用 ""。
4. **滚动 / 下滑 / 上滑 / 滚到某字段可见** → 必须用 kind=scroll + until，不要只写成 action 里的「滚动…」。
   - 弹窗、抽屉、表单内滚动：target 写容器（如「弹窗」「弹窗表单区域」）。
   - direction 默认 down。
   - until 写字段名或可见文案（如「合同编号」），不必写「可见/字段」后缀。
   - distance 恒为 null，不要猜像素。
   - 不要输出 scrollType，除非用户明确要求滚到底/顶（scrollToBottom / scrollToTop）。
5. **字段只读 / 禁用 / 默认值**（如「只读」「不可改」「默认「汇总分发」」）→ 不要写成空泛 assert。
   - 写成 expected：「「生成任务类型」为「汇总分发」且不可改」这种带字段名的句子；保存时会收成 DOM 字段断言，不走视觉模型。
   - 不要写「看起来不能改」「样式为只读」。
   - **空保存 / 必填红框** → expected 写「「项目」、「个例任务分发时间」校验失败」（可多个字段）。保存后走 DOM 认错误 class，不比对提示文案，不要写「整页都变红」。
6. **验证下拉字典 / 选值**（期望含「字典」「下拉」「筛选」「选中」等）时：
   - 能写精确选项时用「将类型选择为「按项目生成中心任务」」或「操作「项目」选择框：选择试验编号 219606」（执行期走 Playwright）。
   - **打开下拉与选值合并为一步 act**，不要单独写「只展开不选」；
   - **禁止用 A/B/C/P 等占位字母当真实选项名**（模型会按字面去对截图）。应写「任意一个可见的试验编号」「与刚才不同的另一个选项」；若业务有固定编号再写真实值（如 CES02）；
   - expected 写「已有选中值（非空）」或「选中值已改变」，不要写「已选中试验编号 A」；
   - 若要验证「切换项目后中心字典刷新」：选一项目并选中心 → 改选另一项目 → 再选中心。
7. 不要编造原文没有的业务期望。
8. 始终包含 preconditions 中的 "session.ready"（若缺失请补上）。
9. steps 至少 1 条可执行操作、滚动或期望。
10. id 不要用空格；可用拼音或 case-时间戳风格。
11. 只输出一个 JSON 对象。`;

function asDirection(v: unknown): ScrollDirection | undefined {
  if (v === "up" || v === "down" || v === "left" || v === "right") return v;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    if (t === "up" || t === "向上" || t === "上") return "up";
    if (t === "down" || t === "向下" || t === "下") return "down";
    if (t === "left" || t === "向左" || t === "左") return "left";
    if (t === "right" || t === "向右" || t === "右") return "right";
  }
  return undefined;
}

function asScrollType(v: unknown): ScrollType | undefined {
  const allowed: ScrollType[] = [
    "singleAction",
    "scrollToBottom",
    "scrollToTop",
    "scrollToRight",
    "scrollToLeft",
  ];
  if (typeof v === "string" && (allowed as string[]).includes(v)) {
    return v as ScrollType;
  }
  return undefined;
}

function coerceScrollStep(row: Record<string, unknown>): CaseFormStep | null {
  const kind = typeof row.kind === "string" ? row.kind.trim().toLowerCase() : "";
  const nested =
    row.scroll && typeof row.scroll === "object" && !Array.isArray(row.scroll)
      ? (row.scroll as Record<string, unknown>)
      : null;

  const explicitScroll =
    kind === "scroll" ||
    nested != null ||
    row.target != null ||
    row.direction != null ||
    row.scrollType != null ||
    row.until != null;

  const actionText =
    (typeof row.action === "string" && row.action) ||
    (typeof row.act === "string" && row.act) ||
    (typeof row.step === "string" && row.step) ||
    "";
  const expectedText =
    (typeof row.expected === "string" && row.expected) ||
    (typeof row.assert === "string" && row.assert) ||
    "";

  if (explicitScroll || looksLikeScrollAction(actionText)) {
    const fromText = parseScrollHint(actionText, expectedText || undefined);
    const target =
      (typeof row.target === "string" && row.target.trim()) ||
      (typeof nested?.target === "string" && nested.target.trim()) ||
      fromText?.scrollTarget ||
      "";
    const direction =
      asDirection(row.direction) ||
      asDirection(nested?.direction) ||
      fromText?.scrollDirection ||
      "down";
    const scrollType =
      asScrollType(row.scrollType) ||
      asScrollType(nested?.scrollType) ||
      fromText?.scrollType ||
      "singleAction";
    let distance: number | "" = fromText?.scrollDistance ?? "";
    const dRaw = row.distance ?? nested?.distance;
    if (typeof dRaw === "number" && dRaw > 0) distance = dRaw;
    else if (typeof dRaw === "string" && dRaw.trim() && Number(dRaw) > 0) {
      distance = Number(dRaw);
    }
    const until =
      (typeof row.until === "string" && row.until.trim()) ||
      (typeof nested?.until === "string" && nested.until.trim()) ||
      fromText?.scrollUntil ||
      "";

    // Only accept as scroll if kind says so, or text looks like scroll
    if (explicitScroll || fromText) {
      return {
        key: newKey(),
        kind: "scroll",
        action: "",
        expected: "",
        scrollTarget: target,
        scrollDirection: direction,
        scrollType,
        scrollDistance: distance,
        scrollUntil: until,
      };
    }
  }

  // Free-text only path
  if (actionText && looksLikeScrollAction(actionText)) {
    return scrollStepFromText(actionText, expectedText || undefined);
  }
  return null;
}

function coerceForm(
  raw: unknown,
  hints: { name?: string; slug?: string },
): CaseFormModel {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("模型返回的根节点不是对象");
  }
  const obj = raw as Record<string, unknown>;
  const name =
    hints.name?.trim() ||
    (typeof obj.name === "string" && obj.name.trim()) ||
    "生成的用例";
  const slug =
    hints.slug?.trim() ||
    (typeof obj.id === "string" && obj.id.trim()) ||
    suggestSlug(name);

  const preconditions: string[] = [];
  if (Array.isArray(obj.preconditions)) {
    for (const p of obj.preconditions) {
      if (typeof p === "string" && p.trim()) preconditions.push(p.trim());
    }
  }
  if (!preconditions.some((p) => p.includes("session.ready"))) {
    preconditions.unshift("session.ready");
  }

  const steps: CaseFormStep[] = [];
  if (Array.isArray(obj.steps)) {
    for (const s of obj.steps) {
      if (!s || typeof s !== "object") continue;
      const row = s as Record<string, unknown>;

      const scrollStep = coerceScrollStep(row);
      if (scrollStep) {
        steps.push(scrollStep);
        continue;
      }

      // support both form shape and act/assert shape
      let action = "";
      let expected = "";
      if (typeof row.action === "string") action = row.action;
      if (typeof row.expected === "string") expected = row.expected;
      if (typeof row.act === "string") action = row.act;
      if (typeof row.assert === "string") expected = row.assert;
      if (!action.trim() && !expected.trim()) continue;
      steps.push({
        key: newKey(),
        kind: "step",
        action: action.trim(),
        expected: expected.trim(),
      });
    }
  }

  if (steps.length === 0) {
    throw new Error("模型未产出任何 steps");
  }

  const form = emptyCaseForm({ name, slug, preconditions, steps });
  // 二次：把仍写成 action 的滚动句提升为 scroll
  promoteScrollSteps(form);
  promoteQuotedClicks(form);
  promoteFieldStateAsserts(form);
  // 三次：字典/下拉断言强制「先展开再断言」
  expandDropdownVerifySteps(form);
  // ensure convertible
  formToCaseYaml(form);
  return form;
}

async function generateWithLlm(
  llm: LlmComplete,
  input: GenerateCaseInput,
): Promise<GenerateCaseResult> {
  const userBlock = [
    input.name ? `建议标题：${input.name}` : "",
    input.slug ? `建议 id：${input.slug}` : "",
    "原始用例文本：",
    input.plainText.trim(),
  ]
    .filter(Boolean)
    .join("\n");

  let content = await llm.complete([
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: userBlock },
  ]);

  let form: CaseFormModel;
  const warnings: string[] = [];

  try {
    form = coerceForm(extractJsonObject(content), {
      name: input.name,
      slug: input.slug,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // one repair round
    content = await llm.complete([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userBlock },
      { role: "assistant", content },
      {
        role: "user",
        content: `上一次输出无法通过校验：${msg}\n请只重新输出修正后的完整 JSON 对象。`,
      },
    ]);
    form = coerceForm(extractJsonObject(content), {
      name: input.name,
      slug: input.slug,
    });
    warnings.push(`首轮输出校验失败已自动修复：${msg}`);
  }

  return {
    form,
    yamlBody: formToYamlString(form),
    warnings,
    source: "llm",
    model: llm.model,
  };
}

/**
 * Fixed pipeline: plain text → LLM JSON → CaseForm → YAML.
 * Optional deterministic rules fallback when LLM unavailable.
 */
export async function generateCaseFromPlain(
  llm: LlmComplete,
  input: GenerateCaseInput,
): Promise<GenerateCaseResult> {
  const plainText = input.plainText?.trim();
  if (!plainText) {
    throw new Error("plainText 不能为空");
  }

  if (llm.configured) {
    try {
      return await generateWithLlm(llm, { ...input, plainText });
    } catch (err) {
      if (!input.fallbackRules) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const rules = importPlainTestCase(plainText, {
        name: input.name,
        slug: input.slug,
      });
      return {
        form: rules.form,
        yamlBody: formToYamlString(rules.form),
        warnings: [
          `LLM 生成失败，已回退规则解析：${msg}`,
          ...rules.warnings,
        ],
        source: "rules",
        model: llm.model,
      };
    }
  }

  if (input.fallbackRules !== false) {
    const rules = importPlainTestCase(plainText, {
      name: input.name,
      slug: input.slug,
    });
    return {
      form: rules.form,
      yamlBody: formToYamlString(rules.form),
      warnings: [
        "未配置生成模型，已使用规则解析。配置 BAA_GENERATOR_API_KEY + BAA_GENERATOR_MODEL 可启用 LLM。",
        ...rules.warnings,
      ],
      source: "rules",
      model: null,
    };
  }

  throw new Error(
    "未配置生成模型。请设置 BAA_GENERATOR_API_KEY 与 BAA_GENERATOR_MODEL。",
  );
}
