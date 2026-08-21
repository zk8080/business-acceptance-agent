import { isSearchInputField, parseInputAct } from "./input-act.js";

function normalizeLabelText(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[*:：:：]+$/g, "")
    .replace(/[*:：:]/g, "")
    .trim();
}

const VETO = /任意一个|第一个可见|至少/;

const ALL =
  /^列表\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*均含\s*[「"'【\[]([^」"'】\]]{1,80})[」"'】\]]\s*$/;
const NOT_ALL =
  /^列表\s*[「"'【\[]([^」"'】\]]{1,40})[」"'】\]]\s*不只含\s*[「"'【\[]([^」"'】\]]{1,80})[」"'】\]]\s*$/;
const PAGE = /^分页(?:在)?第\s*(\d+)\s*页\s*$/;

export interface ListColumnContains {
  column: string;
  needle: string;
  mode: "all" | "not_all";
}

export interface ListFilterAssert {
  contains?: ListColumnContains;
  page?: number;
}

function parseContainsClause(clause: string): ListColumnContains | null {
  const all = clause.match(ALL);
  if (all?.[1] && all[2] != null) {
    const column = normalizeLabelText(all[1]);
    const needle = all[2].trim();
    if (!column || !needle) return null;
    return { column, needle, mode: "all" };
  }
  const notAll = clause.match(NOT_ALL);
  if (notAll?.[1] && notAll[2] != null) {
    const column = normalizeLabelText(notAll[1]);
    const needle = notAll[2].trim();
    if (!column || !needle) return null;
    return { column, needle, mode: "not_all" };
  }
  return null;
}

function parsePageClause(clause: string): number | null {
  const m = clause.match(PAGE);
  if (!m?.[1]) return null;
  const page = Number(m[1]);
  return Number.isInteger(page) && page > 0 ? page : null;
}

function splitCatalogClauses(text: string): string[] {
  const bySemi = text
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of bySemi) {
    const byComma = part
      .split(/[，,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      byComma.length > 1 &&
      byComma.every((c) => parseContainsClause(c) || parsePageClause(c) != null)
    ) {
      out.push(...byComma);
    } else {
      out.push(part);
    }
  }
  return out;
}

/**
 * Catalog:
 * - 列表「名称」均含「自动化测试-周度」
 * - 列表「名称」不只含「自动化测试-周度」
 * - 分页在第 1 页
 * Combined with ； or ，.
 */
export function parseListFilterAssert(text: string): ListFilterAssert | null {
  const t = text.trim().replace(/[。]+$/g, "");
  if (!t || VETO.test(t)) return null;
  const clauses = splitCatalogClauses(t);
  if (clauses.length === 0) return null;
  const result: ListFilterAssert = {};
  for (const clause of clauses) {
    const contains = parseContainsClause(clause);
    if (contains) {
      if (result.contains) return null;
      result.contains = contains;
      continue;
    }
    const page = parsePageClause(clause);
    if (page != null) {
      if (result.page != null) return null;
      result.page = page;
      continue;
    }
    return null;
  }
  if (!result.contains && result.page == null) return null;
  return result;
}

function lastSearchNeedle(previous: string[]): string | null {
  for (let i = previous.length - 1; i >= 0; i--) {
    const parsed = parseInputAct(previous[i] ?? "");
    if (parsed && isSearchInputField(parsed.field) && parsed.text) {
      return parsed.text;
    }
  }
  return null;
}

function formatContains(column: string, needle: string, mode: "all" | "not_all"): string {
  return mode === "all"
    ? `列表「${column}」均含「${needle}」`
    : `列表「${column}」不只含「${needle}」`;
}

/**
 * Authoring-only: 该关键字 / 恢复全量列表 need the last 将「搜索框」输入为 needle.
 * Does not invent a total count.
 */
export function rewriteOralListFilter(
  expected: string,
  previous: string[],
): string | null {
  const t = expected.trim().replace(/[。]+$/g, "");
  if (!t || VETO.test(t)) return null;
  if (parseListFilterAssert(t)) return null;

  const wantPage = /分页(?:回到|到|在)?第\s*1\s*页/.test(t);
  const wantAll = /列表只剩|该关键字|名称含该关键字/.test(t);
  const wantNotAll = /恢复全量列表|取消筛选|清空筛选/.test(t);
  if (!wantAll && !wantNotAll && !wantPage) return null;
  if (wantAll && wantNotAll) return null;

  const parts: string[] = [];
  if (wantAll || wantNotAll) {
    const needle = lastSearchNeedle(previous);
    if (!needle) return null;
    parts.push(formatContains("名称", needle, wantAll ? "all" : "not_all"));
  }
  if (wantPage) parts.push("分页在第 1 页");
  if (parts.length === 0) return null;
  const next = parts.join("；");
  return next === t ? null : next;
}
