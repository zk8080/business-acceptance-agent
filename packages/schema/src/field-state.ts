import type { CaseStep, CaseYaml } from "./case.js";
import type { CaseFormModel, CaseFormStep } from "./plain-case.js";
import { parseCheckboxAct } from "./checkbox-act.js";
import { parseDateAct } from "./date-act.js";
import { parseDropdownAct } from "./dropdown-act.js";
import { isFilterSearchField, parseInputAct } from "./input-act.js";
import { parseColumnFilterAct } from "./column-filter-act.js";
import { parseRowActionClick } from "./row-action-act.js";
import { parseWaitSleep } from "./wait-act.js";
import { parseListFilterAssert, rewriteOralListFilter } from "./list-assert.js";
import { parseRowCellAssert } from "./row-cell-assert.js";

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/;
const QUOTE_ALL = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;
const FIELD_ERROR_HINT =
  /变红|校验失败|报错|提示必填|下方提示|必填红框|form-item-explain|has-error/;
const FIELD_ERROR_SKIP_NAME = /^(必填|请选择|请输入|不能为空)$/;
const FIELD_ERROR_COMPOSE = /然后点击|接着点击|点击「/;
const LOCKED = /只读|不可改|不可修改|不能改|不能修改|禁用|disabled|readonly/i;
const ACT_CLICK =
  /^(点击|点开|单击|按下)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:按钮|链接)?\s*$/;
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
  /** Label required mark (`*-form-item-required`), not validation error class. */
  required?: boolean;
}

export interface DialogFieldsAssert {
  scope?: string;
  fields: FieldStateAssert[];
}

export type StepPreviewBackend = "playwright" | "midscene";

