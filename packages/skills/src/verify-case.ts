import type { UiStepExecMeta } from "@baa/ports";
import {
  parseCaseYaml,
  stepPayloadOf,
  stepTypeOf,
  type CaseStep,
  type CaseYaml,
} from "@baa/schema";
import type { UiTools } from "@baa/tools";

export interface VerifyCaseStepEvent {
  position: number;
  stepType: string;
  payload: Record<string, unknown>;
  status: "running" | "passed" | "failed";
  errorMessage?: string;
  durationMs?: number;
  exec?: UiStepExecMeta;
}

export interface VerifyCaseResult {
  passed: boolean;
  caseYaml: CaseYaml;
  failedAt?: number;
  errorMessage?: string;
  queryResults: Record<string, string | null>;
}

export interface VerifyCaseOptions {
  ui: UiTools;
  /** Raw YAML or already parsed */
  yamlBody?: string;
  caseYaml?: CaseYaml;
  onStep?: (event: VerifyCaseStepEvent) => Promise<void> | void;
  /** Park here while the operator has paused the run (between steps). */
  beforeStep?: () => Promise<void> | void;
}

async function runStep(ui: UiTools, step: CaseStep): Promise<string | null> {
  if ("act" in step) {
    await ui.act(step.act);
    return null;
  }
  if ("input" in step) {
    await ui.input(step.input);
    return null;
  }
  if ("assert" in step) {
    await ui.assert({ instruction: step.assert });
    return null;
  }
  if ("assertDom" in step) {
    await ui.assertDom(step.assertDom);
    return null;
  }
  if ("query" in step) {
    try {
      return await ui.query(step.query);
    } catch (err) {
      if (step.query.optional) {
        return null;
      }
      throw err;
    }
  }
  if ("wait" in step) {
    if (typeof step.wait === "string") {
      await ui.wait({ for: step.wait });
    } else {
      await ui.wait(step.wait);
    }
    return null;
  }
  if ("scroll" in step) {
    await ui.scroll(step.scroll);
    return null;
  }
  throw new Error(`Unknown step type: ${JSON.stringify(step)}`);
}

/**
 * Deterministic playbook: execute case steps in order via ui tools.
 */
export async function verifyCase(
  options: VerifyCaseOptions,
): Promise<VerifyCaseResult> {
  let caseYaml = options.caseYaml;
  if (!caseYaml) {
    if (!options.yamlBody) {
      throw new Error("verifyCase requires yamlBody or caseYaml");
    }
    const parsed = parseCaseYaml(options.yamlBody);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    caseYaml = parsed.data;
  }

  const queryResults: Record<string, string | null> = {};

  for (let i = 0; i < caseYaml.steps.length; i++) {
    await options.beforeStep?.();
    const step = caseYaml.steps[i]!;
    const stepType = stepTypeOf(step);
    const payload = stepPayloadOf(step);
    const started = Date.now();

    await options.onStep?.({
      position: i,
      stepType,
      payload,
      status: "running",
    });

    try {
      const queryValue = await runStep(options.ui, step);
      if ("query" in step && stepType === "query") {
        queryResults[step.query.name] = queryValue;
      }
      await options.onStep?.({
        position: i,
        stepType,
        payload,
        status: "passed",
        durationMs: Date.now() - started,
        exec: options.ui.getLastExec?.() ?? undefined,
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await options.onStep?.({
        position: i,
        stepType,
        payload,
        status: "failed",
        errorMessage,
        durationMs: Date.now() - started,
        exec: options.ui.getLastExec?.() ?? undefined,
      });
      return {
        passed: false,
        caseYaml,
        failedAt: i,
        errorMessage,
        queryResults,
      };
    }
  }

  return { passed: true, caseYaml, queryResults };
}
