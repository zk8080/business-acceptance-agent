import type { Locator, Page } from "playwright-core";
import type { AssertDomField, AssertDomParams } from "@baa/ports";
import { normalizeLabelText } from "@baa/schema";

export { normalizeLabelText } from "@baa/schema";

/**
 * Exact-ish match: field name equals label, or label is field + 必填星号等。
 * Avoids short names matching longer labels (「项目」≠「生成任务的项目」).
 */
export function labelMatchesField(label: string, field: string): boolean {
  const L = normalizeLabelText(label);
  const F = normalizeLabelText(field);
  if (!L || !F) return false;
  if (L === F) return true;
  // Ant Design often appends nothing after strip
  if (L.endsWith(F) && L.length === F.length) return true;
  return false;
}

export async function collectVisibleFormLabels(
  scope: Locator,
): Promise<string[]> {
  const selectors = [
    ".ant-form-item-label label",
    ".ant-form-item-label",
    ".el-form-item__label",
    ".el-form-item__label label",
    "[class*='form-item'] label",
    "[class*='FormItem'] label",
    "label",
  ];
  const found: string[] = [];
  const seen = new Set<string>();

  for (const sel of selectors) {
    const loc = scope.locator(sel);
    let n = 0;
    try {
      n = await loc.count();
    } catch {
      continue;
    }
    const limit = Math.min(n, 100);
    for (let i = 0; i < limit; i++) {
      const el = loc.nth(i);
      try {
        if (!(await el.isVisible())) continue;
        const raw = (
          await el
            .evaluate((node: { innerText?: string; textContent?: string | null }) =>
              String(node.innerText || node.textContent || "").trim(),
            )
            .catch(() => "")
        ).trim();
        if (!raw || raw.length > 80) continue;
        const key = normalizeLabelText(raw);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        found.push(raw.replace(/\s+/g, " ").trim());
      } catch {
        /* skip detached */
      }
    }
  }
  return found;
}

/** First visible match; does not fall back to a hidden nth(0). */
export async function firstVisibleLocator(
  loc: Locator,
  max?: number,
): Promise<Locator | null> {
  const n = await loc.count().catch(() => 0);
  const limit = Math.min(n, max ?? n);
  for (let i = 0; i < limit; i++) {
    const item = loc.nth(i);
    if (await item.isVisible().catch(() => false)) return item;
  }
  return null;
}

