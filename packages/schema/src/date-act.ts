function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

export type DateAct =
  | { kind: "range"; field: string; start: string; end: string }
  | { kind: "single"; field: string; date: string };

const VETO = /第一个可见|至少|任意一个|然后|并且|同时/;
const ISO = String.raw`(\d{4}-\d{2}-\d{2})`;

/** Time-of-day or wall-clock fragment. DateTime / TimePicker is not in catalog. */
export function hasTimeOfDay(text: string): boolean {
  return /\d{1,2}:\d{2}(?::\d{2})?/.test(text);
}
const QUOTED_RANGE = new RegExp(
  `[「"'【\\[]([^」"'】\\]]{1,40})[」"'】\\]]\\s*开始填\\s*${ISO}\\s*[、,，]\\s*结束填\\s*${ISO}`,
);
/** Single DatePicker. Not `选择为` (dropdown). */
const QUOTED_SINGLE = new RegExp(
  `[「"'【\\[]([^」"'】\\]]{1,40})[」"'】\\]]\\s*(?:填写|填|选择(?!为)|选|改为)\\s*${ISO}`,
);

/**
 * Date picker sentences:
 * - range: 将「个例任务分发时间」开始填 2026-07-01、结束填 2026-07-10
 * - single: 将「报告日期」填 2026-07-01
 * Trailing notes like （开始早于结束） are ignored.
 */
export function parseDateAct(text: string): DateAct | null {
  const t = text.trim();
  if (!t || VETO.test(t) || hasTimeOfDay(t)) return null;
  const range = t.match(QUOTED_RANGE);
  if (range?.[1] && range[2] && range[3]) {
    const field = normalizeLabelText(range[1]);
    if (!field) return null;
    return { kind: "range", field, start: range[2], end: range[3] };
  }
  if (/开始填|结束填/.test(t)) return null;
  const single = t.match(QUOTED_SINGLE);
  if (!single?.[1] || !single[2]) return null;
  const field = normalizeLabelText(single[1]);
  if (!field) return null;
  return { kind: "single", field, date: single[2] };
}

/** @deprecated use parseDateAct; kept for call sites that only want a range. */
export function parseDateRangeAct(text: string): {
  field: string;
  start: string;
  end: string;
} | null {
  const parsed = parseDateAct(text);
  if (parsed?.kind !== "range") return null;
  return { field: parsed.field, start: parsed.start, end: parsed.end };
}
