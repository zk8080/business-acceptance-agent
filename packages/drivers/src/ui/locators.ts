import type { Locator } from "playwright-core";
import { normalizeLabelText } from "./dom-assert.js";

/** Visibility / field suffixes stripped only by extractUntilRef — never by act quotes. */
export const VIS_SUFFIX = /(可见|出现|显示|能看到|字段|表单项|输入框)+$/;

const QUOTE = /[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]/;

/** Act only: quoted text + normalize. Does not strip VIS_SUFFIX. */
export function extractQuotedName(text: string): string | null {
  const q = text.trim().match(QUOTE);
  if (!q?.[1]) return null;
  const raw = normalizeLabelText(q[1]);
  return raw.length >= 1 ? raw : null;
}

/**
 * until / assert / input.target: quoted text if present, else the whole string.
 * Strips VIS_SUFFIX. Never re-match quotes on an already-extracted capture.
 */
export function extractUntilRef(text: string): string | null {
  const t = text.trim();
  const q = t.match(QUOTE);
  let raw = (q?.[1] ?? t).replace(VIS_SUFFIX, "").trim();
  raw = normalizeLabelText(raw);
  return raw.length >= 1 && raw.length <= 40 ? raw : null;
}

export async function visibleCount(loc: Locator): Promise<number> {
  return loc.filter({ visible: true }).count();
}
