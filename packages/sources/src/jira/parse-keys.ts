const KEY_RE = /\b([A-Z][A-Z0-9]+-\d+)\b/g;
const BROWSE_RE =
  /\/browse\/([A-Z][A-Z0-9]+-\d+)\b/gi;

export const JIRA_IMPORT_MAX_KEYS = 20;

/**
 * Extract Jira issue keys from free text and explicit list.
 * Preserves first-seen order; uppercases keys.
 */
export function parseJiraKeys(input: {
  text?: string;
  keys?: string[];
}): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string) => {
    const key = raw.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) return;
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(key);
  };

  if (input.keys) {
    for (const k of input.keys) push(k);
  }

  const text = input.text ?? "";
  if (text.trim()) {
    // Scan left-to-right so order matches user paste (URL or bare key).
    const combined = new RegExp(
      `${BROWSE_RE.source}|${KEY_RE.source}`,
      "gi",
    );
    for (const m of text.matchAll(combined)) {
      const key = m[1] || m[2];
      if (key) push(key);
    }
  }

  return ordered;
}
