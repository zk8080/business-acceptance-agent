export type JobType = "execute" | "generate";
export type JobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "aborted"
  | "rejected";

export interface JobRecord {
  id: string;
  type: JobType;
  status: JobStatus;
  payloadJson: string;
  resultJson: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  runId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CreateJobInput {
  id: string;
  type: JobType;
  payloadJson: string;
  status?: JobStatus;
}

export interface JobRepo {
  create(input: CreateJobInput): Promise<JobRecord>;
  get(id: string): Promise<JobRecord | null>;
  list(limit?: number): Promise<JobRecord[]>;
  findActiveExecute(): Promise<JobRecord | null>;
  transition(
    id: string,
    from: JobStatus | JobStatus[],
    to: JobStatus,
    fields?: Partial<
      Pick<
        JobRecord,
        "resultJson" | "errorCode" | "errorMessage" | "runId" | "startedAt" | "finishedAt"
      >
    >,
  ): Promise<JobRecord | null>;
}
