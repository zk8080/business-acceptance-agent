import { stringify as stringifyYaml } from "yaml";
import type { CaseStep, CaseYaml } from "./case.js";
import { CaseYamlSchema } from "./case.js";
import { parseDropdownAct, quotedParts } from "./dropdown-act.js";
import {
  formatAssertDomPlain,
  normalizeLabelText,
  parseDialogFieldsAssert,
  parseFieldErrorAsserts,
  promoteFieldStateAsserts,
  promoteQuotedClicks,
} from "./field-state.js";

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
  // 注意：纯滚动句由 looksLikeScrollAction 优先处理，不进前置
  const actionVerb =
    /^(点击|点开|打开|进入|选择|输入|填写|提交|保存|切换|滚动|查看|确认|关闭|删除|新建|搜索)/;
  if (actionVerb.test(t)) return false;
  if (looksLikeScrollAction(t)) return false;
  return /(权限|存在|具备|已登录|未接通|无录音|无报告|前置|准备|账号|状态为)/.test(
    t,
  );
}

/** Whether natural-language step is primarily a scroll / swipe. */
export function looksLikeScrollAction(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  // 排除「滚动条存在」等非操作
  if (/^(存在|具备|有).*(滚动|滑动)/.test(t)) return false;
  return /(滚动|下滑|上滑|左滑|右滑|滚到|滚至|滑动|scroll\b)/i.test(t);
}

export interface ParsedScrollHint {
  scrollTarget: string;
  scrollDirection: ScrollDirection;
  scrollType: ScrollType;
  scrollDistance: number | "";
  scrollUntil: string;
}

/**
 * Extract structured scroll fields from Chinese / mixed step text.
 * Returns null if text is not a scroll instruction.
 */
export function parseScrollHint(
  text: string,
  expectedHint?: string,
): ParsedScrollHint | null {
  const t = text.trim();
  if (!looksLikeScrollAction(t)) return null;

  let scrollDirection: ScrollDirection = "down";
  if (/(向左|左滑|往左|scroll\s*left)/i.test(t)) scrollDirection = "left";
  else if (/(向右|右滑|往右|scroll\s*right)/i.test(t)) scrollDirection = "right";
  else if (/(向上|上滑|往上|滚到顶|滚至顶|顶部|scroll\s*up|scrollToTop)/i.test(t)) {
    scrollDirection = "up";
  } else if (
    /(向下|下滑|往下|滚到底|滚至底|底部|scroll\s*down|scrollToBottom)/i.test(t)
  ) {
    scrollDirection = "down";
  }

  let scrollType: ScrollType = "singleAction";
  if (/(滚到底|滚至底|滑到底|最底部|scrollToBottom)/i.test(t)) {
    scrollType = "scrollToBottom";
  } else if (/(滚到顶|滚至顶|滑到顶|最顶部|scrollToTop)/i.test(t)) {
    scrollType = "scrollToTop";
  } else if (/(滚到最右|scrollToRight)/i.test(t)) {
    scrollType = "scrollToRight";
  } else if (/(滚到最左|scrollToLeft)/i.test(t)) {
    scrollType = "scrollToLeft";
  }

  let scrollTarget = "";
  const quotedIn = t.match(
    /在[「""']([^」""']+)[」""'](?:中|内|里|区域)?/,
  );
  const plainIn = t.match(
    /在\s*([^\s，,。；;]{2,24}?)(?:中|内|里)(?:\s|，|,|。|$|向下|向上|滚动|滑动|下滑|上滑)/,
  );
  if (quotedIn?.[1]) scrollTarget = quotedIn[1].trim();
  else if (plainIn?.[1]) scrollTarget = plainIn[1].trim();
  else {
    const container = t.match(
      /(弹窗(?:内容|表单)?(?:区域)?|对话框(?:内容)?|抽屉(?:内容)?|表单区域|表单|列表区域|列表|侧栏|面板)/,
    );
    if (container?.[1]) scrollTarget = container[1];
  }

  let scrollUntil = "";
  const untilQuoted = t.match(
    /直到[「""']([^」""']+)[」""'](?:可见|出现|显示)?/,
  );
  const untilPlain = t.match(
    /直到\s*(.+?)(?:可见|出现|显示)\s*$/,
  );
  const rollTo = t.match(
    /滚到[「""']?(.+?)[」""']?\s*(?:可见|出现|显示)/,
  );
  if (untilQuoted?.[1]) scrollUntil = untilQuoted[1].trim();
  else if (untilPlain?.[1]) scrollUntil = untilPlain[1].trim();
  else if (rollTo?.[1]) scrollUntil = rollTo[1].trim();

  const exp = (expectedHint ?? "").trim();
  if (!scrollUntil && exp) {
    // 期望「xxx 可见」→ until
    const expVis = exp.match(/^(.+?)(?:可见|出现|显示)$/);
    if (expVis?.[1]) scrollUntil = expVis[1].trim();
    else if (/(可见|出现|显示)/.test(exp) || exp.length <= 40) {
      scrollUntil = exp.replace(/(可见|出现|显示)/g, "").trim() || exp;
    }
  }

  let scrollDistance: number | "" = "";
  const dist = t.match(/(\d+)\s*(?:px|像素点|像素)/i);
  if (dist?.[1]) {
    const n = Number(dist[1]);
    if (n >= 50 && n <= 5000) scrollDistance = n;
  }

  return {
    scrollTarget,
    scrollDirection,
    scrollType,
    scrollDistance,
    scrollUntil,
  };
}

