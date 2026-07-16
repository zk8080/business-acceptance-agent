import { Hono } from "hono";
import { cors } from "hono/cors";
import { DomainError } from "@baa/core";
import { UpdateSettingsSchema } from "@baa/schema";
import type { DaemonContext } from "./composition.js";

const VERSION = "0.1.0";

export function createHttpApp(ctx: DaemonContext): Hono {
  const app = new Hono();

  app.use(
    "*",
    cors({
      origin: ["http://127.0.0.1:5173", "http://localhost:5173"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return c.json(
        { error: err.message, code: err.code },
        err.httpStatus as 400,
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

  app.get("/api/cases", async (c) => {
    const items = await ctx.services.listCases();
    return c.json({ items });
  });

  app.get("/api/suites", async (c) => {
    const items = await ctx.services.listSuites();
    return c.json({ items });
  });

  app.get("/api/runs", async (c) => {
    const items = await ctx.services.listRuns();
    return c.json({ items });
  });

  app.get("/api/settings", async (c) => {
    const settings = await ctx.services.getSettingsPublic();
    return c.json(settings);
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

  return app;
}
