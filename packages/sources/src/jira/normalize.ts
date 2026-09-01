import {
  caseYamlToYamlString,
  formToCaseYaml,
  isEmptyExpected,
  looksLikePrecondition,
  looksLikeScrollAction,
  promoteFieldStateAsserts,
  promoteQuotedClicks,
  promoteScrollSteps,
  type CaseFormModel,
  type CaseFormStep,
} from "@baa/schema";
import type { JiraConfig } from "./config.js";
import { jiraBrowseUrl } from "./config.js";
import { getCustomField, unwrapFieldText } from "./field-unwrap.js";
import type {
  CasePriority,
  JiraIssue,
  JiraNormalizedCase,
  SynapseTestStep,
} from "./types.js";

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

export function mapPriority(
  raw: unknown,
): { priority: CasePriority; warning?: string } {
  const s = (unwrapFieldText(raw) ?? "").trim().toUpperCase();
  if (!s) return { priority: "p1" };
  if (/^P?0$/.test(s) || s === "最高" || s === "CRITICAL") {
    return { priority: "p0" };
  }
  if (/^P?2$/.test(s) || s === "低" || s === "LOW") {
    return { priority: "p2" };
  }
  if (/^P?1$/.test(s) || s === "中" || s === "MEDIUM") {
    return { priority: "p1" };
  }
  // Also match "P0 - High" style
  if (/\bP0\b/.test(s)) return { priority: "p0" };
  if (/\bP2\b/.test(s)) return { priority: "p2" };
  if (/\bP1\b/.test(s)) return { priority: "p1" };
  return {
    priority: "p1",
    warning: `未识别用例等级「${s}」，默认 p1`,
  };
}

function splitPreconditionLines(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/[\n；;]+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function sortSteps(steps: SynapseTestStep[]): SynapseTestStep[] {
  return [...steps].sort((a, b) => {
    const sa = a.sequenceNumber ?? 0;
    const sb = b.sequenceNumber ?? 0;
    return sa - sb;
  });
}

export class NormalizeError extends Error {
  readonly code:
    | "JIRA_WRONG_ISSUE_TYPE"
    | "JIRA_INVALID_ISSUE"
    | "JIRA_STEPS_EMPTY";

  constructor(code: NormalizeError["code"], message: string) {
    super(message);
    this.name = "NormalizeError";
    this.code = code;
  }
}

export function normalizeJiraIssue(
  issue: JiraIssue,
  steps: SynapseTestStep[],
  config: JiraConfig,
): JiraNormalizedCase {
  const key = issue.key.toUpperCase();
  const typeName = issue.fields.issuetype?.name?.trim() ?? "";
  if (typeName !== config.testIssueTypeName) {
    throw new NormalizeError(
      "JIRA_WRONG_ISSUE_TYPE",
      `期望问题类型「${config.testIssueTypeName}」，实际「${typeName || "(空)"}」`,
    );
  }

  const name = unwrapFieldText(issue.fields.summary)?.trim() ?? "";
  if (!name) {
    throw new NormalizeError(
      "JIRA_INVALID_ISSUE",
      `Issue ${key} 缺少 summary`,
    );
  }

  const warnings: string[] = [];
  const fields = issue.fields as Record<string, unknown>;

  const prio = mapPriority(
    getCustomField(fields, config.fields.priority),
  );
  if (prio.warning) warnings.push(prio.warning);

  let groupKey = unwrapFieldText(
    getCustomField(fields, config.fields.suite),
  );
  if (groupKey && groupKey.length > 64) {
    warnings.push(`suite path 超过 64 字符已截断`);
    groupKey = groupKey.slice(0, 64);
  }

  const preconditions: string[] = ["session.ready"];
  const preField = unwrapFieldText(
    getCustomField(fields, config.fields.precondition),
  );
  for (const line of splitPreconditionLines(preField)) {
    if (!preconditions.includes(line)) preconditions.push(line);
  }

  const formSteps: { action: string; expected: string }[] = [];
  for (const st of sortSteps(steps)) {
    const action = (st.step ?? "").trim();
    const expectedRaw = st.expectedResult ?? "";
    const expected = typeof expectedRaw === "string" ? expectedRaw.trim() : "";
    if (!action && isEmptyExpected(expected)) continue;

    if (action && isEmptyExpected(expected) && looksLikePrecondition(action)) {
      for (const line of action.split(/\n+/)) {
        const L = line.trim();
        if (L && !preconditions.includes(L)) {
          preconditions.push(L);
          warnings.push(
            `「${L.slice(0, 24)}…」已识别为前置条件（无 UI 操作）`,
          );
        }
      }
      continue;
    }

    formSteps.push({
      action,
      expected: isEmptyExpected(expected) ? "" : expected,
    });
    if (
      isEmptyExpected(expected) &&
      action &&
      !looksLikePrecondition(action) &&
      !looksLikeScrollAction(action)
    ) {
      warnings.push(`步骤「${action.slice(0, 20)}」没有期望结果，将只生成操作步`);
    }
  }

  if (formSteps.length === 0) {
    throw new NormalizeError(
      "JIRA_STEPS_EMPTY",
      `Issue ${key} 无可用测试步骤（Synapse 为空或全部为前置条件）`,
    );
  }

  const summary =
    name.length > 120 ? `${name.slice(0, 117)}...` : name;

  return {
    key,
    name,
    browseUrl: jiraBrowseUrl(config.baseUrl, key),
    priority: prio.priority,
    groupKey: groupKey || null,
    summary,
    preconditions,
    steps: formSteps,
    warnings,
    mappingSource: "synapse_steps",
  };
}

export function normalizedToForm(
  n: JiraNormalizedCase,
  slug: string,
): CaseFormModel {
  const steps: CaseFormStep[] = n.steps.map((s) => ({
    key: newKey(),
    kind: "step",
    action: s.action,
    expected: s.expected,
  }));
  const form: CaseFormModel = {
    name: n.name,
    slug,
    preconditions: n.preconditions,
    steps,
  };
  promoteScrollSteps(form, n.warnings);
  promoteQuotedClicks(form, n.warnings);
  promoteFieldStateAsserts(form, n.warnings);
  return form;
}

/** Build YAML with source meta; slug becomes YAML id. */
export function normalizedToYamlBody(
  n: JiraNormalizedCase,
  slug: string,
): string {
  const form = normalizedToForm(n, slug);
  const caseYaml = formToCaseYaml(form);
  caseYaml.source = {
    type: "jira_test_case",
    key: n.key,
    url: n.browseUrl,
  };
  return caseYamlToYamlString(caseYaml);
}

/** Force YAML id line / field to match slug (for update/revive). */
export function ensureYamlId(yamlBody: string, slug: string): string {
  // Prefer structured rewrite via parse if possible — simple replace of leading id:
  const lines = yamlBody.split("\n");
  let replaced = false;
  const out = lines.map((line) => {
    if (!replaced && /^id:\s*/.test(line)) {
      replaced = true;
      return `id: ${slug}`;
    }
    return line;
  });
  return out.join("\n");
}

export function suggestedSlugFromKey(key: string): string {
  return key.toLowerCase();
}