/** Build a form scroll step from free text (+ optional expected). */
export function scrollStepFromText(
  text: string,
  expectedHint?: string,
): CaseFormStep | null {
  const hint = parseScrollHint(text, expectedHint);
  if (!hint) return null;
  return {
    key: newKey(),
    kind: "scroll",
    action: "",
    expected: "",
    scrollTarget: hint.scrollTarget,
    scrollDirection: hint.scrollDirection,
    scrollType: hint.scrollType,
    scrollDistance: hint.scrollDistance,
    scrollUntil: hint.scrollUntil,
  };
}

/** Expected text that needs an open dropdown to be verifiable on screen. */
export function looksLikeDropdownAssert(expected: string): boolean {
  const t = expected.trim();
  if (!t) return false;
  return /(字典|下拉选项|下拉为|下拉列表|模糊筛选|选项.*刷新|下拉.*刷新|字典.*刷新|可多选|已选项)/.test(
    t,
  );
}

/**
 * Guess dropdown field label from action / expected.
 * Prefers quoted names near 下拉/展开.
 */
export function extractDropdownFieldName(
  action: string,
  expected: string,
): string {
  const a = action.trim();
  const e = expected.trim();
  const patterns = [
    /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*下拉/,
    /展开\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
    /展开\s*([^\s，,；;。]{1,40}?)\s*下拉/,
    /点击\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:的)?下拉/,
  ];
  for (const re of patterns) {
    const m = a.match(re);
    if (m?.[1]) return m[1].trim();
  }
  const fromExp =
    e.match(/[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:下拉|字典|选项)/) ||
    e.match(/([^\s，,；;。]{1,20})字典/);
  if (fromExp?.[1]) {
    let name = fromExp[1].trim();
    // 「中心字典」→ 优先用 action 里的完整字段名
    if (name === "中心" && /生成任务的中心/.test(a)) return "生成任务的中心";
    if (name === "项目" && /「项目」|项目下拉/.test(a)) return "项目";
    if (name.endsWith("字典")) name = name.replace(/字典$/, "");
    return name;
  }
  if (/生成任务的中心/.test(a)) return "生成任务的中心";
  if (/化合物/.test(a) && /下拉|字典/.test(a + e)) return "化合物";
  if (/项目/.test(a) && /下拉|字典/.test(a + e)) return "项目";
  return "目标";
}

const DROPDOWN_CODE =
  /(?:试验编号|中心编号|编号)\s*([A-Za-z0-9][A-Za-z0-9._-]{0,24})/g;

function extractExactDropdownOptions(
  action: string,
  expected: string,
  field: string,
): string[] {
  const text = `${action}\n${expected}`;
  const fieldN = normalizeLabelText(field);
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string) => {
    const option = raw.trim();
    if (!option) return;
    const n = normalizeLabelText(option);
    if (!n || n === fieldN || seen.has(option)) return;
    seen.add(option);
    out.push(option);
  };
  for (const q of quotedParts(text)) push(q);
  for (const m of text.matchAll(DROPDOWN_CODE)) {
    if (m[1]) push(m[1]);
  }
  return out;
}

/**
 * If a dropdown/dictionary expected already has exact option names, rewrite to a
 * parseDropdownAct sentence. If not, keep the original step (do not invent
 * 「打开并选择一个选项」 / 「选择一个可选值」).
 */
