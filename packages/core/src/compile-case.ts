import { createHash } from "node:crypto";
import type { CaseRecord, CaseRepo, SettingsRepo, UiExecPolicy } from "@baa/ports";
import { parseUiExecPolicy } from "@baa/ports";
import {
  COMPILE_GREEN_HINT,
  COMPILE_KEEP_GREY_COPY,
  COMPILE_LLM_MS,
  COMPILE_WALL_MS,
  ErrorCode,
  canonicalizeFormBody,
  caseYamlToForm,
  caseYamlToYamlString,
  classifyAfterRules,
  compileByRules,
  compileGate,
  deriveCompileStatus,
  formToCaseYaml,
  keepGreyReasonText,
  parseCaseYaml,
  previewFormStep,
  promoteCaseYamlSteps,
  type CaseDetail,
  type CaseFormStep,
  type CompileCaseResult,
  type CompileCandidateStep,
  type CompileFormStep,
} from "@baa/schema";
import {
  rewriteUncanonicalSteps,
  type LlmComplete,
} from "@baa/skills";
import { ensureYamlId } from "@baa/sources";
import { DomainError } from "./errors.js";

export interface CompileCtx {
  cases: CaseRepo;
  settings: SettingsRepo;
  resolveLlm: () => Promise<LlmComplete>;
}

function checksum(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function fingerprintCanonical(canonical: string): string {
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function fingerprintYamlBody(yamlBody: string): string | null {
  const form = (() => {
    const parsed = parseCaseYaml(yamlBody);
    if (!parsed.ok) return null;
    return caseYamlToForm(parsed.data);
  })();
  if (!form) return null;
  return fingerprintCanonical(canonicalizeFormBody(form));
}

export function previewCountsOf(
  yamlBody: string,
  policy: UiExecPolicy,
): { playwright: number; midscene: number } {
  const parsed = parseCaseYaml(yamlBody);
  if (!parsed.ok) return { playwright: 0, midscene: 0 };
  const form = caseYamlToForm(parsed.data);
  let playwright = 0;
  let midscene = 0;
  for (const step of form.steps) {
    const preview = previewFormStep(step, { policy });
    if (preview.label === "空步骤") continue;
    if (preview.backend === "playwright") playwright += 1;
    else midscene += 1;
  }
  return { playwright, midscene };
}

export async function liveUiExecPolicy(
  settings: SettingsRepo,
): Promise<UiExecPolicy> {
  return parseUiExecPolicy(await settings.get("ui_exec_policy"));
}

export function toCaseDetail(
  c: CaseRecord,
  policy: UiExecPolicy,
): CaseDetail {
  const sourceFp = c.sourceFingerprint;
  const execFp = fingerprintYamlBody(c.yamlBody);
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    status: c.status,
    priority: c.priority,
    summary: c.summary,
    groupKey: c.groupKey,
    updatedAt: c.updatedAt,
    compileStatus: deriveCompileStatus({
      compiledFromFingerprint: c.compiledFromFingerprint,
      sourceFingerprint: c.sourceFingerprint,
    }),
    sourceFingerprint: c.sourceFingerprint,
    compiledFromFingerprint: c.compiledFromFingerprint,
    previewCounts: previewCountsOf(c.yamlBody, policy),
    yamlBody: c.yamlBody,
    sourceType: c.sourceType,
    sourceRef: c.sourceRef,
    sourceUrl: c.sourceUrl,
    createdAt: c.createdAt,
    sourceYamlBody: c.sourceYamlBody,
    sourcePlainText: c.sourcePlainText,
    executionDiverged: Boolean(sourceFp && execFp && execFp !== sourceFp),
  };
}

function newKey(): string {
  return `s-${Math.random().toString(36).slice(2, 10)}`;
}

function toFormStepDto(step: CaseFormStep): CompileFormStep & { key: string } {
  return {
    key: step.key,
    kind: step.kind === "scroll" ? "scroll" : "step",
    action: step.action,
    expected: step.expected,
    scrollTarget: step.scrollTarget,
    scrollDirection: step.scrollDirection,
    scrollType: step.scrollType,
    scrollDistance: step.scrollDistance,
    scrollUntil: step.scrollUntil,
  };
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof Error && (err.name === "AbortError" || /超时/.test(err.message))) ||
    (typeof DOMException !== "undefined" &&
      err instanceof DOMException &&
      err.name === "AbortError")
  );
}

