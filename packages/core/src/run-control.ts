import { ExecuteAborted } from "@baa/schema";

export { ExecuteAborted, isExecuteAborted } from "@baa/schema";

/**
 * In-process pause / abort gate for the single execute job.
 * Pause: job stays `running`; worker parks between steps.
 * Abort: still waits for the current step, then job/run become `aborted`.
 */

export interface RunControl {
  pause(jobId: string): void;
  resume(jobId: string): void;
  abort(jobId: string): void;
  isPaused(jobId: string): boolean;
  isAborted(jobId: string): boolean;
  clear(jobId: string): void;
  waitIfPaused(jobId: string): Promise<void>;
}

export function createRunControl(pollMs = 200): RunControl {
  const paused = new Set<string>();
  const aborted = new Set<string>();
  return {
    pause(jobId) {
      if (aborted.has(jobId)) return;
      paused.add(jobId);
    },
    resume(jobId) {
      paused.delete(jobId);
    },
    abort(jobId) {
      aborted.add(jobId);
      paused.delete(jobId);
    },
    isPaused(jobId) {
      return paused.has(jobId);
    },
    isAborted(jobId) {
      return aborted.has(jobId);
    },
    clear(jobId) {
      paused.delete(jobId);
      aborted.delete(jobId);
    },
    async waitIfPaused(jobId) {
      while (true) {
        if (aborted.has(jobId)) {
          throw new ExecuteAborted();
        }
        if (!paused.has(jobId)) return;
        await new Promise((r) => setTimeout(r, pollMs));
      }
    },
  };
}
