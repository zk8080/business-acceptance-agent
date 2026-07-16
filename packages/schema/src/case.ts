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

export const CaseStepSchema = z.union([
  ActStepSchema,
  InputStepSchema,
  AssertStepSchema,
  QueryStepSchema,
  WaitStepSchema,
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
