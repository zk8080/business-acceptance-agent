import { stringify as stringifyYaml } from "yaml";
import type { CaseStep, CaseYaml } from "./case.js";
import { CaseYamlSchema } from "./case.js";

export type CaseFormStepKind = "step" | "scroll";

export type ScrollDirection = "up" | "down" | "left" | "right";
export type ScrollType =
  | "singleAction"
  | "scrollToBottom"
  | "scrollToTop"
  | "scrollToRight"
  | "scrollToLeft";

/** UI / product form model — people edit this, not YAML. */
export interface CaseFormStep {
  /** Local UI key */
  key: string;
  /** step = act/assert pair; scroll = Midscene aiScroll */
  kind?: CaseFormStepKind;
  /** 步骤操作（大白话）；scroll 时一般不用 */
  action: string;
  /** 期望结果（可空） */
  expected: string;
  /** scroll 步骤字段 */
  scrollTarget?: string;
  scrollDirection?: ScrollDirection;
  scrollType?: ScrollType;
  scrollDistance?: number | "";
  scrollUntil?: string;
}

export interface CaseFormModel {
  name: string;
  /** 稳定短 id，新建可自动生成 */
  slug: string;
  /** 前置条件，一行一条 */
  preconditions: string[];
  steps: CaseFormStep[];
}

export interface PlainImportResult {
  form: CaseFormModel;
  warnings: string[];
}

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyCaseForm(partial?: Partial<CaseFormModel>): CaseFormModel {
  return {
    name: partial?.name ?? "",
    slug: partial?.slug ?? suggestSlug(partial?.name ?? ""),
    preconditions: partial?.preconditions ?? ["session.ready"],
    steps: partial?.steps ?? [
      { key: newKey(), kind: "step", action: "", expected: "" },
    ],
  };
}

export function suggestSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\u4e00-\u9fff\-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  if (base) return base;
  return `case-${Date.now().toString(36)}`;
}

export function isEmptyExpected(expected: string): boolean {
  const t = expected.trim();
  if (!t) return true;
  return /^(（无）|\(无\)|无|无期望|n\/a|na|-|—|－)$/i.test(t);
}

export function looksLikePrecondition(action: string): boolean {
  const t = action.trim();
  if (!t) return false;
  // 常见前置语义：权限、存在、状态、无录音… 且不以点击/输入等操作动词开头
  const actionVerb =
    /^(点击|点开|打开|进入|选择|输入|填写|提交|保存|切换|滚动|查看|确认|关闭|删除|新建|搜索)/;
  if (actionVerb.test(t)) return false;
  return /(权限|存在|具备|已登录|未接通|无录音|无报告|前置|准备|账号|状态为)/.test(
    t,
  );
}

/**
 * Form model → executable CaseYaml steps.
 * - 仅前置语义 + 无期望 → preconditions
 * - 有操作 → act
 * - 有期望 → assert
 */
export function formToCaseYaml(form: CaseFormModel): CaseYaml {
  const name = form.name.trim() || form.slug.trim() || "未命名用例";
  const slug = form.slug.trim() || suggestSlug(name);
  const preconditions = [...form.preconditions.map((p) => p.trim()).filter(Boolean)];
  const steps: CaseStep[] = [];

  for (const row of form.steps) {
    if (row.kind === "scroll") {
      const target = row.scrollTarget?.trim();
      const until = row.scrollUntil?.trim();
      const distanceRaw = row.scrollDistance;
      const distance =
        typeof distanceRaw === "number" && distanceRaw > 0
          ? distanceRaw
          : typeof distanceRaw === "string" && distanceRaw.trim()
            ? Number(distanceRaw)
            : undefined;
      steps.push({
        scroll: {
          ...(target ? { target } : {}),
          direction: row.scrollDirection ?? "down",
          scrollType: row.scrollType ?? "singleAction",
          ...(distance && Number.isFinite(distance) && distance > 0
            ? { distance }
            : {}),
          ...(until ? { until } : {}),
        },
      });
      continue;
    }

    const action = row.action.trim();
    const expected = row.expected.trim();
    const emptyExp = isEmptyExpected(expected);

    if (!action && emptyExp) continue;

    if (action && emptyExp && looksLikePrecondition(action)) {
      // 可能多行前置写在一格
      for (const line of action.split(/\n+/)) {
        const L = line.trim();
        if (L) preconditions.push(L);
      }
      continue;
    }

    if (action) {
      steps.push({ act: action });
    }
    if (!emptyExp) {
      steps.push({ assert: expected });
    }
  }

  if (steps.length === 0) {
    throw new Error("至少需要一条可执行步骤（操作或期望结果）");
  }

  const data = CaseYamlSchema.parse({
    id: slug,
    name,
    preconditions: preconditions.length ? preconditions : ["session.ready"],
    steps,
  });
  return data;
}

