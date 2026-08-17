export type UiExecPolicy = "playwright_first" | "midscene_only";

export const STAGE_DEFAULT: UiExecPolicy = "midscene_only";

export function parseUiExecPolicy(
  stored: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  stageDefault: UiExecPolicy = STAGE_DEFAULT,
): UiExecPolicy {
  const raw = (stored ?? "").trim() || (env.BAA_UI_EXEC_POLICY ?? "").trim();
  if (raw === "playwright_first" || raw === "midscene_only") return raw;
  return stageDefault;
}
