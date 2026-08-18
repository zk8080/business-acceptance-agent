import type { CaseYaml } from "@baa/schema";
import type { UiTools } from "@baa/tools";
import {
  verifyCase,
  type VerifyCaseResult,
  type VerifyCaseStepEvent,
} from "./verify-case.js";

export interface SuiteCaseInput {
  id: string | null;
  slug: string;
  name: string;
  yamlBody: string;
}

export interface VerifySuiteCaseEvent {
  caseIndex: number;
  caseSlug: string;
  status: "running" | "passed" | "failed" | "skipped";
  errorMessage?: string;
  result?: VerifyCaseResult;
}

export interface VerifySuiteResult {
  passed: boolean;
  caseResults: {
    caseSlug: string;
    status: "passed" | "failed" | "skipped";
    errorMessage?: string;
    result?: VerifyCaseResult;
  }[];
}

export async function verifySuite(options: {
  ui: UiTools;
  cases: SuiteCaseInput[];
  onCaseFail: "continue" | "stop";
  onCase?: (event: VerifySuiteCaseEvent) => Promise<void> | void;
  onStep?: (
    caseIndex: number,
    event: VerifyCaseStepEvent,
  ) => Promise<void> | void;
  beforeStep?: () => Promise<void> | void;
}): Promise<VerifySuiteResult> {
  const caseResults: VerifySuiteResult["caseResults"] = [];
  let stopRest = false;
  let allPassed = true;

  for (let i = 0; i < options.cases.length; i++) {
    const c = options.cases[i]!;

    if (stopRest) {
      caseResults.push({ caseSlug: c.slug, status: "skipped" });
      await options.onCase?.({
        caseIndex: i,
        caseSlug: c.slug,
        status: "skipped",
      });
      continue;
    }

    await options.beforeStep?.();

    await options.onCase?.({
      caseIndex: i,
      caseSlug: c.slug,
      status: "running",
    });

    try {
      const result = await verifyCase({
        ui: options.ui,
        yamlBody: c.yamlBody,
        onStep: (event) => options.onStep?.(i, event),
        beforeStep: options.beforeStep,
      });

      if (result.passed) {
        caseResults.push({ caseSlug: c.slug, status: "passed", result });
        await options.onCase?.({
          caseIndex: i,
          caseSlug: c.slug,
          status: "passed",
          result,
        });
      } else {
        allPassed = false;
        caseResults.push({
          caseSlug: c.slug,
          status: "failed",
          errorMessage: result.errorMessage,
          result,
        });
        await options.onCase?.({
          caseIndex: i,
          caseSlug: c.slug,
          status: "failed",
          errorMessage: result.errorMessage,
          result,
        });
        if (options.onCaseFail === "stop") {
          stopRest = true;
        }
      }
    } catch (err) {
      allPassed = false;
      const errorMessage = err instanceof Error ? err.message : String(err);
      caseResults.push({
        caseSlug: c.slug,
        status: "failed",
        errorMessage,
      });
      await options.onCase?.({
        caseIndex: i,
        caseSlug: c.slug,
        status: "failed",
        errorMessage,
      });
      if (options.onCaseFail === "stop") {
        stopRest = true;
      }
    }
  }

  return { passed: allPassed, caseResults };
}

export type { CaseYaml };
