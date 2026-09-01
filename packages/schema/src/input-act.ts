function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

const VETO =
  /第一个可见|至少|任意一个|然后|并且|同时|选择为|开始填|结束填/;

/** 「填」 is date/datetime only. Text uses 输入为. */
const FILL = new RegExp(
  `^将?\\s*[「"'【\\[]([^」"'】\\]]{1,40})[」"'】\\]]\\s*输入为\\s*[「"'【\\[]([^」"'】\\]]{0,80})[」"'】\\]]\\s*$`,
);
const CLEAR = new RegExp(
  `^将?\\s*[「"'【\\[]([^」"'】\\]]{1,40})[」"'】\\]]\\s*清空\\s*$`,
);

export interface InputAct {
  field: string;
  /** Empty string = clear. */
  text: string;
}

/** Quoted name is the search widget, not a form-item label. */
export function isSearchInputField(field: string): boolean {
  return /^(搜索框|搜索|检索框|检索|名称搜索框)$/.test(field.trim());
}

/**
 * Table-filter dropdown search (placeholder 在筛选项中搜索).
 * Not the list-top Input.Search 「搜索框」.
 */
export function isFilterSearchField(field: string): boolean {
  return /^(在)?筛选项(中)?搜索$/.test(field.replace(/\s+/g, ""));
}

const FILTER_SEARCH_QUOTED = new RegExp(
  `^(?:在)?\\s*[「"'【\\[]((?:在)?筛选项(?:中)?搜索)[」"'】\\]]\\s*(?:中)?(?:输入为|输入|填入)\\s*[「"'【\\[]([^」"'】\\]]{0,80})[」"'】\\]]\\s*$`,
);
const FILTER_SEARCH_BARE =
  /^(?:在)?筛选项(?:中)?搜索\s*[「"'【\[]([^」"'】\]]{0,80})[」"'】\]]\s*$/;

/**
 * 点击「搜索图标」 is the Input.Search submit control, not a button
 * whose accessible name is those four characters.
 */
export function isSearchSubmitRef(ref: string): boolean {
  return /^(搜索|检索|查询)(图标|按钮)$/.test(ref.trim());
}

/**
 * Ordinary textbox / textarea. Not DatePicker 「填 YYYY-MM-DD」.
 * - 将「名称」输入为「自动化测试-周度」
 * - 将「描述」清空
 */
export function parseInputAct(text: string): InputAct | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;
  const quotedFilter = t.match(FILTER_SEARCH_QUOTED);
  if (quotedFilter?.[1] && quotedFilter[2] !== undefined) {
    const field = normalizeLabelText(quotedFilter[1]);
    if (field && isFilterSearchField(field)) {
      return { field, text: quotedFilter[2] };
    }
  }
  const bareFilter = t.match(FILTER_SEARCH_BARE);
  if (bareFilter && bareFilter[1] !== undefined) {
    return { field: "筛选项搜索", text: bareFilter[1] };
  }
  const clear = t.match(CLEAR);
  if (clear?.[1]) {
    const field = normalizeLabelText(clear[1]);
    return field ? { field, text: "" } : null;
  }
  const fill = t.match(FILL);
  if (!fill?.[1] || fill[2] === undefined) return null;
  const field = normalizeLabelText(fill[1]);
  if (!field) return null;
  return { field, text: fill[2] };
}

/** Authoring: 在「在筛选项中搜索」输入「A10」 → 将「筛选项搜索」输入为「A10」 */
export function rewriteOralFilterSearch(action: string): string | null {
  const parsed = parseInputAct(action);
  if (!parsed || !isFilterSearchField(parsed.field)) return null;
  const next = parsed.text
    ? `将「筛选项搜索」输入为「${parsed.text}」`
    : `将「筛选项搜索」清空`;
  return next === action.trim() ? null : next;
}
