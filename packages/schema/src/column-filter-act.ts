function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

const VETO = /任意一个|第一个可见|至少/;

const CATALOG =
  /^(?:再次|再)?(?:点击|点开|打开)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*列筛选\s*$/;

const ORAL =
  /^(?:再次|再)?(?:点击|点开|打开)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:列头(?:右侧)?的?)?(?:漏斗(?:筛选)?图标|漏斗|列筛选)\s*$/;

export interface ColumnFilterAct {
  column: string;
}

/**
 * Catalog: 点击「导出类型」列筛选
 * Opens the table-header filter trigger for that column. Not 点击「漏斗图标」
 * (the icon has no accessible name; several columns may have one).
 */
export function parseColumnFilterAct(text: string): ColumnFilterAct | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;
  const m = t.match(CATALOG);
  if (!m?.[1]) return null;
  const column = normalizeLabelText(m[1]);
  return column ? { column } : null;
}

/**
 * Authoring-only: 点击「导出类型」列头的漏斗图标 → 点击「导出类型」列筛选.
 * Requires a quoted column name. Bare 点击「漏斗图标」 stays untouched.
 */
export function rewriteOralColumnFilter(action: string): string | null {
  const t = action.trim();
  if (!t || VETO.test(t)) return null;
  if (parseColumnFilterAct(t)) return null;
  const m = t.match(ORAL);
  if (!m?.[1]) return null;
  const column = normalizeLabelText(m[1]);
  if (!column) return null;
  const next = `点击「${column}」列筛选`;
  return next === t ? null : next;
}