export async function resolveDomScope(
  page: Page,
  scopeHint?: string,
): Promise<Locator> {
  const hint = (scopeHint ?? "").trim();
  const key = hint
    .replace(/弹窗|对话框|表单区域|区域|modal|dialog/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const dialogs = page.getByRole("dialog");
  const dialogCount = await dialogs.count().catch(() => 0);
  if (dialogCount > 0) {
    if (key) {
      const filtered = dialogs.filter({ hasText: key });
      if ((await filtered.count().catch(() => 0)) > 0) {
        return filtered.first();
      }
    }
    const visible = await firstVisibleLocator(dialogs);
    if (visible) return visible;
    return dialogs.first();
  }

  const modalSelectors = [
    ".ant-modal-wrap:not([style*='display: none']) .ant-modal",
    ".susar-modal-wrap:not([style*='display: none']) .susar-modal",
    ".ant-modal:visible",
    ".susar-modal:visible",
    ".el-dialog:visible",
    ".el-overlay-dialog .el-dialog",
    "[class*='modal']:visible",
    "[class*='Modal']:visible",
  ];
  for (const sel of modalSelectors) {
    const loc = page.locator(sel);
    const n = await loc.count().catch(() => 0);
    if (n === 0) continue;
    if (key) {
      const filtered = loc.filter({ hasText: key });
      if ((await filtered.count().catch(() => 0)) > 0) {
        const first = filtered.first();
        if (await first.isVisible().catch(() => false)) return first;
      }
    }
    for (let i = 0; i < Math.min(n, 5); i++) {
      const m = loc.nth(i);
      if (await m.isVisible().catch(() => false)) return m;
    }
  }

  // Last resort: any element containing hint text
  if (key) {
    const byText = page.locator("body").getByText(key, { exact: false }).first();
    if (await byText.count().catch(() => 0)) {
      // climb not available easily — use body
    }
  }

  return page.locator("body");
}

async function uniqueVisibleIn(
  loc: Locator,
): Promise<Locator | "miss" | "ambiguous"> {
  const n = await loc.filter({ visible: true }).count();
  if (n === 1) return loc.filter({ visible: true });
  if (n > 1) return "ambiguous";
  return "miss";
}

/**
 * Form.Item *root* only. `[class*='form-item']` also hits
 * `*-form-item-row` / `-label` / `-control` / `-control-input` and
 * double-matches one field as two controls.
 */
const FORM_ITEM_SEL =
  "[class$='-form-item'], [class*='-form-item '], .el-form-item";
const FORM_LABEL_SEL =
  "[class$='-form-item-label'], [class*='-form-item-label '], [class*='form-item__label'], label";
const FORM_CONTROL_SEL =
  "input:not([type='hidden']), textarea, [class*='-input'], [class*='-select'], [class*='-picker'], [role='combobox']";

async function formItemLabelText(item: Locator): Promise<string> {
  const label = item.locator(FORM_LABEL_SEL).first();
  if ((await label.count().catch(() => 0)) === 0) return "";
  // evaluate: innerText() waits for actionability (default 30s). After
  // another Select closes, labels keep shifting and each item burned 30s
  // (生成任务的项目 hung ~5min).
  const text = await label
    .evaluate(
      (el: { innerText?: string; textContent?: string | null }) =>
        String(el.innerText || el.textContent || "").trim(),
      undefined,
      { timeout: 800 },
    )
    .catch(() => "");
  return text;
}

/** Token `*-select` / `*-picker`, not `*-select-selection-search-input`. */
const SELECT_OR_PICKER_SHELL =
  "[class$='-select'], [class*='-select '], [class$='-picker'], [class*='-picker '], [class$='-cascader'], [class*='-cascader ']";

async function controlInFormItem(item: Locator): Promise<Locator | null> {
  // Prefer the Select/Picker shell. The inner type=search input is empty;
  // the displayed value lives on `*-select-selection-item`.
  const shells = item.locator(SELECT_OR_PICKER_SHELL);
  const shellHit = await uniqueVisibleIn(shells);
  if (shellHit !== "miss" && shellHit !== "ambiguous") return shellHit;
  if ((await shells.count().catch(() => 0)) === 1) return shells.first();

  const inputs = item.locator("input:not([type='hidden']), textarea");
  const inputHit = await uniqueVisibleIn(inputs);
  if (inputHit !== "miss" && inputHit !== "ambiguous") return inputHit;
  // Disabled antd/susar Input is still a real <input>; if not "visible"
  // (opacity/size), take the first input in this item.
  if ((await inputs.count().catch(() => 0)) === 1) return inputs.first();

  const widgets = item.locator(FORM_CONTROL_SEL);
  const n = await widgets.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const w = widgets.nth(i);
    if (await w.isVisible().catch(() => false)) return w;
  }
  if (n === 1) return widgets.first();
  return null;
}

async function dedupeLocators(locs: Locator[]): Promise<Locator[]> {
  const unique: Locator[] = [];
  for (const loc of locs) {
    let dup = false;
    for (const prev of unique) {
      const prevHandle = await prev.elementHandle().catch(() => null);
      if (!prevHandle) continue;
      const same = await loc
        .evaluate((el, other) => el === other, prevHandle)
        .catch(() => false);
      await prevHandle.dispose().catch(() => undefined);
      if (same) {
        dup = true;
        break;
      }
    }
    if (!dup) unique.push(loc);
  }
  return unique;
}

function isSelectSearchInputEl(el: {
  matches?: (s: string) => boolean;
  classList: Iterable<string>;
}): boolean {
  if (el.matches?.("input[type='search']")) return true;
  for (const c of el.classList) {
    if (/select-selection-search-input$/.test(c)) return true;
  }
  return false;
}