export interface StepPreview {
  backend: StepPreviewBackend;
  label: string;
  hint: string;
  /** True when save-time rewrite can turn a VL assert into DOM. */
  canRewrite?: boolean;
  /** Action and expected disagree (card stays grey for compileGate). */
  mixed?: boolean;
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

const REQUIRED_MARK_VETO =
  /然后|接着|并且|提示成功|弹窗关闭|关闭弹窗|校验失败|变红|下方提示|提示必填|字段为/;
const REQUIRED_SCOPE_PREFIX =
  /^[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*弹窗[：:]/;
const REQUIRED_MARK_GROUP =
  /((?:[「"'【\[]([^」"'】\]]{1,40})[」"'】\]][、，,]?\s*)+)(必填|选填|可选)/g;
const ORAL_DIALOG_FIELDS_HEAD =
  /^(?:弹出|出现|显示)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*弹窗[，,。]?\s*(?:可见[，,。]?)?(?:字段为[：:]?|字段[：:])\s*(.+)$/;
const ORAL_DIALOG_FIELD_BIT =
  /^(?:[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]|([^（() ]{1,40}))\s*[（(](必填|选填|可选)[）)]$/;

/**
 * Catalog: 「名称」、「导出类型」、「化合物」必填；「描述」选填
 * Optional scope prefix: 「新增」弹窗：…
 * Required/optional is the label asterisk class, not 校验失败.
 */
export function parseRequiredMarkAsserts(
  text: string,
): DialogFieldsAssert | null {
  let t = text.trim().replace(/[。；;]+$/g, "");
  if (!t || REQUIRED_MARK_VETO.test(t) || FIELD_ERROR_COMPOSE.test(t)) {
    return null;
  }
  if (/^(?:弹出|出现|显示)\s*[「"'【\[]/.test(t)) return null;

  let scope: string | undefined;
  const prefix = t.match(REQUIRED_SCOPE_PREFIX);
  if (prefix?.[1]) {
    scope = normalizeLabelText(prefix[1]);
    if (!scope) return null;
    t = t.slice(prefix[0].length).trim();
  }
  if (!t) return null;

  const fields: FieldStateAssert[] = [];
  const seen = new Set<string>();
  let last = 0;
  const re = new RegExp(REQUIRED_MARK_GROUP.source, "g");
  for (const m of t.matchAll(re)) {
    const at = m.index ?? 0;
    const gap = t.slice(last, at).replace(/[；;、，,\s]+/g, "");
    if (gap) return null;
    const chunk = m[1] ?? "";
    const names = [
      ...chunk.matchAll(/[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g),
    ]
      .map((q) => normalizeLabelText(q[1] ?? ""))
      .filter((n) => n && !FIELD_ERROR_SKIP_NAME.test(n));
    if (!names.length) return null;
    const required = m[3] === "必填";
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      fields.push({ name, required });
    }
    last = at + m[0].length;
  }
  if (!fields.length) return null;
  const tail = t.slice(last).replace(/[；;。、，,\s]+/g, "");
  if (tail) return null;
  return { ...(scope ? { scope } : {}), fields };
}

function formatRequiredMarkPlain(
  scope: string | undefined,
  fields: Array<{ name: string; required?: boolean }>,
): string | null {
  if (!fields.length) return null;
  if (fields.some((f) => !f.name.trim() || f.required === undefined)) {
    return null;
  }
  const req = fields
    .filter((f) => f.required === true)
    .map((f) => `「${f.name.trim()}」`);
  const opt = fields
    .filter((f) => f.required === false)
    .map((f) => `「${f.name.trim()}」`);
  if (req.length + opt.length !== fields.length) return null;
  const parts: string[] = [];
  if (req.length) parts.push(`${req.join("、")}必填`);
  if (opt.length) parts.push(`${opt.join("、")}选填`);
  const body = parts.join("；");
  const title = (scope ?? "").trim();
  return title ? `「${title}」弹窗：${body}` : body;
}

/**
 * 弹出「新增」弹窗，字段为：名称（必填）、描述（选填）
 * → 「新增」弹窗：「名称」必填；「描述」选填
 * Authoring light-promote only; catalog parse does not accept this oral form.
 */
export function rewriteOralFieldMarks(text: string): string | null {
  const t = text.trim().replace(/[。；;]+$/g, "");
  if (!t || FIELD_ERROR_COMPOSE.test(t)) return null;
  if (/然后|接着|并且|提示成功|弹窗关闭|关闭弹窗/.test(t)) return null;
  const head = t.match(ORAL_DIALOG_FIELDS_HEAD);
  if (!head?.[1] || !head[2]) return null;
  const scope = normalizeLabelText(head[1]);
  if (!scope) return null;
  const parts = head[2]
    .split(/[、，,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 24) return null;
  const fields: FieldStateAssert[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const bit = part.match(ORAL_DIALOG_FIELD_BIT);
    if (!bit) return null;
    const name = normalizeLabelText(bit[1] || bit[2] || "");
    if (!name || FIELD_ERROR_SKIP_NAME.test(name)) return null;
    if (seen.has(name)) continue;
    seen.add(name);
    const mark = bit[3];
    fields.push({
      name,
      required: mark === "必填",
    });
  }
  return formatRequiredMarkPlain(scope, fields);
}

/** Catalog first; oral 弹出…字段为 is rewritten then parsed (存量仍走 PW). */
export function parseDialogFieldsAssert(
  text: string,
): DialogFieldsAssert | null {
  const catalog = parseRequiredMarkAsserts(text);
  if (catalog) return catalog;
  const rewritten = rewriteOralFieldMarks(text);
  if (!rewritten) return null;
  return parseRequiredMarkAsserts(rewritten);
}

export interface DismissResultAssert {
  closeDialog: boolean;
  toast?: string;
  /** Leftover business prose still goes VL. */
  remainder?: string;
}

const TOAST_HINT =
  /^提示\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:[，,、]\s*(.*))?$/;
const LIST_FIRST_ROW = /(?:列表|表格)第一行/;

function extractToastPhrase(text: string): string | undefined {
  const quoted = text.match(
    /提示\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  if (quoted?.[1]) return quoted[1].trim();
  const bare = text.match(/(新增成功|保存成功|创建成功)/);
  return bare?.[1];
}

/**
 * Catalog: 弹窗关闭 / 提示「新增成功」 / 弹窗关闭，提示「新增成功」
 * 列表第一行 is the keyword for "look at the list": wait overlay gone, then
 * first-row cell or remainder. 新增成功 is only a toast companion, not the gate.
 */
export function parseDismissResultAssert(
  text: string,
): DismissResultAssert | null {
  const t = text.trim().replace(/[。；;]+$/g, "");
  if (!t || FIELD_ERROR_COMPOSE.test(t) || /然后|接着|并且/.test(t)) {
    return null;
  }
  if (/^(未能|没有)/.test(t)) return null;
  const toastOnly = t.match(
    /^提示\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*$/,
  );
  if (toastOnly?.[1]) {
    return { closeDialog: false, toast: toastOnly[1].trim() };
  }
  const close = t.match(/^(弹窗|弹框|对话框)关闭\s*(?:[，,、]\s*(.*))?$/);
  if (close) {
    const rest = (close[2] ?? "").trim();
    if (!rest) return { closeDialog: true };
    const toastRest = rest.match(TOAST_HINT);
    if (toastRest?.[1]) {
      const remainder = (toastRest[2] ?? "").trim();
      return {
        closeDialog: true,
        toast: toastRest[1].trim(),
        ...(remainder ? { remainder } : {}),
      };
    }
    return { closeDialog: true, remainder: rest };
  }
  if (LIST_FIRST_ROW.test(t)) {
    const toast = extractToastPhrase(t);
    const remainder = t
      .replace(/提示\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g, " ")
      .replace(/新增成功|保存成功|创建成功/g, " ")
      .replace(/[且，,、]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return {
      closeDialog: true,
      ...(toast ? { toast } : {}),
      ...(remainder ? { remainder } : {}),
    };
  }
  return null;
}

export interface FirstRowAssert {
  column: string;
  value: string;
}

const FIRST_ROW_CATALOG =
  /^(?:列表|表格)第一行(?:的)?\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:为|是)\s*[「"'【\[]?([^」"'】\[\]]{1,40}?)[」"'】\]]?\s*$/;

function parseFirstRowCatalog(text: string): FirstRowAssert | null {
  const t = text.trim().replace(/[。；;]+$/g, "");
  const m = t.match(FIRST_ROW_CATALOG);
  if (!m?.[1] || m[2] == null) return null;
  const column = normalizeLabelText(m[1]);
  const value = m[2].trim();
  if (!column || !value) return null;
  return { column, value };
}

/** 列表第一行出现该数据，任务列表数字为 0 → 列表第一行「任务列表」为 0 */
export function rewriteOralFirstRow(text: string): string | null {
  const t = text.trim().replace(/[。；;]+$/g, "");
  if (!/(?:列表|表格)第一行/.test(t)) return null;
  const quoted = t.match(
    /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:数字为|为)\s*[「"'【\[]?([^」"'】\[\]]{1,20}?)[」"'】\]]?/,
  );
  if (quoted?.[1] && quoted[2] && !/该数据|第一行/.test(quoted[1])) {
    return `列表第一行「${normalizeLabelText(quoted[1])}」为 ${quoted[2].trim()}`;
  }
  const bare = t.match(/([\u4e00-\u9fff]{2,12})数字为\s*[「"]?(\d+)[」"]?/);
  if (bare?.[1] && bare[2]) {
    return `列表第一行「${bare[1]}」为 ${bare[2]}`;
  }
  return null;
}

/** Catalog: 列表第一行「任务列表」为 0. Oral remainder is rewritten. */
export function parseFirstRowAssert(text: string): FirstRowAssert | null {
  const catalog = parseFirstRowCatalog(text);
  if (catalog) return catalog;
  const rewritten = rewriteOralFirstRow(text);
  if (!rewritten) return null;
  return parseFirstRowCatalog(rewritten);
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
  // 「名称」为「x」的「任务列表」加 1 is a row cell, not a form field.
  if (parseRowCellAssert(t)) return null;
  if (namedVal) {
    const after = t
      .slice((namedVal.index ?? 0) + namedVal[0].length)
      .replace(/[。；;]+$/g, "")
      .trim();
    if (
      after &&
      !/^(?:且)?(?:只读|不可改|不可修改|不能改|不能修改|禁用|disabled|readonly)\s*$/i.test(
        after,
      )
    ) {
      return null;
    }
  }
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
  if (field.required === true) parts.push("应必填");
  else if (field.required === false) parts.push("应选填");
  return parts.join("；");
}

/** Author-facing 大白话 for an assertDom step. Never show `DOM断言 scope=`. */
export function formatAssertDomPlain(assertDom: {
  scope?: string;
  mustShow?: string[];
  mustHide?: string[];
  fields?: Array<{
    name: string;
    value?: string;
    disabled?: boolean;
    readonly?: boolean;
    error?: boolean;
    required?: boolean;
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

  if (hide.length === 0) {
    const inventory = formatDialogFieldsPlain(assertDom.scope, fields);
    if (inventory) {
      const extraShow = show.filter(
        (s) =>
          !fields.some(
            (f) => normalizeLabelText(s) === normalizeLabelText(f.name),
          ),
      );
      if (extraShow.length === 0) return { action: "", expected: inventory };
    }
  }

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

function formatDialogFieldsPlain(
  scope: string | undefined,
  fields: Array<{
    name: string;
    value?: string;
    disabled?: boolean;
    readonly?: boolean;
    error?: boolean;
    required?: boolean;
  }>,
): string | null {
  if (!fields.length) return null;
  if (
    fields.some(
      (f) =>
        f.value ||
        f.disabled ||
        f.readonly ||
        f.error !== undefined,
    )
  ) {
    return null;
  }
  return formatRequiredMarkPlain(scope, fields);
}

function formatFieldStatePlain(field: {
  name: string;
  value?: string;
  disabled?: boolean;
  readonly?: boolean;
  error?: boolean;
  required?: boolean;
}): string | null {
  const name = field.name.trim();
  if (!name) return null;
  if (field.error === false) return `「${name}」无校验错误`;
  if (field.error === true) return `「${name}」校验失败`;
  const locked = field.disabled ? "不可改" : field.readonly ? "只读" : "";
  if (field.value && locked) return `「${name}」为「${field.value}」且${locked}`;
  if (field.value) return `「${name}」为「${field.value}」`;
  if (locked) return `「${name}」${locked}`;
  if (field.required === true) return `「${name}」必填`;
  if (field.required === false) return `「${name}」选填`;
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
      // Keep 操作+期望 on one card. YAML still stores act + assertDom;
      // caseYamlToForm pairs them back.
      next.push(s);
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
      // Do not split 点击「保存」 + 「名称」为「…」 into a second card.
      next.push(s);
      continue;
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
    const prevTexts = yaml.steps.slice(0, i).flatMap((s) => {
      if ("act" in s) return [s.act];
      if ("assert" in s) return [s.assert];
      return [];
    });
    const listOral = rewriteOralListFilter(step.assert, prevTexts);
    const assertText = listOral ?? step.assert;
    if (parseListFilterAssert(assertText)) {
      steps.push({ assert: assertText });
      continue;
    }
    if (parseRowCellAssert(assertText)) {
      steps.push({ assert: assertText });
      continue;
    }
    if (errorFields?.length) {
      steps.push({ assertDom: { fields: errorFields } });
      continue;
    }
    const dialog = parseDialogFieldsAssert(step.assert);
    if (dialog) {
      steps.push({
        assertDom: {
          ...(dialog.scope ? { scope: dialog.scope } : {}),
          mustShow: dialog.fields.map((f) => f.name),
          fields: dialog.fields,
        },
      });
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

const PREVIEW_VL: StepPreview = {
  backend: "midscene",
  label: "将走视觉模型",
  hint: "复合操作或非白名单断言，由视觉模型执行。",
};

function previewActionPart(action: string, pf: boolean): StepPreview | null {
  if (!action) return null;
  if (parseWaitSleep(action)) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "空等写出的秒数/毫秒，不打视觉模型。",
    };
  }
  if (ACT_CLICK.test(action) && !ACT_VETO.test(action) && pf) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "整句「点击「名称」」走唯一按钮。",
    };
  }
  if (ACT_CLICK_BARE.test(action) && !ACT_VETO.test(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "保存时会补上引号，按短按钮点击。"
        : "短按钮点击在实验开关打开后走 Playwright。",
      canRewrite: true,
    };
  }
  if (parseDateAct(action)) {
    const typed = parseDateAct(action);
    const withTime =
      (typed?.kind === "single" && typed.time) ||
      (typed?.kind === "range" && typed.startTime);
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? withTime
          ? "日期时间点日历格再点时分秒列，面板里点确定，不用 Esc/Enter。"
          : "单日或区间日期点日历格，不打视觉模型。"
        : "打开 Playwright-first 后，日期走日历格。",
    };
  }
  if (parseInputAct(action)) {
    const typed = parseInputAct(action);
    const filterSearch = typed ? isFilterSearchField(typed.field) : false;
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? filterSearch
          ? "漏斗面板里的「在筛选项中搜索」，只填不回车，不打列表搜索框。"
          : "普通输入/清空走 form-item；搜索框只填不提交，不打视觉模型。"
        : "打开 Playwright-first 后，输入为/清空走 DOM。",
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
  if (parseColumnFilterAct(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "按列头找唯一漏斗触发器打开筛选面板，不按字面点「漏斗图标」。"
        : "打开 Playwright-first 后，列筛选走表头漏斗。",
    };
  }
  if (parseRowActionClick(action)) {
    return {
      backend: pf ? "playwright" : "midscene",
      label: pf ? "将走 Playwright" : "将走视觉模型",
      hint: pf
        ? "按列值定位唯一行再点该行操作；无文本图标认 Tooltip / aria-label / title，不点第一行。"
        : "打开 Playwright-first 后，列值行操作走表格 DOM。",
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
  return PREVIEW_VL;
}

function previewExpectedPart(expected: string, pf: boolean): StepPreview | null {
  if (!expected) return null;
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
  const rowCell = parseRowCellAssert(expected);
  if (rowCell) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint:
        rowCell.mode === "add"
          ? "按列值定位唯一行再读单元格；加 N 对比点击该行前记下的数字。"
          : "按列值定位唯一行再读单元格，不看截图。",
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
  const dialog = parseDialogFieldsAssert(expected);
  if (dialog) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "「字段」必填/选填认 label 星号 class，不看截图。",
    };
  }
  const listFilter = parseListFilterAssert(expected);
  if (listFilter) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "按表头读列单元格或分页页码，不看截图。",
    };
  }
  const firstRow = parseFirstRowAssert(expected);
  if (firstRow) {
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "按表头读表格第一行单元格，不看截图。",
    };
  }
  const dismiss = parseDismissResultAssert(expected);
  if (dismiss) {
    if (
      dismiss.remainder &&
      !parseFirstRowAssert(dismiss.remainder) &&
      !parseRowCellAssert(dismiss.remainder)
    ) {
      return {
        backend: "midscene",
        label: "将走视觉模型",
        hint: "弹窗关闭/成功提示可走页面结构，其余仍走视觉。",
      };
    }
    return {
      backend: "playwright",
      label: "将走 Playwright",
      hint: "弹窗关闭等遮罩卸掉；提示认 message；第一行按表头读单元格。",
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
  return PREVIEW_VL;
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

  const actionPrev = previewActionPart(action, pf);
  const expectedPrev = previewExpectedPart(expected, pf);
  if (actionPrev && expectedPrev) {
    if (
      actionPrev.backend === "playwright" &&
      expectedPrev.backend === "playwright"
    ) {
      return {
        backend: "playwright",
        label: "将走 Playwright",
        hint: expectedPrev.hint,
        canRewrite: actionPrev.canRewrite || expectedPrev.canRewrite,
      };
    }
    return {
      backend: "midscene",
      mixed: true,
      label:
        actionPrev.backend === "playwright"
          ? "操作 Playwright · 期望视觉"
          : expectedPrev.backend === "playwright"
            ? "期望 Playwright · 操作视觉"
            : "将走视觉模型",
      hint:
        actionPrev.backend === "playwright"
          ? `执行时操作走页面结构，期望仍走视觉模型。${expectedPrev.hint}`
          : expectedPrev.backend === "playwright"
            ? `执行时期望走页面结构，操作仍走视觉模型。${actionPrev.hint}`
            : expectedPrev.hint,
      canRewrite: actionPrev.canRewrite || expectedPrev.canRewrite,
    };
  }
  if (actionPrev) return actionPrev;
  if (expectedPrev) return expectedPrev;

  return {
    backend: "midscene",
    label: "空步骤",
    hint: "填写操作或期望后再预览。",
  };
}
