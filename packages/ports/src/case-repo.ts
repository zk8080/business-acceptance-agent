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
  /** Authoring source YAML. Not the runtime truth (that is yamlBody). */
  sourceYamlBody: string | null;
  /** Original paste / 大白话. Independent of sourceYamlBody. */
  sourcePlainText: string | null;
  /** sha256 hex of canonicalizeFormBody(source). */
  sourceFingerprint: string | null;
  /** sourceFingerprint at last accepted compile; null = uncompiled / reset. */
  compiledFromFingerprint: string | null;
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
  sourceYamlBody?: string | null;
  sourcePlainText?: string | null;
  sourceFingerprint?: string | null;
  compiledFromFingerprint?: string | null;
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
  /** undefined = leave; null = clear */
  sourceYamlBody?: string | null;
  sourcePlainText?: string | null;
  sourceFingerprint?: string | null;
  compiledFromFingerprint?: string | null;
}

export interface ListCasesQuery {
  status?: CaseRecord["status"];
  q?: string;
  includeDeleted?: boolean;
}

export interface GetBySourceRefOptions {
  /** default false — only active (deleted_at IS NULL) rows */
  includeDeleted?: boolean;
}

export interface CaseRepo {
  list(query?: ListCasesQuery): Promise<CaseRecord[]>;
  get(id: string): Promise<CaseRecord | null>;
  getBySlug(slug: string): Promise<CaseRecord | null>;
  /**
   * Lookup by source identity. Default: active only.
   * With includeDeleted: prefer active; else latest soft-deleted by deleted_at DESC.
   */
  getBySourceRef(
    sourceType: CaseRecord["sourceType"],
    sourceRef: string,
    opts?: GetBySourceRefOptions,
  ): Promise<CaseRecord | null>;
  /**
   * Clear deleted_at. If already active, returns current row.
   * Throws if id missing.
   */
  restore(id: string): Promise<CaseRecord>;
  create(input: CreateCaseInput): Promise<CaseRecord>;
  update(id: string, input: UpdateCaseInput): Promise<CaseRecord>;
  softDelete(id: string): Promise<void>;
}
