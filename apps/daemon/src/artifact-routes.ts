import fs from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import type { DaemonContext } from "./composition.js";

/**
 * Resolve a path under artifactsDir/runs/<runId>/… without path traversal.
 * Returns absolute file path or null if invalid / missing.
 */
export function resolveRunArtifact(
  artifactsDir: string,
  runId: string,
  relPath: string,
): string | null {
  if (!runId || runId.includes("..") || runId.includes("/") || runId.includes("\\")) {
    return null;
  }
  const runRoot = path.resolve(artifactsDir, "runs", runId);
  const decoded = decodeURIComponent(relPath).replace(/^\/+/, "");
  if (!decoded || decoded.includes("\0")) return null;

  const candidate = path.resolve(runRoot, decoded);
  const rootWithSep = runRoot.endsWith(path.sep) ? runRoot : runRoot + path.sep;
  if (candidate !== runRoot && !candidate.startsWith(rootWithSep)) {
    return null;
  }
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return null;
  }
  return candidate;
}

function contentTypeFor(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return "text/html; charset=utf-8";
  }
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
    return "text/javascript; charset=utf-8";
  }
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".txt") || lower.endsWith(".log")) {
    return "text/plain; charset=utf-8";
  }
  return "application/octet-stream";
}

async function sendFile(c: Context, filePath: string) {
  const buf = fs.readFileSync(filePath);
  return c.body(buf, 200, {
    "Content-Type": contentTypeFor(filePath),
    "Cache-Control": "private, max-age=60",
  });
}

/**
 * Register artifact + report routes (local-only acceptance host).
 */
export function registerArtifactRoutes(
  app: Hono,
  ctx: DaemonContext,
): void {
  /** Prefer Midscene HTML report; fall back to run.json. */
  app.get("/api/runs/:id/report", async (c) => {
    const runId = c.req.param("id");
    const run = await ctx.repos.runs.get(runId);
    if (!run) {
      return c.json({ error: "Run not found", code: "NOT_FOUND" }, 404);
    }

    if (run.reportMidscenePath) {
      const abs = path.isAbsolute(run.reportMidscenePath)
        ? run.reportMidscenePath
        : path.join(ctx.config.artifactsDir, run.reportMidscenePath);

      if (fs.existsSync(abs)) {
        const st = fs.statSync(abs);
        if (st.isFile()) {
          return sendFile(c, abs);
        }
        // directory report (html-and-external-assets)
        const indexHtml = path.join(abs, "index.html");
        if (fs.existsSync(indexHtml)) {
          return sendFile(c, indexHtml);
        }
        // pick newest html under dir
        const htmls = fs
          .readdirSync(abs)
          .filter((f) => f.endsWith(".html"))
          .map((f) => path.join(abs, f));
        if (htmls[0]) return sendFile(c, htmls[0]);
      }

      // path may point to midscene folder without html in name
      const midDir = path.join(ctx.config.artifactsDir, "runs", runId, "midscene");
      const reportDir = path.join(midDir, "report");
      if (fs.existsSync(reportDir)) {
        const htmls = fs
          .readdirSync(reportDir)
          .filter((f) => f.endsWith(".html"))
          .map((f) => ({
            f: path.join(reportDir, f),
            m: fs.statSync(path.join(reportDir, f)).mtimeMs,
          }))
          .sort((a, b) => b.m - a.m);
        if (htmls[0]) return sendFile(c, htmls[0].f);
      }
    }

    // Fallback: run.json summary
    if (run.reportSummaryPath) {
      const abs = path.join(ctx.config.artifactsDir, run.reportSummaryPath);
      if (fs.existsSync(abs)) {
        return sendFile(c, abs);
      }
    }

    return c.json(
      {
        error: "No report available for this run",
        code: "NOT_FOUND",
        runId,
      },
      404,
    );
  });

  /** Serve a file under data/artifacts/runs/:id/* */
  app.get("/api/runs/:id/files/*", async (c) => {
    const runId = c.req.param("id");
    const run = await ctx.repos.runs.get(runId);
    if (!run) {
      return c.json({ error: "Run not found", code: "NOT_FOUND" }, 404);
    }

    // Hono splat: path after /files/
    const urlPath = new URL(c.req.url).pathname;
    const marker = `/api/runs/${runId}/files/`;
    const idx = urlPath.indexOf(marker);
    const rel =
      idx >= 0 ? urlPath.slice(idx + marker.length) : c.req.path.split("/files/")[1] ?? "";

    const filePath = resolveRunArtifact(
      ctx.config.artifactsDir,
      runId,
      rel,
    );
    if (!filePath) {
      return c.json({ error: "File not found", code: "NOT_FOUND" }, 404);
    }
    return sendFile(c, filePath);
  });
}
