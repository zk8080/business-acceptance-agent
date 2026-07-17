import { z } from "zod";

export const CaseStatusSchema = z.enum(["draft", "active", "archived"]);
export const CaseSourceTypeSchema = z.enum([
  "manual",
  "paste",
  "jira_test_case",
]);

const ActStepSchema = z.object({
  act: z.string().min(1),
});

const InputStepSchema = z.object({
  input: z.object({
    target: z.string().min(1),
    text: z.string(),
  }),
});

const AssertStepSchema = z.object({
  assert: z.string().min(1),
});

const QueryStepSchema = z.object({
  query: z.object({
    name: z.string().min(1),
    prompt: z.string().min(1),
    optional: z.boolean().optional(),
  }),
});

const WaitStepSchema = z.object({
  wait: z.union([
    z.string().min(1),
    z.object({
      ms: z.number().int().positive().optional(),
      for: z.string().optional(),
    }),
  ]),
});

export const ScrollDirectionSchema = z.enum(["up", "down", "left", "right"]);
export const ScrollTypeSchema = z.enum([
  "singleAction",
  "scrollToBottom",
  "scrollToTop",
  "scrollToRight",
  "scrollToLeft",
]);

/**
 * Midscene aiScroll — scroll page or a container (e.g. dialog form).
 * Prefer `target` for in-dialog scroll so the page body is not scrolled.
 */
const ScrollStepSchema = z.object({
  scroll: z.object({
    /** Natural-language locate for scroll container; omit = page/viewport */
    target: z.string().min(1).optional(),
    direction: ScrollDirectionSchema.optional(),
    scrollType: ScrollTypeSchema.optional(),
    distance: z.number().positive().optional(),
    /** After scroll, wait until this is true (aiWaitFor) */
    until: z.string().min(1).optional(),
  }),
});

export const CaseStepSchema = z.union([
  ActStepSchema,
  InputStepSchema,
  AssertStepSchema,
  QueryStepSchema,
  WaitStepSchema,
  ScrollStepSchema,
]);

export type CaseStep = z.infer<typeof CaseStepSchema>;

export const CaseYamlSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  source: z
    .object({
      type: CaseSourceTypeSchema.optional(),
      key: z.string().optional(),
      url: z.string().optional(),
    })
    .optional(),
  preconditions: z.array(z.string()).default([]),
  steps: z.array(CaseStepSchema).min(1),
});

export type CaseYaml = z.infer<typeof CaseYamlSchema>;
