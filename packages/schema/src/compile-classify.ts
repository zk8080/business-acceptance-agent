import { parseDateAct } from "./date-act.js";
import {
  ORAL_CODE,
  fieldAliasInText,
  quotedDropdownOptions,
  resolveStepField,
} from "./compile-alias.js";
import { compileGate } from "./compile-gate.js";
import type {
  ClassifyKind,
  CompileKeepGreyReason,
} from "./compile-reasons.js";
import type { CaseFormStep } from "./plain-case.js";

const ISO = /\d{4}-\d{2}-\d{2}/;

export function classifyAfterRules(
  step: CaseFormStep,
  prev?: CaseFormStep,
): {
  kind: ClassifyKind;
  reason?: CompileKeepGreyReason;
} {
  const gate = compileGate(step);
  if (gate.ok) return { kind: "canonical" };
  if (gate.vetoReason) return { kind: "keep_grey", reason: gate.vetoReason };

  const action = (step.action ?? "").trim();
  const expected = (step.expected ?? "").trim();
  const text = `${action}\n${expected}`;

  if (/任意一个|第一个可见|至少两/.test(text)) {
    return { kind: "keep_grey", reason: "first_visible" };
  }
  if (/打开.{0,24}(页面|配置页)|进入.{0,24}(页面|配置)/.test(text)) {
    return { kind: "keep_grey", reason: "nav" };
  }
  if (/系统判定|为满足|页面加载成功/.test(text)) {
    return { kind: "keep_grey", reason: "business" };
  }
  if (
    /(?:报告)?日期|分发时间|选(?:择)?日期/.test(text) &&
    !ISO.test(text) &&
    !parseDateAct(action)
  ) {
    return { kind: "keep_grey", reason: "no_date" };
  }
  if (
    /^(?:填写|输入|填入)/.test(action) &&
    !ISO.test(text) &&
    !parseDateAct(action)
  ) {
    return { kind: "keep_grey", reason: "plain_input" };
  }
  const hasExactOpt =
    quotedDropdownOptions(action).length > 0 || ORAL_CODE.test(action);
  if (/选择|下拉|字典/.test(text) && !hasExactOpt) {
    return { kind: "keep_grey", reason: "no_option" };
  }
  const field =
    resolveStepField(step, prev) ?? fieldAliasInText(action)?.to ?? null;
  if ((hasExactOpt || ISO.test(text)) && !field) {
    return { kind: "keep_grey", reason: "no_field" };
  }
  return { kind: "try_llm" };
}