export function expandDropdownVerifySteps(
  form: CaseFormModel,
  warnings?: string[],
): void {
  const next: CaseFormStep[] = [];

  for (const s of form.steps) {
    if (s.kind === "scroll") {
      next.push(s);
      continue;
    }
    const action = (s.action ?? "").trim();
    const expected = (s.expected ?? "").trim();
    if (!looksLikeDropdownAssert(expected)) {
      next.push({ ...s, kind: s.kind ?? "step" });
      continue;
    }
    if (parseDropdownAct(action)) {
      next.push({ ...s, kind: s.kind ?? "step" });
      continue;
    }

    const field = extractDropdownFieldName(action, expected);
    const options = extractExactDropdownOptions(action, expected, field);
    if (options.length > 0) {
      const nextAction =
        options.length === 1
          ? `将「${field}」选择为「${options[0]}」`
          : `将「${field}」选择为「${options.join("」和「")}」`;
      if (parseDropdownAct(nextAction)) {
        next.push({
          ...s,
          kind: s.kind ?? "step",
          action: nextAction,
        });
        warnings?.push(`已将「${field}」下拉收成精确选择句`);
        continue;
      }
    }

    next.push({ ...s, kind: s.kind ?? "step" });
    warnings?.push(
      `「${field}」下拉无精确选项，保持原文（将走视觉模型）`,
    );
  }

  form.steps = next;
}

/** Convert plain action/expected rows that describe scrolling into kind=scroll. */
export function promoteScrollSteps(
  form: CaseFormModel,
  warnings?: string[],
): void {
  const next: CaseFormStep[] = [];
  for (const s of form.steps) {
    if (s.kind === "scroll") {
      next.push(s);
      continue;
    }
    const action = (s.action ?? "").trim();
    const expected = (s.expected ?? "").trim();
    if (!action) {
      next.push({ ...s, kind: s.kind ?? "step" });
      continue;
    }
    const scroll = scrollStepFromText(
      action,
      isEmptyExpected(expected) ? undefined : expected,
    );
    if (!scroll) {
      next.push({ ...s, kind: s.kind ?? "step" });
      continue;
    }
    next.push(scroll);
    warnings?.push(`「${action.slice(0, 28)}」已识别为滚动步骤（scroll）`);
    if (
      !isEmptyExpected(expected) &&
      !/(可见|出现|显示)/.test(expected) &&
      expected !== scroll.scrollUntil
    ) {
      next.push({
        key: newKey(),
        kind: "step",
        action: "",
        expected,
      });
    }
  }
  form.steps = next;
}

/**
 * Form model → executable CaseYaml steps.
 * - 仅前置语义 + 无期望 → preconditions
 * - 有操作 → act
 * - 有期望 → assert
 */
