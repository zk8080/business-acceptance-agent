import type { CaseFormStep } from "./plain-case.js";
import { caseYamlToForm } from "./plain-case.js";
import { parseCaseYaml } from "./parse-case.js";

export type CompileStatus = "uncompiled" | "compiled" | "source_updated";

export interface CanonicalFormBody {
  preconditions: string[];
  steps: Array<{
    kind: "step" | "scroll";
    action: string;
    expected: string;
    scrollTarget: string;
    scrollDirection: string;
    scrollType: string;
    scrollDistance: number | "";
    scrollUntil: string;
  }>;
}

export function canonicalizeFormBody(form: {
  preconditions: string[];
  steps: CaseFormStep[];
}): string {
  const body: CanonicalFormBody = {
    preconditions: form.preconditions.map((p) => p.trim()).filter(Boolean),
    steps: form.steps.map((s) => ({
      kind: s.kind === "scroll" ? "scroll" : "step",
      action: (s.action ?? "").trim(),
      expected: (s.expected ?? "").trim(),
      scrollTarget: (s.scrollTarget ?? "").trim(),
      scrollDirection: s.scrollDirection ?? "down",
      scrollType: s.scrollType ?? "singleAction",
      scrollDistance:
        s.scrollDistance === undefined || s.scrollDistance === ""
          ? ""
          : s.scrollDistance,
      scrollUntil: (s.scrollUntil ?? "").trim(),
    })),
  };
  return JSON.stringify(body);
}

export function formBodyFromYaml(yamlBody: string): string | null {
  const parsed = parseCaseYaml(yamlBody);
  if (!parsed.ok) return null;
  return canonicalizeFormBody(caseYamlToForm(parsed.data));
}

export function deriveCompileStatus(row: {
  compiledFromFingerprint: string | null;
  sourceFingerprint: string | null;
}): CompileStatus {
  const from = row.compiledFromFingerprint;
  if (!from) return "uncompiled";
  if (from === row.sourceFingerprint) return "compiled";
  return "source_updated";
}
