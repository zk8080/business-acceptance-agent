import { serve } from "@hono/node-server";
import { createDaemonContext } from "./composition.js";
import { createHttpApp } from "./app.js";

async function main(): Promise<void> {
  const ctx = await createDaemonContext();

  const aborted = await ctx.repos.runs.abortRunning(
    "Daemon restarted; previous run aborted",
  );
  if (aborted > 0) {
    console.log(`[baa] aborted ${aborted} interrupted run(s)`);
  }

  ctx.worker.start();

  const app = createHttpApp(ctx);
  const { host, port, dataDir, dbPath } = ctx.config;

  console.log(`[baa] dataDir=${dataDir}`);
  console.log(`[baa] db=${dbPath}`);
  if (ctx.migrationsApplied.length) {
    console.log(
      `[baa] migrations applied: ${ctx.migrationsApplied.join(", ")}`,
    );
  } else {
    console.log(`[baa] migrations: up to date`);
  }

  serve(
    {
      fetch: app.fetch,
      hostname: host,
      port,
    },
    (info) => {
      console.log(
        `[baa] daemon listening on http://${info.address}:${info.port}`,
      );
    },
  );

  const shutdown = () => {
    console.log("[baa] shutting down…");
    ctx.worker.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[baa] failed to start", err);
  process.exit(1);
});
