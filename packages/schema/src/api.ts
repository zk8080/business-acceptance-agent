import { z } from "zod";

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal("baa-daemon"),
  version: z.string(),
  time: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const PageInfoSchema = z.object({
  index: z.number().int().nonnegative(),
  url: z.string(),
  title: z.string(),
});

export const SessionStatusSchema = z.object({
  ready: z.boolean(),
  connected: z.boolean().optional(),
  cdpUrl: z.string().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  reason: z.string().optional(),
  pages: z.array(PageInfoSchema).optional(),
});

export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const UpdateSettingsSchema = z.object({
  cdp_url: z.string().min(1).optional(),
  business_page: z
    .object({
      urlIncludes: z.array(z.string()).optional(),
      titleIncludes: z.array(z.string()).optional(),
    })
    .optional(),
  on_case_fail_default: z.enum(["continue", "stop"]).optional(),
  /**
   * midscene = real UI (default when configured);
   * noop = debug dry-run only;
   * stub = fail act/assert (scaffold).
   */
  ui_driver_mode: z.enum(["midscene", "stub", "noop"]).optional(),
  ui_exec_policy: z
    .union([z.enum(["playwright_first", "midscene_only"]), z.literal("")])
    .optional(),
  clear_ui_exec_policy: z.boolean().optional(),
  /** OpenAI-compatible generator — stored in local SQLite; empty api key clears stored key */
  generator_base_url: z.string().optional(),
  generator_api_key: z.string().optional(),
  generator_model: z.string().optional(),
  /** if true, remove stored api key (fall back to env) */
  clear_generator_api_key: z.boolean().optional(),
  /** Midscene vision model — separate from generator */
  midscene_base_url: z.string().optional(),
  midscene_api_key: z.string().optional(),
  midscene_model: z.string().optional(),
  midscene_model_family: z.string().optional(),
  clear_midscene_api_key: z.boolean().optional(),
  /** Workbench display / suite bindings */
  app_display_name: z.string().optional(),
  smoke_suite_id: z.string().optional(),
  full_suite_id: z.string().optional(),
  /** Jira import (SynapseRT) */
  jira_base_url: z.string().optional(),
  jira_username: z.string().optional(),
  jira_api_token: z.string().optional(),
  clear_jira_api_token: z.boolean().optional(),
  jira_field_priority: z.string().optional(),
  jira_field_suite: z.string().optional(),
  jira_field_precondition: z.string().optional(),
  jira_test_issue_type_name: z.string().optional(),
});

export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;

/** Optional unsaved form overlay. Empty api_key uses stored/env key. Does not persist. */
export const TestGeneratorSchema = z.object({
  base_url: z.string().optional(),
  model: z.string().optional(),
  api_key: z.string().optional(),
});
export type TestGeneratorRequest = z.infer<typeof TestGeneratorSchema>;

export const TestGeneratorResultSchema = z.object({
  ok: z.literal(true),
  model: z.string().nullable(),
  latency_ms: z.number().int().nonnegative(),
  reply_preview: z.string(),
  source: z.string().nullable(),
});
export type TestGeneratorResult = z.infer<typeof TestGeneratorResultSchema>;

export const TestMidsceneSchema = z.object({
  base_url: z.string().optional(),
  model: z.string().optional(),
  family: z.string().optional(),
  api_key: z.string().optional(),
});
export type TestMidsceneRequest = z.infer<typeof TestMidsceneSchema>;

export const TestMidsceneResultSchema = z.object({
  ok: z.literal(true),
  model: z.string().nullable(),
  family: z.string().nullable(),
  latency_ms: z.number().int().nonnegative(),
  reply_preview: z.string(),
  source: z.string().nullable(),
});
export type TestMidsceneResult = z.infer<typeof TestMidsceneResultSchema>;

export const CasePrioritySchema = z.enum(["p0", "p1", "p2"]);
export type CasePriority = z.infer<typeof CasePrioritySchema>;

export const UpsertCaseSchema = z.object({
  yamlBody: z.string().min(1),
  status: z.enum(["draft", "active", "archived"]).optional(),
  sourceType: z.enum(["manual", "paste", "jira_test_case"]).optional(),
  sourceRef: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  priority: CasePrioritySchema.optional(),
  summary: z.string().nullable().optional(),
  groupKey: z.string().nullable().optional(),
  /** Original paste / 大白话. Omitted on save = leave existing. */
  sourcePlainText: z.string().nullable().optional(),
});

export type UpsertCase = z.infer<typeof UpsertCaseSchema>;

export const CreateRunSchema = z.object({
  targetType: z.enum(["case", "suite"]),
  targetId: z.string().min(1),
  trigger: z.enum(["web", "cli", "api"]).optional(),
  /** When true, use NoopUiDriver path if configured — reserved; prefer settings ui_driver_mode */
  dryRun: z.boolean().optional(),
});

export type CreateRun = z.infer<typeof CreateRunSchema>;

