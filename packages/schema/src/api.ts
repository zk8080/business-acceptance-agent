import { z } from "zod";

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal("baa-daemon"),
  version: z.string(),
  time: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const SessionStatusSchema = z.object({
  ready: z.boolean(),
  cdpUrl: z.string().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  reason: z.string().optional(),
});

export type SessionStatus = z.infer<typeof SessionStatusSchema>;
