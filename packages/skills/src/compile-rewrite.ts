import { canonicalCatalogPrompt } from "@baa/schema";
import type { LlmComplete } from "./generate-case.js";

const SYSTEM_PROMPT = `你是业务验收用例步骤改写助手。只把用户给出的、尚不能被规范句识别的步骤改写成目录句式。只输出 JSON，不要 markdown，不要解释。

输出：{"steps":[{"index":0,"action":"...","expected":"...","kind":"step"}]}
index 必须是输入里的同一下标。kind 只允许 step 或 scroll。

${canonicalCatalogPrompt()}
`;

export interface CompileRewriteInput {
  index: number;
  action: string;
  expected: string;
}

export interface CompileRewriteOutput {
  index: number;
  action: string;
  expected: string;
  kind?: "step" | "scroll";
  scrollTarget?: string;
  scrollUntil?: string;
  scrollDirection?: "up" | "down" | "left" | "right";
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("模型输出中未找到合法 JSON 对象");
  }
}

export async function rewriteUncanonicalSteps(
  llm: LlmComplete,
  steps: CompileRewriteInput[],
  signal: AbortSignal,
): Promise<CompileRewriteOutput[]> {
  if (steps.length === 0) return [];
  const content = await llm.complete(
    [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: JSON.stringify({
          steps: steps.map((s) => ({
            index: s.index,
            action: s.action,
            expected: s.expected,
          })),
        }),
      },
    ],
    { signal },
  );
  if (!content?.trim()) throw new Error("empty");
  const raw = extractJsonObject(content) as {
    steps?: Array<Record<string, unknown>>;
  };
  const allowed = new Set(steps.map((s) => s.index));
  const out: CompileRewriteOutput[] = [];
  for (const row of raw.steps ?? []) {
    const index = typeof row.index === "number" ? row.index : Number(row.index);
    if (!Number.isInteger(index) || !allowed.has(index)) continue;
    const action = typeof row.action === "string" ? row.action : "";
    const expected = typeof row.expected === "string" ? row.expected : "";
    const kind = row.kind === "scroll" ? "scroll" : "step";
    out.push({
      index,
      action,
      expected,
      kind,
      scrollTarget:
        typeof row.scrollTarget === "string"
          ? row.scrollTarget
          : typeof row.target === "string"
            ? row.target
            : undefined,
      scrollUntil:
        typeof row.scrollUntil === "string"
          ? row.scrollUntil
          : typeof row.until === "string"
            ? row.until
            : undefined,
      scrollDirection:
        row.scrollDirection === "up" ||
        row.scrollDirection === "down" ||
        row.scrollDirection === "left" ||
        row.scrollDirection === "right"
          ? row.scrollDirection
          : undefined,
    });
  }
  return out;
}