export async function findFieldControl(
  scope: Locator,
  name: string,
): Promise<Locator> {
  const named = [
    scope.getByLabel(name, { exact: true }),
    scope.getByRole("textbox", { name, exact: true }),
    scope.getByRole("combobox", { name, exact: true }),
  ];
  for (const loc of named) {
    const hit = await uniqueVisibleIn(loc);
    // Ambiguous a11y names (wrapper + input, or form-item-row echo):
    // let the exact Form.Item root disambiguate.
    if (hit === "ambiguous") continue;
    if (hit === "miss") continue;
    const search = await hit
      .evaluate(isSelectSearchInputEl, undefined, { timeout: 800 })
      .catch(() => false);
    // antd/susar Select: getByLabel lands on empty type=search. Do not
    // click/evaluate that node (layout animation → 30s actionability).
    if (search) continue;
    return hit;
  }

  const marked = await scope
    .evaluate(
      (root: { querySelectorAll: (s: string) => Iterable<MarkedEl> }, want: string) => {
        const ATTR = "data-baa-field";
        for (const el of root.querySelectorAll(`[${ATTR}]`)) {
          el.removeAttribute(ATTR);
        }
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(want);
        const vis = (el: MarkedEl) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const isItemRoot = (el: MarkedEl) => {
          for (const c of el.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        const isShell = (el: MarkedEl) => {
          for (const c of el.classList) {
            if (/(^|-)select$/.test(c) || /(^|-)picker$/.test(c)) return true;
          }
          return false;
        };
        for (const item of [...root.querySelectorAll("*")].filter(isItemRoot)) {
          if (!vis(item)) continue;
          let label = "";
          for (const n of item.querySelectorAll("label, [class$='-form-item-label']")) {
            label += n.textContent || "";
          }
          if (norm(label) !== wantN) continue;
          const shell = [...item.querySelectorAll("*")].find(isShell);
          const input = item.querySelector("input:not([type='hidden']), textarea");
          const target = shell || input || item;
          if (!target) continue;
          target.setAttribute(ATTR, "1");
          return true;
        }
        return false;
      },
      name,
      { timeout: 2_000 },
    )
    .catch(() => false);
  if (marked) {
    const hit = scope.locator("[data-baa-field='1']");
    if ((await hit.count().catch(() => 0)) === 1) return hit;
  }

  const items = scope.locator(FORM_ITEM_SEL);
  const n = await items.count().catch(() => 0);
  const matched: Locator[] = [];
  for (let i = 0; i < Math.min(n, 80); i++) {
    const item = items.nth(i);
    if (!(await item.isVisible().catch(() => false))) continue;
    const label = await formItemLabelText(item);
    if (!labelMatchesField(label, name)) continue;
    const control = await controlInFormItem(item);
    if (control) matched.push(control);
  }
  const unique = await dedupeLocators(matched);
  if (unique.length > 1) {
    throw new Error(`assertDom 字段「${name}」匹配到多个控件，未猜测`);
  }
  if (unique.length === 1) return unique[0]!;

  throw new Error(`assertDom 未找到字段「${name}」的控件`);
}

type MarkedEl = {
  classList: Iterable<string>;
  textContent: string | null;
  getBoundingClientRect: () => { width: number; height: number };
  querySelectorAll: (s: string) => Iterable<MarkedEl>;
  querySelector: (s: string) => MarkedEl | null;
  setAttribute: (k: string, v: string) => void;
  removeAttribute: (k: string) => void;
};

function normValue(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Displayed value of an antd/susar Select/Input.
 *
 * Label/`getByRole('combobox')` land on the inner search `<input value="">`.
 * The visible option is a sibling `*-select-selection-item` (or its `title`).
 * `closest('[class*="-select"]')` is wrong: the input class itself contains
 * `-select`. Walk class tokens that *end* with `-select`.
 */
type DomNode = {
  classList: Iterable<string>;
  parentElement: DomNode | null;
  querySelectorAll: (s: string) => Iterable<DomNode>;
  querySelector: (s: string) => { value?: string } | null;
  matches: (s: string) => boolean;
  getAttribute: (name: string) => string | null;
  textContent: string | null;
  value?: string;
};

export async function readControlValue(control: Locator): Promise<string> {
  const fromSelect = await control
    .evaluate((el: DomNode): string | null => {
      const tokenEndsSelect = (node: DomNode): boolean => {
        for (const c of node.classList) {
          if (/(^|-)select$/.test(c)) return true;
        }
        return false;
      };
      let root: DomNode | null = el;
      while (root && !tokenEndsSelect(root)) {
        root = root.parentElement;
      }
      if (!root) return null;
      const items: DomNode[] = [];
      for (const node of root.querySelectorAll("*")) {
        let isItem = false;
        for (const c of node.classList) {
          if (
            /select-selection-item$/.test(c) ||
            /select-selection-selected$/.test(c)
          ) {
            isItem = true;
            break;
          }
        }
        if (isItem) items.push(node);
      }
      return items
        .map((node) => {
          const title = node.getAttribute("title");
          const text =
            (title && title.trim()) || (node.textContent ?? "").trim();
          return text.replace(/\s+/g, " ").trim();
        })
        .filter(Boolean)
        .join("、");
    })
    .catch(() => null);
  if (fromSelect != null) return normValue(fromSelect);

  const typed = await control
    .evaluate((el: DomNode) => {
      const input = el.matches("input,textarea")
        ? el
        : el.querySelector("input,textarea");
      if (input && input.value != null) return String(input.value);
      return (el.textContent ?? "").trim();
    })
    .catch(() => "");
  if (typed.trim()) return normValue(typed);
  const asInput = await control.inputValue().catch(() => "");
  return normValue(asInput);
}

async function controlIsDisabled(control: Locator): Promise<boolean> {
  if (await control.isDisabled().catch(() => false)) return true;
  const aria = await control.getAttribute("aria-disabled").catch(() => null);
  if (aria === "true") return true;
  const disabled = await control.evaluate((el: { closest: (s: string) => unknown; matches: (s: string) => boolean; querySelector: (s: string) => { disabled?: boolean; readOnly?: boolean } | null }) => {
    if (
      el.closest(
        "[class*='-input-disabled'], [class*='-select-disabled'], [class*='-picker-disabled']",
      )
    ) {
      return true;
    }
    const input = el.matches("input,textarea,select")
      ? (el as { disabled?: boolean; readOnly?: boolean })
      : el.querySelector("input,textarea,select");
    return Boolean(input && (input.disabled || input.readOnly));
  }).catch(() => false);
  return disabled;
}

async function controlIsReadonly(control: Locator): Promise<boolean> {
  if (await controlIsDisabled(control)) return true;
  return control
    .evaluate((el: { matches: (s: string) => boolean; querySelector: (s: string) => { readOnly?: boolean } | null }) => {
      const input = el.matches("input,textarea")
        ? (el as { readOnly?: boolean })
        : el.querySelector("input,textarea");
      return Boolean(input && input.readOnly);
    })
    .catch(() => false);
}

type ErrorWalkEl = {
  classList: Iterable<string>;
  textContent: string | null;
  getBoundingClientRect: () => { width: number; height: number };
  querySelectorAll: (s: string) => Iterable<ErrorWalkEl>;
};

async function readFieldHasError(
  scope: Locator,
  name: string,
): Promise<boolean | "miss"> {
  const found = await scope
    .evaluate(
      (root: ErrorWalkEl, want: string) => {
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(want);
        const vis = (el: ErrorWalkEl) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const isItemRoot = (el: ErrorWalkEl) => {
          for (const c of el.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        const tokenError = (el: ErrorWalkEl) => {
          for (const c of el.classList) {
            if (/(^|-)form-item-has-error$/.test(c)) return true;
            if (/(^|-)has-error$/.test(c)) return true;
            if (/(^|-)form-item-explain-error$/.test(c)) return true;
          }
          return false;
        };
        for (const item of [...root.querySelectorAll("*")].filter(isItemRoot)) {
          if (!vis(item)) continue;
          let label = "";
          for (const n of item.querySelectorAll("*")) {
            for (const c of n.classList) {
              if (/(^|-)form-item-label$/.test(c)) label += n.textContent || "";
            }
          }
          if (!label) {
            for (const n of item.querySelectorAll("label")) {
              label += n.textContent || "";
            }
          }
          if (norm(label) !== wantN) continue;
          if (tokenError(item)) return true;
          for (const n of item.querySelectorAll("*")) {
            if (tokenError(n)) return true;
          }
          return false;
        }
        return null;
      },
      name,
      { timeout: 2_000 },
    )
    .catch(() => null);
  if (found === null) return "miss";
  return found;
}

async function readFieldRequired(
  scope: Locator,
  name: string,
): Promise<boolean | "miss"> {
  const found = await scope
    .evaluate(
      (root: ErrorWalkEl, want: string) => {
        const norm = (t: string) =>
          t
            .replace(/\s+/g, "")
            .replace(/[*:：:：]+$/g, "")
            .replace(/[*:：:]/g, "")
            .trim();
        const wantN = norm(want);
        const vis = (el: ErrorWalkEl) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const isItemRoot = (el: ErrorWalkEl) => {
          for (const c of el.classList) {
            if (/(^|-)form-item$/.test(c)) return true;
          }
          return false;
        };
        const tokenRequired = (el: ErrorWalkEl) => {
          for (const c of el.classList) {
            if (/required-mark-optional/.test(c)) continue;
            if (/required-mark-hidden/.test(c)) continue;
            if (/(^|-)form-item-required$/.test(c)) return true;
            if (/(^|-)form-item-required-mark$/.test(c)) return true;
          }
          return false;
        };
        for (const item of [...root.querySelectorAll("*")].filter(isItemRoot)) {
          if (!vis(item)) continue;
          let label = "";
          for (const n of item.querySelectorAll("*")) {
            for (const c of n.classList) {
              if (/(^|-)form-item-label$/.test(c)) label += n.textContent || "";
            }
          }
          if (!label) {
            for (const n of item.querySelectorAll("label")) {
              label += n.textContent || "";
            }
          }
          if (norm(label) !== wantN) continue;
          if (tokenRequired(item)) return true;
          for (const n of item.querySelectorAll("*")) {
            if (tokenRequired(n)) return true;
          }
          return false;
        }
        return null;
      },
      name,
      { timeout: 2_000 },
    )
    .catch(() => null);
  if (found === null) return "miss";
  return found;
}

async function assertDomFields(
  scope: Locator,
  fields: AssertDomField[],
): Promise<string[]> {
  const errors: string[] = [];
  for (const field of fields) {
    const name = field.name.trim();
    if (!name) continue;
    try {
      if (field.error !== undefined) {
        const hasError = await readFieldHasError(scope, name);
        if (hasError === "miss") {
          errors.push(`assertDom 未找到字段「${name}」的表单项`);
          continue;
        }
        if (field.error && !hasError) {
          errors.push(
            `「${name}」应为校验失败（*-form-item-has-error / *-form-item-explain-error），实际无错误 class`,
          );
        }
        if (field.error === false && hasError) {
          errors.push(`「${name}」不应有校验错误 class`);
        }
      }
      if (field.required !== undefined) {
        const isRequired = await readFieldRequired(scope, name);
        if (isRequired === "miss") {
          errors.push(`assertDom 未找到字段「${name}」的表单项`);
          continue;
        }
        if (field.required && !isRequired) {
          errors.push(
            `「${name}」应为必填（label *-form-item-required），实际无必填星号 class`,
          );
        }
        if (field.required === false && isRequired) {
          errors.push(`「${name}」应为选填，DOM 上仍有必填星号 class`);
        }
      }
      const needsControl =
        field.value != null || field.disabled || (field.readonly && !field.disabled);
      if (!needsControl) continue;
      const control = await findFieldControl(scope, name);
      if (field.value != null) {
        const got = await readControlValue(control);
        if (normValue(got) !== normValue(field.value)) {
          errors.push(
            `「${name}」取值应为「${field.value}」，实际为「${got || "(空)"}」`,
          );
        }
      }
      if (field.disabled) {
        if (!(await controlIsDisabled(control))) {
          errors.push(`「${name}」应为禁用/不可改，DOM 上仍可交互`);
        }
      }
      if (field.readonly && !field.disabled) {
        if (!(await controlIsReadonly(control))) {
          errors.push(`「${name}」应为只读，DOM 上未标记 readonly/disabled`);
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return errors;
}

export async function runAssertDom(
  page: Page,
  params: AssertDomParams,
): Promise<void> {
  const mustShow = (params.mustShow ?? []).map((s) => s.trim()).filter(Boolean);
  const mustHide = (params.mustHide ?? []).map((s) => s.trim()).filter(Boolean);
  const fields = params.fields ?? [];
  if (mustShow.length === 0 && mustHide.length === 0 && fields.length === 0) {
    throw new Error("assertDom 需要至少提供 mustShow、mustHide 或 fields");
  }

  const scope = await resolveDomScope(page, params.scope);
  if (!(await scope.count().catch(() => 0))) {
    throw new Error(
      `assertDom 未找到作用域${params.scope ? `「${params.scope}」` : "（dialog）"}`,
    );
  }

  const missing: string[] = [];
  const unexpected: string[] = [];
  let labels: string[] = [];

  if (mustShow.length || mustHide.length) {
    labels = await collectVisibleFormLabels(scope);
    for (const field of mustShow) {
      const ok = labels.some((l) => labelMatchesField(l, field));
      if (!ok) missing.push(field);
    }
    for (const field of mustHide) {
      const visible = labels.some((l) => labelMatchesField(l, field));
      if (visible) unexpected.push(field);
    }
  }

  const fieldErrors = fields.length ? await assertDomFields(scope, fields) : [];

  if (missing.length === 0 && unexpected.length === 0 && fieldErrors.length === 0) {
    return;
  }

  const seen = labels.slice(0, 40).join("、") || "(未收集到表单项 label)";
  const parts: string[] = ["DOM 字段断言失败"];
  if (missing.length) {
    parts.push(`应显示但未找到可见 label：${missing.join("、")}`);
  }
  if (unexpected.length) {
    parts.push(`不应显示但可见：${unexpected.join("、")}`);
  }
  if (fieldErrors.length) {
    parts.push(fieldErrors.join("；"));
  }
  if (mustShow.length || mustHide.length) {
    parts.push(`当前作用域内可见 label：${seen}`);
  }
  throw new Error(parts.join("。"));
}
