function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;

export interface DropdownAct {
  field: string;
  options: string[];
}

const VETO =
  /第一个可见|至少两|多个不同|任意一个|所有字段|然后点击|点击「|填写/;

export function quotedParts(text: string): string[] {
  return [...text.matchAll(QUOTE)]
    .map((m) => (m[1] ?? "").trim())
    .filter(Boolean);
}

function uniqueOptions(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const option = raw.trim();
    if (!option || seen.has(option)) continue;
    seen.add(option);
    out.push(option);
  }
  return out;
}

function actOf(field: string, options: string[]): DropdownAct | null {
  const name = normalizeLabelText(field);
  const opts = uniqueOptions(options);
  if (!name || opts.length === 0) return null;
  return { field: name, options: opts };
}

/**
 * Parse "open this select and pick these exact option names".
 * Ambiguous picks (first visible / unnamed multi / filter-then-pick
 * without a quoted name) stay null → Midscene.
 */
export function parseDropdownAct(text: string): DropdownAct | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;

  const opBox = t.match(
    /操作\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*选择框/,
  );
  if (opBox?.[1]) {
    const selectAt = t.search(/选择/);
    const quotedAfterSelect =
      selectAt >= 0 ? quotedParts(t.slice(selectAt)) : [];
    const code = t.match(
      /选择(?:试验编号|中心编号|编号)?\s*([A-Za-z0-9][A-Za-z0-9._-]{0,24})\s*$/,
    );
    const options =
      quotedAfterSelect.length > 0
        ? quotedAfterSelect
        : code?.[1]
          ? [code[1]]
          : [];
    if (/筛选后选择/.test(t) && quotedAfterSelect.length === 0) return null;
    return actOf(opBox[1], options);
  }

  if (/筛选后选择/.test(t) && quotedParts(t).length === 0) return null;

  const typeOpt = t.match(
    /类型(?:选择为|切换为|切回|选)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  if (typeOpt?.[1] && !/[，,]/.test(t)) {
    return { field: "类型", options: [typeOpt[1].trim()] };
  }

  const verb = t.match(
    /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:选择为|切换为|切回|改为)/,
  );
  if (verb?.[1]) {
    const verbAt = t.search(/选择为|切换为|切回|改为/);
    const optionQuoted = verbAt >= 0 ? quotedParts(t.slice(verbAt)) : [];
    return actOf(verb[1], optionQuoted);
  }

  return null;
}
