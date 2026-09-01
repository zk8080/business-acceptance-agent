export interface RunRecord {
  id: string;
  jobId: string;
  trigger: "web" | "cli" | "api";
  targetType: "suite" | "case";
  targetId: string;
  targetSnapshotJson: string;
  status: "running" | "passed" | "failed" | "aborted" | "error";
  onCaseFail: "continue" | "stop";
  sessionMetaJson: string | null;
  summaryJson: string | null;
  artifactsPath: string | null;
  reportSummaryPath: string | null;
  reportMidscenePath: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
}

export interface RunCaseRecord {
  id: string;
  runId: string;
  caseId: string | null;
  caseSlug: string;
  caseName: string;
  caseYamlSnapshot: string;
  position: number;
  status: "pending" | "running" | "passed" | "failed" | "skipped" | "aborted";
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunStepRecord {
  id: string;
  runCaseId: string;
  position: number;
  stepType: string;
  stepPayloadJson: string;
  status: "pending" | "running" | "passed" | "failed" | "skipped" | "aborted";
  errorMessage: string | null;
  evidencePath: string | null;
  durationMs: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CreateRunInput {
  id: string;
  jobId: string;
  trigger: RunRecord["trigger"];
  targetType: RunRecord["targetType"];
  targetId: string;
  targetSnapshotJson: string;
  onCaseFail: "continue" | "stop";
  sessionMetaJson?: string | null;
  artifactsPath?: string | null;
}

export interface RunRepo {
  create(input: CreateRunInput): Promise<RunRecord>;
  get(id: string): Promise<RunRecord | null>;
  list(opts?: {
    limit?: number;
    status?: RunRecord["status"];
    targetId?: string;
  }): Promise<RunRecord[]>;
  update(
    id: string,
    fields: Partial<
      Pick<
        RunRecord,
        | "status"
        | "sessionMetaJson"
        | "summaryJson"
        | "artifactsPath"
        | "reportSummaryPath"
        | "reportMidscenePath"
        | "finishedAt"
      >
    >,
  ): Promise<RunRecord>;
  createRunCase(
    input: Omit<RunCaseRecord, "errorMessage" | "startedAt" | "finishedAt"> & {
      errorMessage?: string | null;
      startedAt?: string | null;
      finishedAt?: string | null;
    },
  ): Promise<RunCaseRecord>;
  updateRunCase(
    id: string,
    fields: Partial<
      Pick<RunCaseRecord, "status" | "errorMessage" | "startedAt" | "finishedAt">
    >,
  ): Promise<RunCaseRecord>;
  listRunCases(runId: string): Promise<RunCaseRecord[]>;
  createRunStep(
    input: Omit<
      RunStepRecord,
      "errorMessage" | "evidencePath" | "durationMs" | "startedAt" | "finishedAt"
    > & {
      errorMessage?: string | null;
      evidencePath?: string | null;
      durationMs?: number | null;
      startedAt?: string | null;
      finishedAt?: string | null;
    },
  ): Promise<RunStepRecord>;
  updateRunStep(
    id: string,
    fields: Partial<
      Pick<
        RunStepRecord,
        | "status"
        | "errorMessage"
        | "evidencePath"
        | "durationMs"
        | "startedAt"
        | "finishedAt"
        | "stepPayloadJson"
      >
    >,
  ): Promise<RunStepRecord>;
  listRunSteps(runCaseId: string): Promise<RunStepRecord[]>;
  /**
   * Recent statuses for a case across runs (newest first).
   * Used for workbench sparkline history.
   */
  listCaseHistory(
    caseId: string,
    limit?: number,
  ): Promise<{ status: string; runId: string; startedAt: string }[]>;
  abortRunning(reason: string): Promise<number>;
  /** One run: running case/step → aborted, pending case → skipped. Does not touch jobs. */
  abortRun(runId: string, reason: string): Promise<void>;
}
