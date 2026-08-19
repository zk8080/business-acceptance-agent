import type { CaseStep, CaseYaml } from "./case.js";
import type { CaseFormModel, CaseFormStep } from "./plain-case.js";
import { parseCheckboxAct } from "./checkbox-act.js";
import { parseDateAct } from "./date-act.js";
import { parseDropdownAct } from "./dropdown-act.js";

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/;
const QUOTE_ALL = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;
const FIELD_ERROR_HINT =
  /变红|校验失败|报错|提示必填|下方提示|必填红框|form-item-explain|has-error/;
const FIELD_ERROR_SKIP_NAME = /^(必填|请选择|请输入|不能为空)$/;
const FIELD_ERROR_COMPOSE = /然后点击|接着点击|点击「/;
const LOCKED = /只读|不可改|不可修改|不能改|不能修改|禁用|disabled|readonly/i;
const ACT_CLICK =
  /^(点击|点开|单击|按下)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/;
const ACT_CLICK_BARE = /^(点击|点开|单击|按下)\s*([^\s「"'【\[\]]{1,12})\s*$/;
const ACT_VETO = /然后|接着|同时|之后|并且|打开并|搜索并选择|下拉|字典|筛选/;
const QUOTED_VISIBLE =
  /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(可见|出现|显示|能看到)\s*$/;
const APPEAR_QUOTED =
  /^(出现|显示)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/;
const QUOTED_HIDDEN =
  /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(消失|不可见|不显示)\s*$/;
const URL_SENTENCE =
  /^(?:页面)?(?:地址|URL|url|路径)\s*(包含|为|是)\s*(\S+)\s*$/;

export interface FieldStateAssert {
  name: string;
  value?: string;
  disabled?: boolean;
  readonly?: boolean;
  error?: boolean;
}

export type StepPreviewBackend = "playwright" | "midscene";

export interface StepPreview {
  backend: StepPreviewBackend;
  label: string;
  hint: string;
  /** True when save-time rewrite can turn a VL assert into DOM. */
  canRewrite?: boolean;
}

export function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

/**
 * 「项目」下方提示必填 / 「项目」、「中心」变红.
 * Multiple quoted field names → one assertDom with several fields.
 */
export function parseFieldErrorAsserts(text: string): FieldStateAssert[] | null {
  const t = text.trim();
  if (!t || FIELD_ERROR_COMPOSE.test(t) || !FIELD_ERROR_HINT.test(t)) {
    return null;
  }
  const names = [...t.matchAll(QUOTE_ALL)]
    .map((m) => normalizeLabelText(m[1] ?? ""))
    .filter((n) => n && !FIELD_ERROR_SKIP_NAME.test(n));
  if (names.length === 0) return null;
  const seen = new Set<string>();
  const error = true;
  const out: FieldStateAssert[] = [];
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ name, error });
  }
  return out.length ? out : null;
}

/** Parse "「类型」为「汇总分发」且不可改" / "字段只读，默认「汇总分发」". name may be "". */
export function parseFieldStateAssert(text: string): FieldStateAssert | null {
  const errs = parseFieldErrorAsserts(text);
  if (errs?.length === 1) return errs[0]!;
  const t = text.trim();
  if (!t) return null;
  // Side-clause 只读 (e.g. 已有选中值；名称自动带出且只读) is not a field-state assert.
  // 变红 / 必填项 belong to parseFieldErrorAsserts (above).
  if (/已有选中|自动带出|变红|弹框不|校验不|必填项|标签形式/.test(t)) {
    return null;
  }
  const locked = LOCKED.test(t);
  const namedVal = t.match(
    /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:为|是|显示为|默认(?:为|是)?)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  const defaultVal = t.match(
    /默认(?:为|是|值)?\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  const quotedName = t.match(
    /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:字段)?\s*(?:只读|不可改|不可修改|禁用)/,
  );
  if (!locked && !namedVal) return null;

  let name = "";
  if (namedVal?.[1]) name = namedVal[1];
  else if (quotedName?.[1]) name = quotedName[1];

  const value = namedVal?.[2] ?? defaultVal?.[1];
  if (!locked && !value) return null;
  return {
    name: normalizeLabelText(name),
    ...(value ? { value: value.trim() } : {}),
    ...(locked ? { disabled: true } : {}),
    ...(/(只读|readonly)/i.test(t) ? { readonly: true } : {}),
  };
}