export async function compileCaseImpl(
  ctx: CompileCtx,
  id: string,
): Promise<CompileCaseResult> {
  const wall = AbortSignal.timeout(COMPILE_WALL_MS);
  const started = Date.now();
  try {
    const result = await runCompile(ctx, id, wall);
    result.elapsedMs = Date.now() - started;
    return result;
  } catch (err) {
    if (wall.aborted || isAbortError(err)) {
      throw new DomainError(
        ErrorCode.COMPILE_TIMEOUT,
        "编译超时，请重试",
        504,
      );
    }
    if (err instanceof DomainError) throw err;
    throw new DomainError(
      ErrorCode.COMPILE_FAILED,
      err instanceof Error ? err.message : String(err),
      502,
    );
  }
}

async function runCompile(
  ctx: CompileCtx,
  id: string,
  wall: AbortSignal,
): Promise<CompileCaseResult> {
  const current = await ctx.cases.get(id);
  if (!current || current.deletedAt) {
    throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
  }

  let row = current;
  if (!row.sourceYamlBody) {
    const fp = fingerprintYamlBody(row.yamlBody);
    row = await ctx.cases.update(id, {
      sourceYamlBody: row.yamlBody,
      sourceFingerprint: fp,
    });
  }
  if (wall.aborted) {
    throw new DomainError(ErrorCode.COMPILE_TIMEOUT, "编译超时，请重试", 504);
  }

  const parsed = parseCaseYaml(row.sourceYamlBody ?? "");
  if (!parsed.ok) {
    throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
  }
  const sourceForm = caseYamlToForm(parsed.data);
  const ruled = compileByRules(sourceForm);

  type Tagged = (typeof ruled.steps)[number] & {
    classifyKind: "canonical" | "keep_grey" | "try_llm";
    reasonCode?: string;
  };
  const tagged: Tagged[] = ruled.steps.map((step, i) => {
    const prevSource =
      step.sourceIndex > 0 ? sourceForm.steps[step.sourceIndex - 1] : undefined;
    const prev =
      step.splitOffset > 0
        ? prevSource
        : i > 0
          ? ruled.steps[i - 1]
          : prevSource;
    const classified = classifyAfterRules(step, prev);
    return {
      ...step,
      classifyKind: classified.kind,
      reasonCode: classified.reason,
    };
  });

  const llm = await ctx.resolveLlm();
  const tryLlmIdx = tagged
    .map((s, i) => (s.classifyKind === "try_llm" ? i : -1))
    .filter((i) => i >= 0);

  if (tryLlmIdx.length > 0 && llm.configured && !wall.aborted) {
    const llmSignal = AbortSignal.timeout(COMPILE_LLM_MS);
    try {
      const rewritten = await rewriteUncanonicalSteps(
        llm,
        tryLlmIdx.map((i) => ({
          index: i,
          action: tagged[i]!.action ?? "",
          expected: tagged[i]!.expected ?? "",
        })),
        llmSignal,
      );
      const byIndex = new Map(rewritten.map((r) => [r.index, r]));
      for (const i of tryLlmIdx) {
        const r = byIndex.get(i);
        if (!r) continue;
        const next: CaseFormStep = {
          ...tagged[i]!,
          kind: r.kind === "scroll" ? "scroll" : "step",
          action: r.action,
          expected: r.expected,
          scrollTarget: r.scrollTarget ?? tagged[i]!.scrollTarget,
          scrollUntil: r.scrollUntil ?? tagged[i]!.scrollUntil,
          scrollDirection: r.scrollDirection ?? tagged[i]!.scrollDirection,
        };
        const gate = compileGate(next);
        if (gate.ok) {
          tagged[i] = {
            ...tagged[i]!,
            ...next,
            classifyKind: "canonical",
            reasonCode: undefined,
            ruleApplied: [tagged[i]!.ruleApplied, "llm"]
              .filter(Boolean)
              .join(";"),
          };
        } else {
          tagged[i] = {
            ...tagged[i]!,
            classifyKind: "keep_grey",
            reasonCode: "llm_rejected",
          };
        }
      }
    } catch (err) {
      if (wall.aborted) {
        throw new DomainError(
          ErrorCode.COMPILE_TIMEOUT,
          "编译超时，请重试",
          504,
        );
      }
      for (const i of tryLlmIdx) {
        tagged[i] = {
          ...tagged[i]!,
          classifyKind: "keep_grey",
          reasonCode: "llm_failed",
        };
      }
    }
  } else if (tryLlmIdx.length > 0 && !llm.configured) {
    for (const i of tryLlmIdx) {
      tagged[i] = {
        ...tagged[i]!,
        classifyKind: "keep_grey",
        reasonCode: "no_generator",
      };
    }
  }

  if (wall.aborted) {
    throw new DomainError(ErrorCode.COMPILE_TIMEOUT, "编译超时，请重试", 504);
  }

  const policy = await liveUiExecPolicy(ctx.settings);
  const candidateSteps: CompileCandidateStep[] = tagged.map((step) => {
    const gate = compileGate(step);
    const canonical = step.classifyKind === "canonical";
    const reason =
      step.reasonCode && step.reasonCode in COMPILE_KEEP_GREY_COPY
        ? keepGreyReasonText(
            step.reasonCode as keyof typeof COMPILE_KEEP_GREY_COPY,
          )
        : null;
    return {
      ...toFormStepDto(step),
      sourceIndex: step.sourceIndex,
      splitOffset: step.splitOffset,
      gate: {
        backend: gate.preview.backend,
        label: gate.preview.label,
        hint: gate.preview.hint,
        canRewrite: gate.preview.canRewrite,
        mixed: gate.preview.mixed,
      },
      canonical,
      reason,
      ruleApplied: step.ruleApplied,
    };
  });

  const execParsed = parseCaseYaml(row.yamlBody);
  const executionForm = execParsed.ok
    ? caseYamlToForm(execParsed.data)
    : { steps: [] as CaseFormStep[] };

  return {
    case: toCaseDetail(row, policy),
    generatorConfigured: llm.configured,
    elapsedMs: 0,
    sourceSteps: sourceForm.steps.map(toFormStepDto),
    candidateSteps,
    executionSteps: executionForm.steps.map(toFormStepDto),
    executionStepCountMismatch:
      candidateSteps.length !== executionForm.steps.length,
    hint: COMPILE_GREEN_HINT,
  };
}

