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
});

export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;