export function inferFieldNameFromContext(prev?: {
  action?: string;
  expected?: string;
  scrollUntil?: string;
}): string | null {
  if (!prev) return null;
  const until = (prev.scrollUntil ?? "").trim();
  if (until) {
    const raw = until.replace(/(可见|出现|显示|能看到|字段|表单项|输入框)+$/g, "");
    const n = normalizeLabelText(raw);
    if (n) return n;
  }
  const expected = (prev.expected ?? "").trim();
  const vis = expected.match(QUOTED_VISIBLE) ?? expected.match(APPEAR_QUOTED);
  if (vis?.[1] || vis?.[2]) {
    const n = normalizeLabelText(vis[1] || vis[2] || "");
    if (n) return n;
  }
  const action = (prev.action ?? "").trim();
  const q = action.match(QUOTE);
  if (q?.[1]) {
    const n = normalizeLabelText(q[1]);
    if (n) return n;
  }
  return null;
}

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

function encodeDomFieldAction(scope: string, field: FieldStateAssert): string {
  const bits = [`DOM断言 scope=${scope || "弹窗"}`];
  if (field.name) bits.push(`field=${field.name}`);
  return bits.join(" ");
}

function encodeDomFieldExpected(field: FieldStateAssert): string {
  const parts: string[] = [];
  if (field.value) parts.push(`应取值：${field.value}`);
  if (field.disabled) parts.push("应禁用");
  if (field.readonly) parts.push("应只读");
  if (field.error === false) parts.push("应无报错");
  else if (field.error === true) parts.push("应报错");
  return parts.join("；");
}

/** Author-facing 大白话 for an assertDom step. Never show `DOM断言 scope=`. */
export function formatAssertDomPlain(assertDom: {
  mustShow?: string[];
  mustHide?: string[];
  fields?: Array<{
    name: string;
    value?: string;
    disabled?: boolean;
    readonly?: boolean;
    error?: boolean;
  }>;
}): { action: string; expected: string } {
  const show = (assertDom.mustShow ?? []).map((s) => s.trim()).filter(Boolean);
  const hide = (assertDom.mustHide ?? []).map((s) => s.trim()).filter(Boolean);
  const fields = assertDom.fields ?? [];
  const field = fields[0];
  const onlyThis =
    fields.length === 1 &&
    Boolean(field?.name) &&
    hide.length === 0 &&
    (show.length === 0 ||
      (show.length === 1 &&
        normalizeLabelText(show[0]!) === normalizeLabelText(field!.name)));

  if (onlyThis && field) {
    const plain = formatFieldStatePlain(field);
    if (plain) return { action: "", expected: plain };
  }

  if (hide.length === 0 && fields.length > 1) {
    const bundled = formatFieldErrorPlain(fields);
    if (bundled) return { action: "", expected: bundled };
  }

  const parts: string[] = [];
  if (show.length) parts.push(`应显示：${show.join("、")}`);
  if (hide.length) parts.push(`应隐藏：${hide.join("、")}`);
  for (const f of fields) {
    const plain = formatFieldStatePlain(f);
    if (plain) parts.push(plain);
  }
  return { action: "", expected: parts.join("；") };
}

function formatFieldErrorPlain(
  fields: Array<{ name: string; error?: boolean }>,
): string | null {
  const errs = fields.filter((f) => f.name.trim() && f.error !== undefined);
  if (!errs.length || errs.length !== fields.length) return null;
  if (errs.some((f) => f.error === false)) return null;
  const names = errs.map((f) => `「${f.name.trim()}」`).join("、");
  return `${names}校验失败`;
}

function formatFieldStatePlain(field: {
  name: string;
  value?: string;
  disabled?: boolean;
  readonly?: boolean;
  error?: boolean;
}): string | null {
  const name = field.name.trim();
  if (!name) return null;
  if (field.error === false) return `「${name}」无校验错误`;
  if (field.error === true) return `「${name}」校验失败`;
  const locked = field.disabled ? "不可改" : field.readonly ? "只读" : "";
  if (field.value && locked) return `「${name}」为「${field.value}」且${locked}`;
  if (field.value) return `「${name}」为「${field.value}」`;
  if (locked) return `「${name}」${locked}`;
  return null;
}

/**
 * Leftover `act: DOM断言 scope=生成任务 field=生成任务的中心名称`.
 * Preview already paints these green; execute must run assertDom, not aiAct.
 */
