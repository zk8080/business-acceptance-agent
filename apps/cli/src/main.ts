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
        const health = await client.health();
        console.log(JSON.stringify(health, null, 2));
        break;
      }
      case "session": {
        const session = await client.getSession();
        console.log(JSON.stringify(session, null, 2));
        break;
      }
      case "cases": {
        const cases = await client.listCases();
        console.log(JSON.stringify(cases, null, 2));
        break;
      }
      case "suites": {
        const suites = await client.listSuites();
        console.log(JSON.stringify(suites, null, 2));
        break;
      }
      case "runs": {
        const runs = await client.listRuns();
        console.log(JSON.stringify(runs, null, 2));
        break;
      }
      case "settings": {
        const settings = await client.getSettings();
        console.log(JSON.stringify(settings, null, 2));
        break;
      }
      case "help":
      default: {
        console.log(`baa — Business Acceptance Agent CLI

Usage:
  baa health      Ping daemon
  baa session     Session ready status
  baa cases       List cases
  baa suites      List suites
  baa runs        List runs
  baa settings    Public settings
  baa help

Daemon base URL: ${config.baseUrl}
(set BAA_HOST / BAA_PORT to change)
`);
        if (command !== "help") {
          process.exitCode = 1;
        }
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
