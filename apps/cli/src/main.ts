#!/usr/bin/env node
import { createClient, BaaApiError } from "@baa/api-client";
import { loadConfig } from "@baa/config";

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const command = args[0] ?? "help";
  const config = loadConfig();
  const client = createClient({ baseUrl: config.baseUrl });

  try {
    switch (command) {
      case "health": {
        console.log(JSON.stringify(await client.health(), null, 2));
        break;
      }
      case "session": {
        console.log(JSON.stringify(await client.getSession(), null, 2));
        break;
      }
      case "cases": {
        console.log(JSON.stringify(await client.listCases(), null, 2));
        break;
      }
      case "case": {
        const id = args[1];
        if (!id) {
          console.error("Usage: baa case <id>");
          process.exitCode = 1;
          break;
        }
        console.log(JSON.stringify(await client.getCase(id), null, 2));
        break;
      }
      case "suites": {
        console.log(JSON.stringify(await client.listSuites(), null, 2));
        break;
      }
      case "runs": {
        console.log(JSON.stringify(await client.listRuns(), null, 2));
        break;
      }
      case "run": {
        // baa run case <id>  |  baa run --case <id>
        let targetType: "case" | "suite" | undefined;
        let targetId: string | undefined;
        if (args[1] === "case" || args[1] === "suite") {
          targetType = args[1];
          targetId = args[2];
        } else if (args[1]?.startsWith("--")) {
          console.error("Usage: baa run case <id> | baa run suite <id>");
          process.exitCode = 1;
          break;
        } else {
          targetType = "case";
          targetId = args[1];
        }
        if (!targetType || !targetId) {
          console.error("Usage: baa run case <id> | baa run suite <id>");
          process.exitCode = 1;
          break;
        }
        const created = await client.createRun({
          targetType,
          targetId,
          trigger: "cli",
        });
        console.log(JSON.stringify(created, null, 2));
        // poll job
        for (let i = 0; i < 120; i++) {
          const job = await client.getJob(created.jobId);
          if (
            job.status === "succeeded" ||
            job.status === "failed" ||
            job.status === "aborted"
          ) {
            console.log(JSON.stringify(job, null, 2));
            if (job.runId) {
              console.log(
                JSON.stringify(await client.getRun(String(job.runId)), null, 2),
              );
            }
            if (job.status !== "succeeded") process.exitCode = 1;
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        break;
      }
      case "settings": {
        console.log(JSON.stringify(await client.getSettings(), null, 2));
        break;
      }
      case "help":
      default: {
        console.log(`baa — Business Acceptance Agent CLI

Usage:
  baa health
  baa session
  baa cases
  baa case <id>
  baa suites
  baa runs
  baa run case <id>
  baa run suite <id>
  baa settings
  baa help

Daemon: ${config.baseUrl}
`);
        if (command !== "help") process.exitCode = 1;
      }
    }
  } catch (err) {
    if (err instanceof BaaApiError) {
      console.error(
        `Error${err.code ? ` [${err.code}]` : ""}: ${err.message}`,
      );
      if (err.code === "DAEMON_UNAVAILABLE") {
        console.error(
          `Is the daemon running? Try: pnpm dev:daemon  (expected ${config.baseUrl})`,
        );
      }
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

main();
