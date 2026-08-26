import { parseCheckboxAct } from "./checkbox-act.js";
import { rewriteOralColumnFilter } from "./column-filter-act.js";
import { parseDateAct } from "./date-act.js";
import { rewriteOralFilterSearch } from "./input-act.js";
import { rewriteOralRowAction } from "./row-action-act.js";
import { promoteQuotedClicks, rewriteOralFieldMarks } from "./field-state.js";
import { rewriteOralListFilter } from "./list-assert.js";
import { rewriteOralRowCellAssert } from "./row-cell-assert.js";
import { compileGate } from "./compile-gate.js";
import type { CaseFormModel, CaseFormStep } from "./plain-case.js";

const BARE_CHECK =
  /^(勾选|点选|取消勾选|取消选中)\s*([^\s「"'【\[\]]{1,12})$/;
const ACTION_SEGMENT_START =
  /^(点击|点开|选择|选|填写|勾选|点选|将|类型选)/;
const SPLIT_CONN = /然后|接着|并且|，/;

export interface CompileRuleStep extends CaseFormStep {
  sourceIndex: number;
  splitOffset: number;
  ruleApplied?: string;
}

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneStep(step: CaseFormStep): CaseFormStep {
  return { ...step, key: step.key || newKey() };
}

function lightweightPromote(step: CaseFormStep): CaseFormStep {
  const next = cloneStep(step);
  if (next.kind === "scroll") return next;
  const form: CaseFormModel = {
    name: "",
    slug: "",
    preconditions: [],
    steps: [next],
  };
  promoteQuotedClicks(form);
  const promoted = form.steps[0] ?? next;
  const action = (promoted.action ?? "").trim();
  if (!parseCheckboxAct(action)) {
    const bare = action.match(BARE_CHECK);
    if (bare?.[1] && bare[2]) {
      promoted.action = `${bare[1]}「${bare[2]}」`;
    }
  }
  const expected = (promoted.expected ?? "").trim();
  const fieldMarks = rewriteOralFieldMarks(expected);
  if (fieldMarks && fieldMarks !== expected) {
    promoted.expected = fieldMarks;
  }
  return promoted;
}

function trySplitAction(action: string): string[] | null {
  const t = action.trim();
  if (!t) return null;
  if (parseDateAct(t) || /开始填|结束填/.test(t)) return null;
  const raw = t
    .split(SPLIT_CONN)
    .map((p) => p.replace(/^[，。；;\s]+|[，。；;\s]+$/g, "").trim())
    .filter(Boolean);
  if (raw.length < 2) return null;
  if (!raw.every((p) => ACTION_SEGMENT_START.test(p))) return null;
  if (raw.some((p) => parseDateAct(p) || /开始填|结束填/.test(p))) return null;
  return raw;
}

function rewriteSegment(
  step: CaseFormStep,
  prevActions: string[] = [],
): { step: CaseFormStep; ruleApplied?: string } {
  const current = lightweightPromote(step);
  const action = (current.action ?? "").trim();
  const col = rewriteOralColumnFilter(action);
  const applied: string[] = [];
  if (col && col !== action) {
    current.action = col;
    applied.push("column-filter");
  }
  const rowAct = rewriteOralRowAction(current.action ?? "");
  if (rowAct && rowAct !== (current.action ?? "").trim()) {
    current.action = rowAct;
    applied.push("row-action");
  }
  const filterSearch = rewriteOralFilterSearch(current.action ?? "");
  if (filterSearch && filterSearch !== (current.action ?? "").trim()) {
    current.action = filterSearch;
    applied.push("filter-search");
  }
  const expected = (current.expected ?? "").trim();
  const list = rewriteOralListFilter(expected, [
    ...prevActions,
    current.action ?? "",
  ]);
  if (list && list !== expected) {
    current.expected = list;
    applied.push("list-filter");
  }
  const rowCell = rewriteOralRowCellAssert(current.expected ?? "");
  if (rowCell && rowCell !== (current.expected ?? "").trim()) {
    current.expected = rowCell;
    applied.push("row-cell");
  }
  return {
    step: current,
    ...(applied.length ? { ruleApplied: applied.join(";") } : {}),
  };
}

export function compileByRules(form: CaseFormModel): {
  preconditions: string[];
  steps: CompileRuleStep[];
} {
  const out: CompileRuleStep[] = [];
  for (let i = 0; i < form.steps.length; i++) {
    const source = form.steps[i]!;
    const prevActions = out.map((s) => s.action ?? "");
    const rewritten = rewriteSegment(cloneStep(source), prevActions);
    if (compileGate(rewritten.step).ok || rewritten.step.kind === "scroll") {
      out.push({
        ...rewritten.step,
        sourceIndex: i,
        splitOffset: 0,
        ruleApplied: rewritten.ruleApplied,
      });
      continue;
    }
    const parts = trySplitAction(rewritten.step.action ?? "");
    if (!parts) {
      out.push({
        ...rewritten.step,
        sourceIndex: i,
        splitOffset: 0,
        ruleApplied: rewritten.ruleApplied,
      });
      continue;
    }
    const last = parts.length - 1;
    const originalExpected = rewritten.step.expected ?? "";
    for (let offset = 0; offset < parts.length; offset++) {
      const seg: CaseFormStep = {
        ...cloneStep(rewritten.step),
        key: newKey(),
        action: parts[offset]!,
        expected: offset === last ? originalExpected : "",
      };
      const done = rewriteSegment(seg, [
        ...prevActions,
        ...parts.slice(0, offset),
      ]);
      out.push({
        ...done.step,
        sourceIndex: i,
        splitOffset: offset,
        ruleApplied: [rewritten.ruleApplied, "split", done.ruleApplied]
          .filter(Boolean)
          .join(";"),
      });
    }
  }
  return {
    preconditions: [...form.preconditions],
    steps: out,
  };
}
