import { quotedParts } from "./dropdown-act.js";
import { inferFieldNameFromContext, normalizeLabelText } from "./field-state.js";
import type { CaseFormStep } from "./plain-case.js";

export const FIELD_ALIASES: Record<string, string> = {
  中心编号: "生成任务的中心",
  中心: "生成任务的中心",
  试验编号: "项目",
  项目: "项目",
  化合物: "化合物",
  类型: "类型",
  生成任务类型: "生成任务类型",
  角色: "接收方角色",
  接收方角色: "接收方角色",
  个例任务分发时间: "个例任务分发时间",
  分发时间: "个例任务分发时间",
  报告日期: "报告日期",
  汇总文件要求: "汇总文件要求",
};

/** Page labels after alias resolve. */
export const RANGE_DATE_FIELDS = new Set(["个例任务分发时间"]);
export const SINGLE_DATE_FIELDS = new Set(["报告日期"]);

export const ALIAS_TOKENS = Object.keys(FIELD_ALIASES).sort(
  (a, b) => b.length - a.length,
);

export function resolveFieldAlias(raw: string): string {
  const n = normalizeLabelText(raw);
  return FIELD_ALIASES[n] ?? n;
}

export function isRangeDateField(raw: string): boolean {
  return RANGE_DATE_FIELDS.has(resolveFieldAlias(raw));
}

export function isSingleDateField(raw: string): boolean {
  return SINGLE_DATE_FIELDS.has(resolveFieldAlias(raw));
}

/** Same capture as dropdown-act quotedParts. */
export const quotedDropdownOptions = quotedParts;

export const ORAL_CODE =
  /(?:选择|选)\s*(?:为\s*)?(?:试验编号|中心编号|编号)?\s*([A-Za-z0-9][A-Za-z0-9._-]{0,24})\s*$/;

/**
 * Oral-rule field from verb tokens (中心编号 → 生成任务的中心).
 * Not used by classify / resolveStepField.
 */
export function fieldAliasInText(text: string): { from: string; to: string } | null {
  const t = text.trim();
  for (const token of ALIAS_TOKENS) {
    if (t.includes(token)) {
      return { from: token, to: FIELD_ALIASES[token]! };
    }
  }
  return null;
}

/**
 * Control name for classify / gate. Quoted field in this action, else previous
 * step context. Does not substring-scan the alias table.
 */
export function resolveStepField(
  step: CaseFormStep,
  prev?: CaseFormStep,
): string | null {
  const action = (step.action ?? "").trim();
  const quoted = quotedDropdownOptions(action);
  if (quoted[0]) return resolveFieldAlias(quoted[0]);
  const fromPrev = inferFieldNameFromContext({
    action: prev?.action,
    expected: prev?.expected,
    scrollUntil: prev?.scrollUntil,
  });
  return fromPrev ? resolveFieldAlias(fromPrev) : null;
}
