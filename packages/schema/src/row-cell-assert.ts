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

/** 「名称」为「自动化测试-月度」的「任务列表」加 1 */
const CATALOG_ADD = new RegExp(
  `^${QUOTE}\\s*(?:为|是|等于)\\s*${QUOTE}\\s*` +
    `(?:的(?:这一行|该行|行)?的?|(?:这一行|该行|行)的)\\s*${QUOTE}\\s*` +
    `(?:加|增加)\\s*(\\d+)\\s*$`,
);

/** 「名称」为「自动化测试-月度」的「任务列表」为 1 */
const CATALOG_EQ = new RegExp(
  `^${QUOTE}\\s*(?:为|是|等于)\\s*${QUOTE}\\s*` +
    `(?:的(?:这一行|该行|行)?的?|(?:这一行|该行|行)的)\\s*${QUOTE}\\s*` +
    `(?:为|是)\\s*[「"'【\\[]?([^」"'】\\[\\]]{1,40}?)[」"'】\\]]?\\s*$`,
);

/** 「名称」为「自动化测试-月度」的任务列表数字加1 */
const ORAL_ADD = new RegExp(
  `^${QUOTE}\\s*(?:为|是|等于)\\s*${QUOTE}\\s*` +
    `的(?:这一行|该行)?(?:的)?([\\u4e00-\\u9fffA-Za-z0-9_\\-]{1,20}?)数字(?:加|增加)\\s*(\\d+)\\s*$`,
);

const ADD_DELTA_CAP = 99;

export type RowCellAssert =
  | {
      column: string;
      value: string;
      target: string;
      mode: "add";
      delta: number;
    }
  | {
      column: string;
      value: string;
      target: string;
      mode: "eq";
      expected: string;
    };

function parseDelta(raw: string): number | null {
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < 1 || n > ADD_DELTA_CAP) return null;
  return n;
}

export function formatRowCellAssert(spec: RowCellAssert): string {
  const head = `「${spec.column}」为「${spec.value}」的「${spec.target}」`;
  if (spec.mode === "add") return `${head}加 ${spec.delta}`;
  if (/^\d+$/.test(spec.expected)) return `${head}为 ${spec.expected}`;
  return `${head}为「${spec.expected}」`;
}

function finish(
  column: string,
  value: string,
  target: string,
  rest: { mode: "add"; delta: number } | { mode: "eq"; expected: string },
): RowCellAssert | null {
  const col = normalizeLabelText(column);
  const val = collapseValue(value);
  const tgt = normalizeLabelText(target);
  if (!col || !val || !tgt) return null;
  if (rest.mode === "add") {
    return { column: col, value: val, target: tgt, mode: "add", delta: rest.delta };
  }
  const expected = rest.expected.trim();
  if (!expected) return null;
  return { column: col, value: val, target: tgt, mode: "eq", expected };
}

/**
 * Catalog: 「名称」为「自动化测试-月度」的「任务列表」加 1
 * Also 为 1 (absolute). Oral 任务列表数字加1 is accepted at runtime.
 */
export function parseRowCellAssert(text: string): RowCellAssert | null {
  const t = text.trim().replace(/[。；;]+$/g, "");
  if (!t || VETO.test(t)) return null;

  const add = t.match(CATALOG_ADD);
  if (add?.[1] && add[2] && add[3] && add[4]) {
    const delta = parseDelta(add[4]);
    if (delta == null) return null;
    return finish(add[1], add[2], add[3], { mode: "add", delta });
  }

  const oral = t.match(ORAL_ADD);
  if (oral?.[1] && oral[2] && oral[3] && oral[4]) {
    const delta = parseDelta(oral[4]);
    if (delta == null) return null;
    return finish(oral[1], oral[2], oral[3], { mode: "add", delta });
  }

  const eq = t.match(CATALOG_EQ);
  if (eq?.[1] && eq[2] && eq[3] && eq[4] != null) {
    return finish(eq[1], eq[2], eq[3], { mode: "eq", expected: eq[4] });
  }
  return null;
}

/** Authoring: 数字加1 / 等于 → 「列」为「值」的「任务列表」加 1 */
export function rewriteOralRowCellAssert(expected: string): string | null {
  const t = expected.trim().replace(/[。；;]+$/g, "");
  if (!t || VETO.test(t)) return null;
  const parsed = parseRowCellAssert(t);
  if (!parsed) return null;
  const next = formatRowCellAssert(parsed);
  return next === t ? null : next;
}
