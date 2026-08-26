import { hasTimeOfDay, parseDateAct } from "./date-act.js";
import { previewFormStep, type StepPreview } from "./field-state.js";
import { isRangeDateField } from "./compile-alias.js";
import {
  COMPILE_GATE_POLICY,
  type CompileKeepGreyReason,
} from "./compile-reasons.js";
import type { CaseFormStep } from "./plain-case.js";

export { COMPILE_GATE_POLICY };

export function compileGate(step: CaseFormStep): {
  ok: boolean;
  preview: StepPreview;
  vetoReason?: CompileKeepGreyReason;
} {
  const dateVeto = vetoNonCanonicalDate(step);
  const preview = previewFormStep(step, { policy: COMPILE_GATE_POLICY });
  if (dateVeto) return { ok: false, preview, vetoReason: dateVeto };
  return { ok: preview.backend === "playwright", preview };
}

export function vetoNonCanonicalDate(
  step: CaseFormStep,
): CompileKeepGreyReason | null {
  const action = (step.action ?? "").trim();
  if (/(?:按)?[周月]/.test(action) && /填|日期|开始填|结束填/.test(action)) {
    return "datetime";
  }
  const parsed = parseDateAct(action);
  if (parsed?.kind === "single" && isRangeDateField(parsed.field)) {
    return "range_as_single";
  }
  if (
    !parsed &&
    hasTimeOfDay(action) &&
    /填|日期|开始填|结束填/.test(action)
  ) {
    return "datetime";
  }
  return null;
}