export function caseYamlToForm(caseYaml: CaseYaml): CaseFormModel {
  const preconditions = [...(caseYaml.preconditions ?? [])];
  const steps: CaseFormStep[] = [];

  let pendingAct: string | null = null;
  const flushActOnly = () => {
    if (pendingAct !== null) {
      steps.push({
        key: newKey(),
        kind: "step",
        action: pendingAct,
        expected: "",
      });
      pendingAct = null;
    }
  };

  for (const step of caseYaml.steps) {
    if ("act" in step) {
      flushActOnly();
      pendingAct = step.act;
      continue;
    }
    if ("assert" in step) {
      if (pendingAct !== null) {
        steps.push({
          key: newKey(),
          kind: "step",
          action: pendingAct,
          expected: step.assert,
        });
        pendingAct = null;
      } else {
        steps.push({
          key: newKey(),
          kind: "step",
          action: "",
          expected: step.assert,
        });
      }
      continue;
    }
    if ("input" in step) {
      flushActOnly();
      steps.push({
        key: newKey(),
        kind: "step",
        action: `在「${step.input.target}」输入：${step.input.text}`,
        expected: "",
      });
      continue;
    }
    if ("wait" in step) {
      flushActOnly();
      const w =
        typeof step.wait === "string"
          ? step.wait
          : step.wait.for
            ? `等待：${step.wait.for}`
            : `等待 ${step.wait.ms ?? 0}ms`;
      steps.push({ key: newKey(), kind: "step", action: w, expected: "" });
      continue;
    }
    if ("query" in step) {
      flushActOnly();
      steps.push({
        key: newKey(),
        kind: "step",
        action: `提取：${step.query.prompt}`,
        expected: "",
      });
      continue;
    }
    if ("scroll" in step) {
      flushActOnly();
      steps.push({
        key: newKey(),
        kind: "scroll",
        action: "",
        expected: "",
        scrollTarget: step.scroll.target ?? "",
        scrollDirection: step.scroll.direction ?? "down",
        scrollType: step.scroll.scrollType ?? "singleAction",
        scrollDistance: step.scroll.distance ?? "",
        scrollUntil: step.scroll.until ?? "",
      });
    }
  }
  flushActOnly();

  if (steps.length === 0) {
    steps.push({ key: newKey(), action: "", expected: "" });
  }

  return {
    name: caseYaml.name,
    slug: caseYaml.id,
    preconditions,
    steps,
  };
}

export function caseYamlToYamlString(caseYaml: CaseYaml): string {
  // Keep a stable, readable order
  const doc = {
    id: caseYaml.id,
    name: caseYaml.name,
    ...(caseYaml.source ? { source: caseYaml.source } : {}),
    preconditions: caseYaml.preconditions ?? [],
    steps: caseYaml.steps,
  };
  return stringifyYaml(doc, { lineWidth: 0 }).trim() + "\n";
}

export function formToYamlString(form: CaseFormModel): string {
  return caseYamlToYamlString(formToCaseYaml(form));
}

/**
 * Import plain Chinese / Jira-style step tables into a form model.
 * Supports patterns like:
 *
 *   步骤 1
 *     - 步骤：...
 *     - 期望结果：...
 *
 *   1. 点击xxx
 *   期望：出现yyy
 */
