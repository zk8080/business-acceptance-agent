import {
  emptyCaseForm,
  formToCaseYaml,
  formToYamlString,
  importPlainTestCase,
  suggestSlug,
  type CaseFormModel,
  type CaseFormStep,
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
    { "action": "页面上要做的操作（大白话）", "expected": "期望看到的结果，可空字符串" }
  ]
}

规则：
1. 权限、账号、数据准备、环境状态 → preconditions，不要写成点击类 steps。
2. 用户点击/输入/打开/查看等操作 → steps[].action。
3. 期望界面结果 → steps[].expected；没有期望用 ""。
4. 不要编造原文没有的业务期望。
5. 始终包含 preconditions 中的 "session.ready"（若缺失请补上）。
6. steps 至少 1 条可执行操作或期望。
7. id 不要用空格；可用拼音或 case-时间戳风格。
8. 只输出一个 JSON 对象。`;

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
      // support both form shape and act/assert shape
      let action = "";
      let expected = "";
      if (typeof row.action === "string") action = row.action;
      if (typeof row.expected === "string") expected = row.expected;
      if (typeof row.act === "string") action = row.act;
      if (typeof row.assert === "string") expected = row.assert;
      if (!action.trim() && !expected.trim()) continue;
      steps.push({ key: newKey(), action: action.trim(), expected: expected.trim() });
    }
  }

  if (steps.length === 0) {
    throw new Error("模型未产出任何 steps");
  }

  const form = emptyCaseForm({ name, slug, preconditions, steps });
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
