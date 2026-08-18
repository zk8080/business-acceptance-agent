/**
 * In-process pause gate for the single execute job.
 * Job stays `running` (still busy); the worker parks between steps.
 */
export interface RunControl {
  pause(jobId: string): void;
  resume(jobId: string): void;
  isPaused(jobId: string): boolean;
  clear(jobId: string): void;
  waitIfPaused(jobId: string): Promise<void>;
}

export function createRunControl(pollMs = 200): RunControl {
  const paused = new Set<string>();
  return {
    pause(jobId) {
      paused.add(jobId);
    },
    resume(jobId) {
      paused.delete(jobId);
    },
    isPaused(jobId) {
      return paused.has(jobId);
    },
    clear(jobId) {
      paused.delete(jobId);
    },
    async waitIfPaused(jobId) {
      while (paused.has(jobId)) {
        await new Promise((r) => setTimeout(r, pollMs));
      }
    },
  };
}