export function parseDomAssertAct(text: string): {
  scope?: string;
  fields?: FieldStateAssert[];
} | null {
  const t = text.trim();
  if (!/^DOM断言/i.test(t) && !/^assertdom/i.test(t)) return null;
  const scope = t.match(/scope\s*=\s*([^\s；;]+)/i)?.[1]?.trim();
  const fieldRaw = t.match(/field\s*=\s*([^\s；;]+)/i)?.[1]?.trim();
  const name = fieldRaw ? normalizeLabelText(fieldRaw) : "";
  if (!scope && !name) return { fields: [] };
  return {
    ...(scope ? { scope } : {}),
    ...(name ? { fields: [{ name }] } : {}),
  };
}

export function parseEncodedDomField(step: CaseFormStep): FieldStateAssert | null {
  const action = (step.action ?? "").trim();
  if (!/^DOM断言/i.test(action) && !action.toLowerCase().startsWith("assertdom")) {
    return null;
  }
  const fieldMatch = action.match(/field\s*=\s*([^\s；;]+)/i);
  const expected = (step.expected ?? "").trim();
  const valueMatch = expected.match(/应取值[：:]\s*([^；;]+)/);
  const disabled = /应禁用/.test(expected);
  const readonly = /应只读/.test(expected);
  if (!fieldMatch?.[1] && !valueMatch && !disabled && !readonly) return null;
  return {
    name: fieldMatch?.[1] ? normalizeLabelText(fieldMatch[1]) : "",
    ...(valueMatch?.[1] ? { value: valueMatch[1].trim() } : {}),
    ...(disabled ? { disabled: true } : {}),
    ...(readonly ? { readonly: true } : {}),
  };
}

/** Lift NL 只读/默认值 expected into a DOM-encoded form step. */
export function promoteFieldStateAsserts(
  form: CaseFormModel,
  warnings?: string[],
): void {
  const next: CaseFormStep[] = [];
  for (let i = 0; i < form.steps.length; i++) {
    const s = form.steps[i]!;
    if (s.kind === "scroll") {
      next.push(s);
      continue;
    }
    const expected = (s.expected ?? "").trim();
    const errorFields = parseFieldErrorAsserts(expected);
    if (errorFields && errorFields.length > 1) {
      if (s.action.trim()) {
        next.push({ ...s, expected: "" });
      }
      const plain = formatAssertDomPlain({ fields: errorFields });
      next.push({
        key: newKey(),
        kind: "step",
        action: "",
        expected: plain.expected,
      });
      warnings?.push(
        `「${expected.slice(0, 24)}」已改写为 DOM 校验错误断言（不走视觉模型）`,
      );
      continue;
    }
    let parsed = parseFieldStateAssert(expected);
    if (parsed && !parsed.name) {
      const prev = form.steps[i - 1];
      const inferred = inferFieldNameFromContext({
        action: prev?.action,
        expected: prev?.expected,
        scrollUntil: prev?.scrollUntil,
      });
      if (inferred) parsed = { ...parsed, name: inferred };
    }
    if (!parsed?.name) {
      next.push(s);
      continue;
    }
    if (s.action.trim()) {
      next.push({ ...s, expected: "" });
    }
    next.push({
      key: newKey(),
      kind: "step",
      action: encodeDomFieldAction("弹窗", parsed),
      expected: encodeDomFieldExpected(parsed),
    });
    warnings?.push(
      `「${expected.slice(0, 24)}」已改写为 DOM 字段断言（不走视觉模型）`,
    );
  }
  form.steps = next;
}

/** `点击保存` → `点击「保存」` so v1 quoted-click can run. */
export function promoteQuotedClicks(
  form: CaseFormModel,
  warnings?: string[],
): void {
  for (const s of form.steps) {
    if (s.kind === "scroll") continue;
    const action = (s.action ?? "").trim();
    if (ACT_VETO.test(action)) continue;
    const bare = action.match(ACT_CLICK_BARE);
    if (!bare?.[2]) continue;
    if (ACT_CLICK.test(action)) continue;
    const name = bare[2];
    s.action = `${bare[1]}「${name}」`;
    warnings?.push(`「${action}」已规范为 ${s.action}`);
  }
}

