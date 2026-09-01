function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/g;

export interface CheckboxAct {
  options: string[];
  group?: string;
  checked: boolean;
}

const VETO = /第一个|至少|任意一个|然后|并且|同时/;
const VERB = /(取消勾选|取消选中|勾选|点选)/;

/**
 * Checkbox-group picks. 「点击「邮件」」 is *not* this — too easy to mean a link.
 * One or many exact options: 勾选「邮件」和「递交信」.
 */
export function parseCheckboxAct(text: string): CheckboxAct | null {
  const t = text.trim();
  if (!t || VETO.test(t)) return null;
  const verb = t.match(VERB)?.[1];
  if (!verb) return null;

  const quoted = [...t.matchAll(QUOTE)]
    .map((m) => (m[1] ?? "").trim())
    .filter(Boolean);
  if (quoted.length === 0) return null;

  const scoped = /^(?:在)?\s*[「"'【\[]/.test(t) && /(?:中|里|下)\s*(取消勾选|取消选中|勾选|点选)/.test(t);
  const options = scoped ? quoted.slice(1) : quoted;
  const group = scoped ? normalizeLabelText(quoted[0] ?? "") : undefined;
  if (options.length === 0) return null;
  if (scoped && !group) return null;

  return {
    ...(group ? { group } : {}),
    options,
    checked: !verb.startsWith("取消"),
  };
}
