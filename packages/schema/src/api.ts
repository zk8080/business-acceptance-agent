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
});

export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;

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