export async function acceptCompileImpl(
  ctx: CompileCtx,
  id: string,
  steps: CompileFormStep[],
): Promise<CaseDetail> {
  const current = await ctx.cases.get(id);
  if (!current || current.deletedAt) {
    throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
  }
  const currentParsed = parseCaseYaml(current.yamlBody);
  const preconditions =
    currentParsed.ok && currentParsed.data.preconditions?.length
      ? [...currentParsed.data.preconditions]
      : ["session.ready"];
  const form = {
    name: current.name,
    slug: current.slug,
    preconditions,
    steps: steps.map((s) => ({
      key: newKey(),
      kind: s.kind === "scroll" ? ("scroll" as const) : ("step" as const),
      action: s.action ?? "",
      expected: s.expected ?? "",
      scrollTarget: s.scrollTarget,
      scrollDirection: s.scrollDirection,
      scrollType: s.scrollType as CaseFormStep["scrollType"],
      scrollDistance: s.scrollDistance,
      scrollUntil: s.scrollUntil,
    })),
  };
  const yamlObj = formToCaseYaml(form);
  const yamlBody = ensureYamlId(caseYamlToYamlString(yamlObj), current.slug);
  const parsed = parseCaseYaml(yamlBody);
  if (!parsed.ok) {
    throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
  }
  let sourceFp = current.sourceFingerprint;
  if (!current.sourceYamlBody) {
    sourceFp = fingerprintYamlBody(current.yamlBody);
    await ctx.cases.update(id, {
      sourceYamlBody: current.yamlBody,
      sourceFingerprint: sourceFp,
    });
  }
  const updated = await ctx.cases.update(id, {
    yamlBody,
    checksum: checksum(yamlBody),
    compiledFromFingerprint: sourceFp,
  });
  const policy = await liveUiExecPolicy(ctx.settings);
  return toCaseDetail(updated, policy);
}

export async function resetCaseExecutionImpl(
  ctx: CompileCtx,
  id: string,
): Promise<CaseDetail> {
  const current = await ctx.cases.get(id);
  if (!current || current.deletedAt) {
    throw new DomainError(ErrorCode.NOT_FOUND, `Case not found: ${id}`, 404);
  }
  if (!current.sourceYamlBody) {
    throw new DomainError(
      ErrorCode.VALIDATION_FAILED,
      "尚无来源正文，无法重置执行",
      400,
    );
  }
  const parsed = parseCaseYaml(current.sourceYamlBody);
  if (!parsed.ok) {
    throw new DomainError(ErrorCode.VALIDATION_FAILED, parsed.error, 400);
  }
  const promoted = promoteCaseYamlSteps(parsed.data);
  const yamlBody = ensureYamlId(
    caseYamlToYamlString(promoted),
    current.slug,
  );
  const updated = await ctx.cases.update(id, {
    yamlBody,
    checksum: checksum(yamlBody),
    compiledFromFingerprint: null,
  });
  const policy = await liveUiExecPolicy(ctx.settings);
  return toCaseDetail(updated, policy);
}
