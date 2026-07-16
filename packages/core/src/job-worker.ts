import type { JobRepo } from "@baa/ports";
import type { ExecutePipelineDeps } from "./execute-pipeline.js";
import { runExecuteJob } from "./execute-pipeline.js";

export interface JobWorker {
  /** Signal that a new job may be available */
  kick(): void;
  start(): void;
  stop(): void;
}

/**
 * In-process worker: processes execute jobs one at a time.
 */
export function createJobWorker(
  jobs: JobRepo,
  pipelineDeps: ExecutePipelineDeps,
): JobWorker {
  let running = false;
  let stopped = true;
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function loop(): Promise<void> {
    if (stopped || running) return;
    running = true;
    try {
      while (!stopped) {
        const job = await jobs.findActiveExecute();
        if (!job || job.status !== "queued") {
          break;
        }
        try {
          await runExecuteJob(pipelineDeps, job.id);
        } catch (err) {
          console.error("[baa] execute job failed", job.id, err);
          const message = err instanceof Error ? err.message : String(err);
          await jobs.transition(job.id, ["queued", "running"], "failed", {
            errorCode: "INTERNAL",
            errorMessage: message,
            finishedAt: new Date().toISOString(),
          });
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    kick() {
      if (stopped) return;
      void loop();
    },
    start() {
      stopped = false;
      void loop();
      // light poll in case kick is missed
      timer = setInterval(() => {
        void loop();
      }, 2_000);
      if (typeof timer === "object" && "unref" in timer) {
        timer.unref();
      }
    },
    stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
