import type { PageInfo, SelectPageCriteria } from "@baa/ports";

export function normalizeCriteria(
  criteria: SelectPageCriteria,
): { urlIncludes: string[]; titleIncludes: string[] } {
  return {
    urlIncludes: (criteria.urlIncludes ?? []).map((s) => s.trim()).filter(Boolean),
    titleIncludes: (criteria.titleIncludes ?? [])
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export function hasPageCriteria(criteria: SelectPageCriteria): boolean {
  const n = normalizeCriteria(criteria);
  return n.urlIncludes.length > 0 || n.titleIncludes.length > 0;
}

/**
 * Match page if ANY urlIncludes substring hits URL (case-sensitive path-friendly)
 * and ANY titleIncludes hits title when title rules exist.
 * When only url rules: match url. When only title rules: match title.
 * When both: must satisfy at least one url rule AND at least one title rule? 
 * Product choice: OR within type, AND across types when both present.
 */
export function pageMatches(
  page: Pick<PageInfo, "url" | "title">,
  criteria: SelectPageCriteria,
): boolean {
  const { urlIncludes, titleIncludes } = normalizeCriteria(criteria);
  if (urlIncludes.length === 0 && titleIncludes.length === 0) {
    return false;
  }

  const urlOk =
    urlIncludes.length === 0 ||
    urlIncludes.some((needle) => page.url.includes(needle));
  const titleOk =
    titleIncludes.length === 0 ||
    titleIncludes.some((needle) => page.title.includes(needle));

  return urlOk && titleOk;
}

export function findMatchingPages(
  pages: PageInfo[],
  criteria: SelectPageCriteria,
): PageInfo[] {
  return pages.filter((p) => pageMatches(p, criteria));
}

export function formatCriteria(criteria: SelectPageCriteria): string {
  const { urlIncludes, titleIncludes } = normalizeCriteria(criteria);
  const parts: string[] = [];
  if (urlIncludes.length) {
    parts.push(`urlIncludes=[${urlIncludes.map((s) => JSON.stringify(s)).join(", ")}]`);
  }
  if (titleIncludes.length) {
    parts.push(
      `titleIncludes=[${titleIncludes.map((s) => JSON.stringify(s)).join(", ")}]`,
    );
  }
  return parts.join(" ") || "(empty)";
}
