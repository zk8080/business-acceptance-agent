import { parse as parseYaml } from "yaml";
import { CaseYamlSchema, type CaseYaml, type CaseStep } from "./case.js";

export type ParseCaseYamlResult =
  | { ok: true; data: CaseYaml }
  | { ok: false; error: string; issues?: string[] };

export function parseCaseYaml(text: string): ParseCaseYamlResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: "YAML 内容为空" };
  }

  let raw: unknown;
  try {
    raw = parseYaml(trimmed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `YAML 解析失败: ${message}` };
  }

  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "用例 YAML 根节点必须是对象" };
  }

  const parsed = CaseYamlSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i) => `${i.path.join(".") || "(root)"}: ${i.message}`,
    );
    return {
      ok: false,
      error: `用例 schema 校验失败: ${issues.join("; ")}`,
      issues,
    };
  }

  return { ok: true, data: parsed.data };
}

export function stepTypeOf(step: CaseStep): string {
  if ("act" in step) return "act";
  if ("input" in step) return "input";
  if ("assert" in step) return "assert";
  if ("assertDom" in step) return "assertDom";
  if ("query" in step) return "query";
  if ("wait" in step) return "wait";
  if ("scroll" in step) return "scroll";
  return "unknown";
}

export function stepPayloadOf(step: CaseStep): Record<string, unknown> {
  return { ...step };
}
