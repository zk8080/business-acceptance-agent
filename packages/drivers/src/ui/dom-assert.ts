import type { Locator, Page } from "playwright-core";
import type { AssertDomParams } from "@baa/ports";

/** Normalize form label text for comparison. */
export function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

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
    ".ant-modal:visible",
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

export async function runAssertDom(
  page: Page,
  params: AssertDomParams,
): Promise<void> {
  const mustShow = (params.mustShow ?? []).map((s) => s.trim()).filter(Boolean);
  const mustHide = (params.mustHide ?? []).map((s) => s.trim()).filter(Boolean);
  if (mustShow.length === 0 && mustHide.length === 0) {
    throw new Error("assertDom 需要至少提供 mustShow 或 mustHide");
  }

  const scope = await resolveDomScope(page, params.scope);
  if (!(await scope.count().catch(() => 0))) {
    throw new Error(
      `assertDom 未找到作用域${params.scope ? `「${params.scope}」` : "（dialog）"}`,
    );
  }

  const labels = await collectVisibleFormLabels(scope);
  const missing: string[] = [];
  const unexpected: string[] = [];

  for (const field of mustShow) {
    const ok = labels.some((l) => labelMatchesField(l, field));
    if (!ok) missing.push(field);
  }
  for (const field of mustHide) {
    const visible = labels.some((l) => labelMatchesField(l, field));
    if (visible) unexpected.push(field);
  }

  if (missing.length === 0 && unexpected.length === 0) {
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
  parts.push(`当前作用域内可见 label：${seen}`);
  throw new Error(parts.join("。"));
}
