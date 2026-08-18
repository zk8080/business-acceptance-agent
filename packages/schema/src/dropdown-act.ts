function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

export interface DropdownAct {
  field: string;
  option: string;
}

const VETO =
  /第一个可见|至少两|多个不同|任意一个|所有字段|然后点击|点击「|填写|筛选后选择/;

/**
 * Parse "open this select and pick this exact option".
 * Ambiguous picks (first visible / multi) stay null → Midscene.
 */
export function parseDropdownAct(text: string): DropdownAct | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;

  const opBox = t.match(
    /操作\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*选择框/,
  );
  if (opBox?.[1]) {
    const quoted = t.match(
      /选择\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
    );
    const code = t.match(
      /选择(?:试验编号)?\s*([A-Za-z0-9][A-Za-z0-9._-]{0,24})\s*$/,
    );
    const option = (quoted?.[1] ?? code?.[1] ?? "").trim();
    const field = normalizeLabelText(opBox[1]);
    if (field && option) return { field, option };
    return null;
  }

  const typeOpt = t.match(
    /类型(?:选择为|切换为|切回|选)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  if (typeOpt?.[1] && !/[，,]/.test(t)) {
    return { field: "类型", option: typeOpt[1].trim() };
  }

  const pair = t.match(
    /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*(?:选择为|切换为|切回|改为)\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/,
  );
  if (pair?.[1] && pair[2]) {
    return {
      field: normalizeLabelText(pair[1]),
      option: pair[2].trim(),
    };
  }

  return null;
}
