export type CasePriority = "p0" | "p1" | "p2";

export interface CaseRecord {
  id: string;
  slug: string;
  name: string;
  yamlBody: string;
  status: "draft" | "active" | "archived";
  sourceType: "manual" | "paste" | "jira_test_case";
  sourceRef: string | null;
  sourceUrl: string | null;
  schemaVersion: number;
  checksum: string | null;
  /** p0 | p1 | p2 */
  priority: CasePriority;
  /** Card subtitle (one-line intent) */
  summary: string | null;
  /** Workbench group: smoke | layout | theme | business | other | … */
  groupKey: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateCaseInput {
  id: string;
  slug: string;
  name: string;
  yamlBody: string;
  status?: CaseRecord["status"];
  sourceType?: CaseRecord["sourceType"];
  sourceRef?: string | null;
  sourceUrl?: string | null;
  priority?: CasePriority;
  summary?: string | null;
  groupKey?: string | null;
}

export interface UpdateCaseInput {
  name?: string;
  yamlBody?: string;
  status?: CaseRecord["status"];
  sourceType?: CaseRecord["sourceType"];
  sourceRef?: string | null;
  sourceUrl?: string | null;
  checksum?: string | null;
  priority?: CasePriority;
  summary?: string | null;
  groupKey?: string | null;
}

export interface ListCasesQuery {
  status?: CaseRecord["status"];
  q?: string;
  includeDeleted?: boolean;
}

export interface CaseRepo {
  list(query?: ListCasesQuery): Promise<CaseRecord[]>;
  get(id: string): Promise<CaseRecord | null>;
  getBySlug(slug: string): Promise<CaseRecord | null>;
  create(input: CreateCaseInput): Promise<CaseRecord>;
  update(id: string, input: UpdateCaseInput): Promise<CaseRecord>;
  softDelete(id: string): Promise<void>;
}