export function formToCaseYaml(form: CaseFormModel): CaseYaml {
  const working: CaseFormModel = {
    ...form,
    steps: form.steps.map((s) => ({ ...s })),
  };
  promoteQuotedClicks(working);
  promoteFieldStateAsserts(working);

  const name = working.name.trim() || working.slug.trim() || "未命名用例";
  const slug = working.slug.trim() || suggestSlug(name);
  const preconditions = [...working.preconditions.map((p) => p.trim()).filter(Boolean)];
  const steps: CaseStep[] = [];

  for (const row of working.steps) {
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
      const scrollType = row.scrollType ?? "singleAction";
      const includeScrollType = !until || scrollType !== "singleAction";
      steps.push({
        scroll: {
          ...(target ? { target } : {}),
          direction: row.scrollDirection ?? "down",
          ...(includeScrollType ? { scrollType } : {}),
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
    const errorFields = parseFieldErrorAsserts(expected);
    if (errorFields?.length && !/^DOM断言/i.test(action)) {
      if (action) steps.push({ act: action });
      steps.push({ assertDom: { fields: errorFields } });
      continue;
    }
    const dialog = parseDialogFieldsAssert(expected);
    if (dialog && !/^DOM断言/i.test(action)) {
      if (action) steps.push({ act: action });
      steps.push({
        assertDom: {
          ...(dialog.scope ? { scope: dialog.scope } : {}),
          mustShow: dialog.fields.map((f) => f.name),
          fields: dialog.fields,
        },
      });
      continue;
    }
    // Round-trip assertDom encoded as form step
    if (/^DOM断言/i.test(action) || action.toLowerCase().startsWith("assertdom")) {
      const scopeMatch = action.match(/scope\s*=\s*([^\s；;]+)/i);
      const fieldMatch = action.match(/field\s*=\s*([^\s；;]+)/i);
      const showMatch = expected.match(/应显示[：:]\s*([^；;]+)/);
      const hideMatch = expected.match(/应隐藏[：:]\s*([^；;]+)/);
      const valueMatch = expected.match(/应取值[：:]\s*([^；;]+)/);
      const mustShow = showMatch?.[1]
        ? showMatch[1].split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
        : [];
      const mustHide = hideMatch?.[1]
        ? hideMatch[1].split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
        : [];
      const fieldName = fieldMatch?.[1]?.trim();
      const field = fieldName
        ? {
            name: fieldName,
            ...(valueMatch?.[1] ? { value: valueMatch[1].trim() } : {}),
            ...(/应禁用/.test(expected) ? { disabled: true } : {}),
            ...(/应只读/.test(expected) ? { readonly: true } : {}),
            ...(/应无报错/.test(expected)
              ? { error: false as const }
              : /应报错/.test(expected)
                ? { error: true as const }
                : {}),
          }
        : undefined;
      if (mustShow.length || mustHide.length || field) {
        steps.push({
          assertDom: {
            ...(scopeMatch?.[1] ? { scope: scopeMatch[1] } : {}),
            ...(mustShow.length ? { mustShow } : {}),
            ...(mustHide.length ? { mustHide } : {}),
            ...(field ? { fields: [field] } : {}),
          },
        });
        continue;
      }
    }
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
    if ("assertDom" in step) {
      flushActOnly();
      const plain = formatAssertDomPlain(step.assertDom);
      steps.push({
        key: newKey(),
        kind: "step",
        action: plain.action,
        expected: plain.expected,
      });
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
 *   步骤1: 步骤：...，期望结果：...步骤2: ...
 *   （聊天/Agent 粘贴：编号可在句中，期望可与操作同一行）
 *
 *   入口：...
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
    extractEntryTitle(raw) ||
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

      const scrollStep = scrollStepFromText(
        action,
        isEmptyExpected(expected) ? undefined : expected,
      );
      if (scrollStep) {
        form.steps.push(scrollStep);
        warnings.push(
          `「${action.slice(0, 28)}」已识别为滚动步骤（scroll）`,
        );
        // 期望若是业务断言（不像「可见」），在滚动后再加 assert
        if (
          !isEmptyExpected(expected) &&
          !/(可见|出现|显示)/.test(expected) &&
          expected.trim() !== scrollStep.scrollUntil
        ) {
          form.steps.push({
            key: newKey(),
            kind: "step",
            action: "",
            expected: expected.trim(),
          });
        }
        continue;
      }

      form.steps.push({
        key: newKey(),
        kind: "step",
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
        .replace(/^步骤\s*\d+[:：.、]?\s*/, "")
        .replace(/^\d+[\.、)\]]\s*/, "")
        .replace(/^[-*]\s*/, "")
        .replace(/^(步骤|操作)[:：]\s*/, "");
      if (stepLine) {
        const pair = extractActionExpected(stepLine);
        current = {
          key: newKey(),
          kind: "step",
          action: pair.action || stepLine,
          expected: pair.expected,
        };
        form.steps.push(current);
      }
    }
    // line 模式：按 action 文案二次提升为 scroll
    promoteScrollSteps(form, warnings);
  }

  if (form.preconditions.length === 0) {
    form.preconditions = ["session.ready"];
  } else if (!form.preconditions.some((p) => p.includes("session.ready"))) {
    form.preconditions.unshift("session.ready");
  }

  expandDropdownVerifySteps(form, warnings);
  promoteQuotedClicks(form, warnings);
  promoteFieldStateAsserts(form, warnings);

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

/** First segment of 入口/导航, used only when the paste has no 用例名称. */
function extractEntryTitle(raw: string): string | null {
  const m = raw.match(/(?:入口|导航)\s*[:：]\s*([^\n→,]{2,40})/);
  const t = m?.[1]?.trim();
  return t || null;
}

interface RawBlock {
  action: string;
  expected: string;
}

const STEP_NUM_HEADER = /^\s*步骤\s*\d+\s*[:：.、]?\s*/;

function normalizeHeaderIndex(raw: string, matchIndex: number, matched: string): number {
  let i = matchIndex;
  if (matched.startsWith("\n")) i += 1;
  while (i < raw.length && /[ \t\r]/.test(raw[i]!)) i += 1;
  return i;
}

/**
 * Locate「步骤 N」headers. Line-start matches keep the Jira style（colon optional）.
 * Mid-line matches require a delimiter so「不报错步骤2:」still splits, while
 * 「这是步骤1的复现」without colon does not.
 */
function findStepHeaders(raw: string): number[] {
  const seen = new Set<number>();
  const indices: number[] = [];
  const push = (index: number) => {
    if (seen.has(index)) return;
    seen.add(index);
    indices.push(index);
  };

  const lineRe = /(?:^|\n)\s*步骤\s*\d+\s*[:：.]?/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(raw))) {
    push(normalizeHeaderIndex(raw, m.index, m[0]));
  }

  const inlineRe = /步骤\s*\d+\s*[:：.、]/g;
  while ((m = inlineRe.exec(raw))) {
    push(m.index);
  }

  indices.sort((a, b) => a - b);
  return indices;
}

function splitStepBlocks(raw: string): RawBlock[] {
  const indices = findStepHeaders(raw);
  if (indices.length === 0) {
    return parseInlinePairs(raw);
  }

  const blocks: RawBlock[] = [];
  const preamble = raw.slice(0, indices[0]!).trim();
  blocks.push(...extractPreambleBlocks(preamble));

  for (let i = 0; i < indices.length; i++) {
    const start = indices[i]!;
    const end = i + 1 < indices.length ? indices[i + 1]! : raw.length;
    const chunk = raw.slice(start, end);
    const body = chunk.replace(STEP_NUM_HEADER, "").trim();
    blocks.push(extractActionExpected(body));
  }
  return blocks.filter((b) => b.action || b.expected);
}

function extractPreambleBlocks(preamble: string): RawBlock[] {
  const text = preamble
    .replace(/^(?:用例名称|标题|名称)[:：]\s*.+$/m, "")
    .replace(/^#\s+.+$/m, "")
    .trim();
  if (!text) return [];

  const entry = text.match(/(?:入口|导航|路径)\s*[:：]\s*([\s\S]+)/);
  if (entry?.[1]) {
    const blocks: RawBlock[] = [];
    const before = text.slice(0, entry.index).trim();
    if (before) blocks.push(...plainPreambleBlocks(before));
    const action = stripEntryPrefix(entry[1]);
    if (action) blocks.push({ action, expected: "" });
    return blocks;
  }
  return plainPreambleBlocks(text);
}

function plainPreambleBlocks(text: string): RawBlock[] {
  const labeled = text.match(/^(?:前置条件|前置|前提|准备)\s*[:：]\s*([\s\S]+)/);
  const body = (labeled?.[1] ?? text).trim();
  if (!body) return [];
  if (
    labeled ||
    looksLikePrecondition(body) ||
    /^(前置|前提|准备)/.test(text)
  ) {
    return [{ action: body, expected: "" }];
  }
  if (/(点击|选择|进入|打开|填写|选|保存)/.test(body)) {
    return [{ action: stripEntryPrefix(body), expected: "" }];
  }
  return [];
}

function stripEntryPrefix(s: string): string {
  return s.replace(/^(?:入口|导航|路径)\s*[:：]\s*/, "").trim();
}

function parseInlinePairs(raw: string): RawBlock[] {
  // If content has 步骤： and 期望结果： pairs without 步骤 N headers
  if (!/步骤\s*[:：]/.test(raw) && !/(?:期望结果|期望|预期)\s*[:：]/.test(raw)) {
    return [];
  }
  const parts = /步骤\s*[:：]/.test(raw)
    ? raw.split(/(?=步骤\s*[:：])/)
    : [raw];
  const blocks: RawBlock[] = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    blocks.push(extractActionExpected(part));
  }
  return blocks.filter((b) => b.action || b.expected);
}

function lastExpectedLabel(
  s: string,
): { index: number; length: number } | null {
  const re = /[-*]?\s*(?:期望结果|期望|预期)\s*[:：]\s*/g;
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) last = m;
  if (!last) return null;
  return { index: last.index, length: last[0].length };
}

function extractActionExpected(body: string): RawBlock {
  const s = body.replace(STEP_NUM_HEADER, "").trim();
  const label = lastExpectedLabel(s);

  let action = "";
  let expected = "";
  if (label) {
    action = stripActionLabel(s.slice(0, label.index));
    expected = cleanField(s.slice(label.index + label.length));
  } else {
    action = stripActionLabel(s);
  }

  if (!action && !expected) {
    action = cleanField(s);
  }

  action = stripEntryPrefix(action);
  return { action, expected };
}

function stripActionLabel(s: string): string {
  return cleanField(
    s
      .replace(/^\s*[-*]?\s*(?:步骤|操作)\s*[:：]\s*/, "")
      .replace(/[,，;；、]+$/u, ""),
  );
}

function cleanField(s: string): string {
  return s
    .split("\n")
    .map((l) => l.replace(/^\s*[-*]\s*/, "").trim())
    .filter((l) => l && !/^步骤\s*\d+/.test(l))
    .join("\n")
    .trim();
}
