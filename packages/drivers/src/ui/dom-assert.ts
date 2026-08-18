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
        const raw = (await el.innerText()).trim();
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

const FORM_ITEM_SEL = "[class*='form-item'], .el-form-item";
const FORM_LABEL_SEL =
  "[class*='form-item-label'], [class*='form-item__label'], label";
const FORM_CONTROL_SEL =
  "input:not([type='hidden']), textarea, [class*='-input'], [class*='-select'], [class*='-picker'], [role='combobox']";

async function formItemLabelText(item: Locator): Promise<string> {
  const label = item.locator(FORM_LABEL_SEL).first();
  if ((await label.count().catch(() => 0)) === 0) return "";
  return (await label.innerText().catch(() => "")).trim();
}

async function controlInFormItem(item: Locator): Promise<Locator | null> {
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
    if (hit === "ambiguous") {
      throw new Error(`assertDom 字段「${name}」匹配到多个控件，未猜测`);
    }
    if (hit !== "miss") return hit;
  }

  const items = scope.locator(FORM_ITEM_SEL);
  const n = await items.count().catch(() => 0);
  const matched: Locator[] = [];
  for (let i = 0; i < Math.min(n, 80); i++) {
    const item = items.nth(i);
    const label = await formItemLabelText(item);
    if (!labelMatchesField(label, name)) continue;
    const control = await controlInFormItem(item);
    if (control) matched.push(control);
  }
  if (matched.length > 1) {
    throw new Error(`assertDom 字段「${name}」匹配到多个控件，未猜测`);
  }
  if (matched.length === 1) return matched[0]!;

  throw new Error(`assertDom 未找到字段「${name}」的控件`);
}

function normValue(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

async function readControlValue(control: Locator): Promise<string> {
  const item = control.locator(
    "[class*='-select-selection-item'], .ant-select-selection-item",
  );
  if ((await item.count().catch(() => 0)) > 0) {
    const t = await item.first().innerText().catch(() => "");
    if (t.trim()) return normValue(t);
  }
  const handle = control;
  const typed = await handle
    .evaluate((el: { matches: (s: string) => boolean; querySelector: (s: string) => { value?: string } | null; textContent: string | null }) => {
      const input = el.matches("input,textarea")
        ? (el as { value?: string })
        : el.querySelector("input,textarea");
      if (input && input.value != null) return String(input.value);
      return (el.textContent ?? "").trim();
    })
    .catch(() => "");
  if (typed.trim()) return normValue(typed);
  const asInput = await handle.inputValue().catch(() => "");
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

async function assertDomFields(
  scope: Locator,
  fields: AssertDomField[],
): Promise<string[]> {
  const errors: string[] = [];
  for (const field of fields) {
    const name = field.name.trim();
    if (!name) continue;
    try {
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
