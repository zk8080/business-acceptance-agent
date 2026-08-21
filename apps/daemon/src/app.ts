import { Hono } from "hono";
import { cors } from "hono/cors";
import { DomainError } from "@baa/core";
import {
  AcceptCompileSchema,
  CreateRunSchema,
  GenerateCaseSchema,
  ImportJiraCasesSchema,
  TestGeneratorSchema,
  TestMidsceneSchema,
  UpdateSettingsSchema,
  UpsertCaseSchema,
} from "@baa/schema";
import { registerArtifactRoutes } from "./artifact-routes.js";
import type { DaemonContext } from "./composition.js";

const VERSION = "0.1.0";

function statusOf(err: DomainError): 400 | 404 | 409 | 502 | 504 | 500 {
  if (err.httpStatus === 404) return 404;
  if (err.httpStatus === 409) return 409;
  if (err.httpStatus === 504) return 504;
  if (err.httpStatus === 502) return 502;
  if (err.httpStatus >= 500) return 500;
  return 400;
}

export function createHttpApp(ctx: DaemonContext): Hono {
  const app = new Hono();

  app.use(
    "*",
    cors({
      origin: [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:5174",
        "http://localhost:5174",
      ],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return c.json(
        { error: err.message, code: err.code },
        statusOf(err),
      );
    }
    console.error(err);
    return c.json({ error: "Internal server error", code: "INTERNAL" }, 500);
  });

  app.get("/api/health", (c) =>
    c.json({
      ok: true as const,
      service: "baa-daemon" as const,
      version: VERSION,
      time: new Date().toISOString(),
      dataDir: ctx.config.dataDir,
      migrationsApplied: ctx.migrationsApplied,
    }),
  );

  app.get("/api/session", async (c) => {
    const status = await ctx.services.getSessionStatus();
    return c.json(status);
  });

  /**
   * One-click connect: attach CDP (+ optional spawn Chrome with remote debug).
   * Body: { launchChrome?: boolean }  default true for convenience.
   */
  app.post("/api/session/connect", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      launchChrome?: boolean;
    };
    const launchChrome = body.launchChrome !== false;
    const result = await ctx.services.connectSession({ launchChrome });
    return c.json(result);
  });

  app.get("/api/workbench", async (c) => {
    const workbench = await ctx.services.getWorkbench();
    return c.json(workbench);
  });

  app.get("/api/cases", async (c) => {
    const items = await ctx.services.listCases();
    return c.json({ items });
  });

  app.get("/api/cases/:id", async (c) => {
    const item = await ctx.services.getCase(c.req.param("id"));
    return c.json(item);
  });

  app.post("/api/cases", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = UpsertCaseSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const item = await ctx.services.createCase(parsed.data);
    return c.json(item, 201);
  });

  app.put("/api/cases/:id", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = UpsertCaseSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const item = await ctx.services.updateCase(c.req.param("id"), parsed.data);
    return c.json(item);
  });

  app.delete("/api/cases/:id", async (c) => {
    await ctx.services.deleteCase(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.post("/api/cases/generate", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = GenerateCaseSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const result = await ctx.services.generateCase(parsed.data);
    return c.json(result);
  });

  app.post("/api/cases/import/jira", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ImportJiraCasesSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const result = await ctx.services.importJiraCases(parsed.data);
    return c.json(result);
  });

  app.post("/api/cases/:id/compile", async (c) => {
    const result = await ctx.services.compileCase(c.req.param("id"));
    return c.json(result);
  });

  app.post("/api/cases/:id/compile/accept", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = AcceptCompileSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const item = await ctx.services.acceptCompile(
      c.req.param("id"),
      parsed.data,
    );
    return c.json(item);
  });

  app.post("/api/cases/:id/reset-execution", async (c) => {
    const item = await ctx.services.resetCaseExecution(c.req.param("id"));
    return c.json(item);
  });

  app.get("/api/suites", async (c) => {
    const items = await ctx.services.listSuites();
    return c.json({ items });
  });

  app.get("/api/runs", async (c) => {
    const items = await ctx.services.listRuns();
    return c.json({ items });
  });

  app.get("/api/runs/:id", async (c) => {
    const item = await ctx.services.getRun(c.req.param("id"));
    return c.json(item);
  });

  app.post("/api/runs", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = CreateRunSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const result = await ctx.services.createRun({
      ...parsed.data,
      trigger: parsed.data.trigger ?? "web",
    });
    return c.json(result, 202);
  });

  app.post("/api/execute/pause", async (c) => {
    const result = await ctx.services.pauseExecute();
    return c.json(result);
  });

  app.post("/api/execute/resume", async (c) => {
    const result = await ctx.services.resumeExecute();
    return c.json(result);
  });

  app.post("/api/execute/abort", async (c) => {
    const result = await ctx.services.abortExecute();
    return c.json(result);
  });

  app.get("/api/jobs/:id", async (c) => {
    const item = await ctx.services.getJob(c.req.param("id"));
    return c.json(item);
  });

  app.get("/api/settings", async (c) => {
    const settings = await ctx.services.getSettingsPublic();
    return c.json(settings);
  });

  app.post("/api/settings/generator/test", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = TestGeneratorSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const result = await ctx.services.testGenerator(parsed.data);
    return c.json(result);
  });

  app.post("/api/settings/midscene/test", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = TestMidsceneSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const result = await ctx.services.testMidscene(parsed.data);
    return c.json(result);
  });

  app.put("/api/settings", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues.map((i) => i.message).join("; "),
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    const settings = await ctx.services.updateSettings(parsed.data);
    return c.json(settings);
  });

  registerArtifactRoutes(app, ctx);

  return app;
}
