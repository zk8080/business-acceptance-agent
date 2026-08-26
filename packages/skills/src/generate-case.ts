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
  canonicalCatalogPrompt,
  compileGate,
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
  complete(
    messages: { role: "system" | "user" | "assistant"; content: string }[],
    opts?: { signal?: AbortSignal },
  ): Promise<string>;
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

const SYSTEM_PROMPT = `你是业务验收用例结构化助手。把用户给出的中文测试用例整理成严格 JSON（不要 markdown，不要解释）。输出的 action / expected 必须尽量是规范句，不要用大白话当最终步骤。

目标 JSON schema：
{
  "id": "英文或拼音短横线 slug，稳定短 id",
  "name": "用例中文标题",
  "preconditions": ["前置条件字符串，..."],
  "steps": [
    { "kind": "step", "action": "规范句操作，可空", "expected": "规范句期望，可空字符串" },
    {
      "kind": "scroll",
      "target": "滚动容器，如 弹窗表单区域（可空字符串=整页）",
      "direction": "down|up|left|right",
      "distance": null,
      "until": "要滚到可见的字段名或文案，如 合同编号"
    }
  ]
}

结构：
1. 权限、账号、数据准备、环境状态 → preconditions，不要写成点击类 steps。始终包含 session.ready。
2. 一步里多个操作（选值、填日期、保存）必须拆成多步；保存单独写成 点击「保存」。
3. 期望界面结果 → steps[].expected；没有期望用 ""。不要编造原文没有的业务期望。
4. 打开下拉与选值合并为一步。原文没有精确选项名或没有 YYYY-MM-DD 时保持原文。有精确输入文案写成 将「字段」输入为「文案」，留空写成 将「字段」清空；禁止用「填」写普通文本。
5. id 不要用空格。steps 至少 1 条。只输出一个 JSON 对象。

${canonicalCatalogPrompt()}`;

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

function warnNonCanonical(form: CaseFormModel, warnings: string[]): void {
  const grey = form.steps.filter((s) => !compileGate(s).ok).length;
  if (grey > 0) {
    warnings.push(
      `${grey} 步未进规范句，预览为将走视觉模型。日期时间写成「将「开始时间」填 YYYY-MM-DD HH:mm:ss」；仅时分的 TimePicker / 周月禁止收成单日句。`,
    );
  }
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

  warnNonCanonical(form, warnings);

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
          `LLM 生成失败，已回退规则解析（只拆步，未转规范句）：${msg}`,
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
        "未配置生成模型，已使用规则解析（只拆步，未转规范句）。配置生成模型后可用「AI 转为规范句」。",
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
