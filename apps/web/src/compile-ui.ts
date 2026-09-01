import {
  canonicalizeFormBody,
  caseYamlToForm,
  parseCaseYaml,
  type CaseFormModel,
} from "@baa/schema";

export function compileStatusLabel(status?: string | null): string {
  if (status === "compiled") return "已编译";
  if (status === "source_updated") return "来源已更新";
  return "未编译";
}

export function formCanonical(form: CaseFormModel): string {
  return canonicalizeFormBody(form);
}

export function canonicalFromYaml(yaml: string | null | undefined): string | null {
  if (!yaml?.trim()) return null;
  const parsed = parseCaseYaml(yaml);
  if (!parsed.ok) return null;
  return canonicalizeFormBody(caseYamlToForm(parsed.data));
}
