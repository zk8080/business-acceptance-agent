import { z } from "zod";

export const JobTypeSchema = z.enum(["execute", "generate"]);
export const JobStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "aborted",
  "rejected",
]);

export const RunStatusSchema = z.enum([
  "running",
  "passed",
  "failed",
  "aborted",
  "error",
]);

export const RunCaseStatusSchema = z.enum([
  "pending",
  "running",
  "passed",
  "failed",
  "skipped",
  "aborted",
]);

export const RunStepStatusSchema = z.enum([
  "pending",
  "running",
  "passed",
  "failed",
  "skipped",
  "aborted",
]);