export function importPlainTestCase(
  text: string,
  opts?: { name?: string; slug?: string },
): PlainImportResult {
  const warnings: string[] = [];
  const raw = text.replace(/\r\n/g, "\n").trim();
  if (!raw) {
    throw new Error("粘贴内容为空");
  }

  const name =
    opts?.name?.trim() ||
    extractTitle(raw) ||
    "导入的用例";
  const slug = opts?.slug?.trim() || suggestSlug(name);

  // Prefer structured「步骤 N」blocks
  const blocks = splitStepBlocks(raw);
  const form = emptyCaseForm({ name, slug, preconditions: [], steps: [] });

  if (blocks.length > 0) {
    for (const block of blocks) {
      const action = block.action.trim();
      const expected = block.expected.trim();
      if (!action && isEmptyExpected(expected)) continue;

      if (action && isEmptyExpected(expected) && looksLikePrecondition(action)) {
        for (const line of action.split(/\n+/)) {
          const L = line.trim();
          if (L) form.preconditions.push(L);
        }
        if (isEmptyExpected(expected) === false) {
          /* already empty */
        }
        warnings.push(
          `「${action.slice(0, 24)}…」已识别为前置条件（无 UI 操作）`,
        );
        continue;
      }

      form.steps.push({
        key: newKey(),
        action,
        expected: isEmptyExpected(expected) ? "" : expected,
      });
      if (isEmptyExpected(expected) && action && !looksLikePrecondition(action)) {
        warnings.push(`步骤「${action.slice(0, 20)}」没有期望结果，将只生成操作步`);
      }
    }
  } else {
    // Fallback: line-oriented
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    let current: CaseFormStep | null = null;
    for (const line of lines) {
      const exp = line.match(/^(期望结果|期望|预期)[:：]\s*(.*)$/);
      if (exp) {
        if (!current) {
          current = { key: newKey(), action: "", expected: exp[2] ?? "" };
          form.steps.push(current);
        } else {
          current.expected = exp[2] ?? "";
        }
        current = null;
        continue;
      }
      const stepLine = line
        .replace(/^步骤\s*\d+[:：.]?\s*/, "")
        .replace(/^\d+[\.、)\]]\s*/, "")
        .replace(/^[-*]\s*/, "")
        .replace(/^(步骤|操作)[:：]\s*/, "");
      if (stepLine) {
        current = { key: newKey(), action: stepLine, expected: "" };
        form.steps.push(current);
      }
    }
  }

  if (form.preconditions.length === 0) {
    form.preconditions = ["session.ready"];
  } else if (!form.preconditions.some((p) => p.includes("session.ready"))) {
    form.preconditions.unshift("session.ready");
  }

  if (form.steps.length === 0) {
    // whole text as one precondition + one freeform act? better error
    throw new Error(
      "未能识别出任何步骤。请使用「步骤 N / 步骤：/ 期望结果：」格式，或在简易编辑里直接填写。",
    );
  }

  // Validate can convert
  try {
    formToCaseYaml(form);
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : String(err));
  }

  return { form, warnings };
}

function extractTitle(raw: string): string | null {
  const m =
    raw.match(/^(?:用例名称|标题|名称)[:：]\s*(.+)$/m) ||
    raw.match(/^#\s+(.+)$/m);
  return m?.[1]?.trim() || null;
}

interface RawBlock {
  action: string;
  expected: string;
}

function splitStepBlocks(raw: string): RawBlock[] {
  // Split by 步骤 1 / 步骤1 / Step 1
  const header = /(?:^|\n)\s*步骤\s*(\d+)\s*[:：]?/g;
  const indices: { index: number; n: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = header.exec(raw))) {
    indices.push({ index: m.index + (m[0].startsWith("\n") ? 1 : 0), n: m[1]! });
  }
  if (indices.length === 0) {
    // try "1." numbered only if multiple
    return parseInlinePairs(raw);
  }

  const blocks: RawBlock[] = [];
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i]!.index;
    const end = i + 1 < indices.length ? indices[i + 1]!.index : raw.length;
    const chunk = raw.slice(start, end);
    // remove header line
    const body = chunk.replace(/^\s*步骤\s*\d+\s*[:：]?/, "").trim();
    blocks.push(extractActionExpected(body));
  }
  return blocks;
}

function parseInlinePairs(raw: string): RawBlock[] {
  // If content has 步骤： and 期望结果： pairs without 步骤 N headers
  if (!/步骤\s*[:：]/.test(raw) && !/期望结果\s*[:：]/.test(raw)) {
    return [];
  }
  const parts = raw.split(/(?=(?:^|\n)\s*[-*]?\s*步骤\s*[:：])/);
  const blocks: RawBlock[] = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    blocks.push(extractActionExpected(part));
  }
  return blocks.filter((b) => b.action || b.expected);
}

function extractActionExpected(body: string): RawBlock {
  let action = "";
  let expected = "";

  // Patterns: - 步骤：xxx  / 步骤：xxx
  const actionMatch = body.match(
    /(?:^|\n)\s*[-*]?\s*(?:步骤|操作)\s*[:：]\s*([\s\S]*?)(?=(?:\n\s*[-*]?\s*(?:期望结果|期望|预期)\s*[:：])|$)/,
  );
  const expectedMatch = body.match(
    /(?:^|\n)\s*[-*]?\s*(?:期望结果|期望|预期)\s*[:：]\s*([\s\S]*?)$/,
  );

  if (actionMatch) {
    action = cleanField(actionMatch[1] ?? "");
  }
  if (expectedMatch) {
    expected = cleanField(expectedMatch[1] ?? "");
  }

  // If no labeled fields, whole body is action
  if (!action && !expected) {
    action = cleanField(body);
  }

  return { action, expected };
}

function cleanField(s: string): string {
  return s
    .split("\n")
    .map((l) => l.replace(/^\s*[-*]\s*/, "").trim())
    .filter((l) => l && !/^步骤\s*\d+/.test(l))
    .join("\n")
    .trim();
}
