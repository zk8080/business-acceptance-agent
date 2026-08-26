function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

/** Row identity keeps punctuation; only collapse whitespace. */
function collapseValue(text: string): string {
  return text.replace(/\s+/g, "").trim();
}

const VETO = /任意一个|第一个可见|至少|列表第一行/;

const QUOTE = String.raw`[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]`;

/** 点击「名称」为「自动化测试-周度」的「删除」 */
const CATALOG = new RegExp(
  `^(?:点击|点开|单击|按下)\\s*${QUOTE}\\s*(?:为|是|等于)\\s*${QUOTE}\\s*` +
    `(?:的(?:这一行|该行|行)?的?|(?:这一行|该行|行)的)\\s*${QUOTE}\\s*` +
    `(?:按钮|链接|图标)?\\s*$`,
);

export interface RowActionClick {
  column: string;
  value: string;
  action: string;
}

export function formatRowActionClick(act: RowActionClick): string {
  return `点击「${act.column}」为「${act.value}」的「${act.action}」`;
}

/**
 * Catalog: 点击「名称」为「自动化测试-周度」的「删除」
 * Unique row by exact column value, then the named row action.
 * Not 点击「删除」 (every row) and not 点击列表第一行「删除」 (.first()).
 */
export function parseRowActionClick(text: string): RowActionClick | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;
  const m = t.match(CATALOG);
  if (!m?.[1] || !m[2] || !m[3]) return null;
  const column = normalizeLabelText(m[1]);
  const value = collapseValue(m[2]);
  const action = normalizeLabelText(m[3]);
  if (!column || !value || !action) return null;
  return { column, value, action };
}

/**
 * Authoring-only: 是/等于/行的/图标 → 点击「列」为「值」的「操作」.
 */
export function rewriteOralRowAction(action: string): string | null {
  const t = action.trim();
  if (!t || VETO.test(t)) return null;
  const parsed = parseRowActionClick(t);
  if (!parsed) return null;
  const next = formatRowActionClick(parsed);
  return next === t ? null : next;
}