export function promoteCaseYamlSteps(yaml: CaseYaml): CaseYaml {
  const steps: CaseStep[] = [];
  for (let i = 0; i < yaml.steps.length; i++) {
    const step = yaml.steps[i]!;
    if (!("assert" in step)) {
      steps.push(step);
      continue;
    }
    const errorFields = parseFieldErrorAsserts(step.assert);
    if (errorFields?.length) {
      steps.push({ assertDom: { fields: errorFields } });
      continue;
    }
    let parsed = parseFieldStateAssert(step.assert);
    if (parsed && !parsed.name) {
      const prev = yaml.steps[i - 1];
      let inferred: string | null = null;
      if (prev && "scroll" in prev && prev.scroll.until) {
        inferred = inferFieldNameFromContext({
          scrollUntil: prev.scroll.until,
        });
      } else if (prev && "assert" in prev) {
        inferred = inferFieldNameFromContext({ expected: prev.assert });
      } else if (prev && "act" in prev) {
        inferred = inferFieldNameFromContext({ action: prev.act });
      }
      if (inferred) parsed = { ...parsed, name: inferred };
    }
    if (!parsed?.name) {
      steps.push(step);
      continue;
    }
    steps.push({
      assertDom: {
        mustShow: [parsed.name],
        fields: [parsed],
      },
    });
  }
  return { ...yaml, steps };
}

function looksLikeDropdownAct(action: string): boolean {
  return /下拉|字典|筛选|选择框|选择为|切换为|类型选/.test(action);
}

export function previewFormStep(
  step: CaseFormStep,
  opts?: { policy?: "playwright_first" | "midscene_only" },
): StepPreview {
  const policy = opts?.policy ?? "playwright_first";
  const pf = policy === "playwright_first";

  if (step.kind === "scroll") {
    const until = (step.scrollUntil ?? "").trim();
    if (until && pf) {
      return {
        backend: "playwright",
        label: "将走 Playwright",
        hint: "有 until，在弹窗容器内滚到可见，不打视觉模型。",
      };
    }
    if (until && !pf) {
      return {
        backend: "midscene",
        label: "将走视觉模型",
        hint: "有 until，但未开「滚动步骤优先 Playwright」，仍走 aiScroll。",
      };
    }
    return {
      backend: "midscene",
      label: "将走视觉模型",
      hint: "无 until 的滚动保持今日 aiScroll。",
    };
  }

  const action = (step.action ?? "").trim();
  const expected = (step.expected ?? "").trim();
  const encoded = parseEncodedDomField(step);
  if (encoded?.name || /^DOM断言/i.test(action)) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "DOM 断言读页面结构，不看截图。",
    };
  }

  const errorFields = parseFieldErrorAsserts(expected);
  if (errorFields?.length) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "认 form-item-explain / 错误 class，不看截图。"
        : "打开 Playwright-first 后，必填红框走 DOM。",
    };
  }

  const field = parseFieldStateAssert(expected);
  if (field) {
    return {
      backend: field.name ? "playwright" : "midscene",
      label: field.name ? "将走 Playwright" : "建议改写",
      hint: field.name
        ? "只读/默认值将按 DOM 字段状态检查。"
        : "只读/默认值缺少字段名，保存时会尽量从上一步推断；否则仍走视觉模型。",
      canRewrite: true,
    };
  }

  if (action && ACT_CLICK.test(action) && !ACT_VETO.test(action) && pf) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "整句「点击「名称」」走唯一按钮。",
    };
  }
  if (action && ACT_CLICK_BARE.test(action) && !ACT_VETO.test(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "保存时会补上引号，按短按钮点击。"
        : "短按钮点击在实验开关打开后走 Playwright。",
      canRewrite: true,
    };
  }

  if (
    (QUOTED_VISIBLE.test(expected) ||
      APPEAR_QUOTED.test(expected) ||
      QUOTED_HIDDEN.test(expected) ||
      URL_SENTENCE.test(expected)) &&
    pf
  ) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "引号可见/消失或 URL 句走 DOM。",
    };
  }

  if (parseDateAct(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "单日或区间日期点日历格，不打视觉模型。"
        : "打开 Playwright-first 后，日期走日历格。",
    };
  }

  if (parseCheckboxAct(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "勾选/取消勾选唯一 checkbox，不打视觉模型。"
        : "打开实验开关后，精确勾选走 Playwright。",
    };
  }

  if (parseDropdownAct(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "能解析出字段和精确选项，打开下拉后先筛选再点唯一项。"
        : "打开实验开关后，精确选项的下拉走 Playwright。",
    };
  }
  if (looksLikeDropdownAct(action)) {
    return {
      backend: "midscene",
      label: "将走视觉模型",
      hint: "选项不唯一（第一个可见/任意一个）或未写精确选项名，仍走视觉模型。",
    };
  }

  if (action || expected) {
    return {
      backend: "midscene",
      label: "将走视觉模型",
      hint: "复合操作或非白名单断言，由视觉模型执行。",
    };
  }

  return {
    backend: "midscene",
    label: "空步骤",
    hint: "填写操作或期望后再预览。",
  };
}