export const GenerateCaseSchema = z.object({
  plainText: z.string().min(1),
  name: z.string().optional(),
  slug: z.string().optional(),
  /** default true: fall back to rule parser if LLM missing/fails */
  fallbackRules: z.boolean().optional(),
  /** if true, also persist as a new case */
  save: z.boolean().optional(),
});

export type GenerateCaseRequest = z.infer<typeof GenerateCaseSchema>;

export const ImportJiraCasesSchema = z.object({
  /** Free text: keys and/or browse URLs, one per line or space-separated */
  text: z.string().optional(),
  keys: z.array(z.string()).optional(),
  /** default update — unique source_ref */
  onExists: z.enum(["update", "skip", "fail"]).optional(),
  /** default false — batch stays deterministic */
  allowLlmFallback: z.boolean().optional(),
});

export type ImportJiraCasesRequest = z.infer<typeof ImportJiraCasesSchema>;

export const ImportJiraCaseResultSchema = z.object({
  key: z.string(),
  ok: z.boolean(),
  action: z.enum(["created", "updated", "skipped"]).optional(),
  caseId: z.string().optional(),
  slug: z.string().optional(),
  name: z.string().optional(),
  warnings: z.array(z.string()).optional(),
  mappingSource: z
    .enum(["synapse_steps", "llm_fallback", "rules_fallback"])
    .optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .optional(),
});

export type ImportJiraCaseResult = z.infer<typeof ImportJiraCaseResultSchema>;

export const ImportJiraCasesResponseSchema = z.object({
  summary: z.object({
    total: z.number().int(),
    created: z.number().int(),
    updated: z.number().int(),
    skipped: z.number().int(),
    failed: z.number().int(),
    cancelled: z.number().int().optional(),
  }),
  results: z.array(ImportJiraCaseResultSchema),
});

export type ImportJiraCasesResponse = z.infer<
  typeof ImportJiraCasesResponseSchema
>;

export const CompileStatusSchema = z.enum([
  "uncompiled",
  "compiled",
  "source_updated",
]);
export type CompileStatusDto = z.infer<typeof CompileStatusSchema>;

export const PreviewCountsSchema = z.object({
  playwright: z.number().int().nonnegative(),
  midscene: z.number().int().nonnegative(),
});
export type PreviewCounts = z.infer<typeof PreviewCountsSchema>;

export const CompileFormStepSchema = z.object({
  kind: z.enum(["step", "scroll"]).optional(),
  action: z.string().optional(),
  expected: z.string().optional(),
  scrollTarget: z.string().optional(),
  scrollDirection: z.enum(["up", "down", "left", "right"]).optional(),
  scrollType: z.string().optional(),
  scrollDistance: z.union([z.number(), z.literal("")]).optional(),
  scrollUntil: z.string().optional(),
});
export type CompileFormStep = z.infer<typeof CompileFormStepSchema>;

export const AcceptCompileSchema = z.object({
  steps: z.array(CompileFormStepSchema).min(1),
});
export type AcceptCompileRequest = z.infer<typeof AcceptCompileSchema>;

export const StepPreviewDtoSchema = z.object({
  backend: z.enum(["playwright", "midscene"]),
  label: z.string(),
  hint: z.string(),
  canRewrite: z.boolean().optional(),
  mixed: z.boolean().optional(),
});

export const CompileCandidateStepSchema = CompileFormStepSchema.extend({
  key: z.string(),
  sourceIndex: z.number().int().nonnegative(),
  splitOffset: z.number().int().nonnegative(),
  gate: StepPreviewDtoSchema,
  canonical: z.boolean(),
  reason: z.string().nullable(),
  ruleApplied: z.string().optional(),
});
export type CompileCandidateStep = z.infer<typeof CompileCandidateStepSchema>;

export const CaseListItemSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  priority: z.string(),
  summary: z.string().nullable(),
  groupKey: z.string().nullable(),
  updatedAt: z.string(),
  compileStatus: CompileStatusSchema,
  sourceFingerprint: z.string().nullable(),
  compiledFromFingerprint: z.string().nullable(),
  previewCounts: PreviewCountsSchema,
});
export type CaseListItem = z.infer<typeof CaseListItemSchema>;

export const CaseDetailSchema = CaseListItemSchema.extend({
  yamlBody: z.string(),
  sourceType: z.string(),
  sourceRef: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  createdAt: z.string(),
  sourceYamlBody: z.string().nullable(),
  sourcePlainText: z.string().nullable(),
  executionDiverged: z.boolean(),
});
export type CaseDetail = z.infer<typeof CaseDetailSchema>;

export const CompileCaseResultSchema = z.object({
  case: CaseDetailSchema,
  generatorConfigured: z.boolean(),
  elapsedMs: z.number(),
  sourceSteps: z.array(CompileFormStepSchema.extend({ key: z.string() })),
  candidateSteps: z.array(CompileCandidateStepSchema),
  executionSteps: z.array(CompileFormStepSchema.extend({ key: z.string() })),
  executionStepCountMismatch: z.boolean(),
  hint: z.string(),
});
export type CompileCaseResult = z.infer<typeof CompileCaseResultSchema>;

