import { z } from "zod";

export const OnCaseFailSchema = z.enum(["continue", "stop"]);
export type OnCaseFail = z.infer<typeof OnCaseFailSchema>;

export const SuiteStatusSchema = z.enum(["active", "archived"]);
