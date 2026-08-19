export type UiExecPolicy = "playwright_first" | "midscene_only";

export const STAGE_DEFAULT: UiExecPolicy = "playwright_first";

function defaultEnv(): { BAA_UI_EXEC_POLICY?: string } {
  const g = globalThis as {
    process?: { env?: { BAA_UI_EXEC_POLICY?: string } };
  };
  return g.process?.env ?? {};
}

export function parseUiExecPolicy(
  stored: string | null | undefined,
  env: { BAA_UI_EXEC_POLICY?: string } = defaultEnv(),
  stageDefault: UiExecPolicy = STAGE_DEFAULT,
): UiExecPolicy {
  const raw = (stored ?? "").trim() || (env.BAA_UI_EXEC_POLICY ?? "").trim();
  if (raw === "playwright_first" || raw === "midscene_only") return raw;
  return stageDefault;
}
