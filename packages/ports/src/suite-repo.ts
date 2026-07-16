export interface SuiteRecord {
  id: string;
  slug: string;
  name: string;
  onCaseFail: "continue" | "stop";
  status: "active" | "archived";
  caseIds: string[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateSuiteInput {
  id: string;
  slug: string;
  name: string;
  onCaseFail?: "continue" | "stop";
  status?: "active" | "archived";
  caseIds?: string[];
}

export interface UpdateSuiteInput {
  name?: string;
  onCaseFail?: "continue" | "stop";
  status?: "active" | "archived";
  caseIds?: string[];
}

export interface SuiteRepo {
  list(): Promise<SuiteRecord[]>;
  get(id: string): Promise<SuiteRecord | null>;
  getBySlug(slug: string): Promise<SuiteRecord | null>;
  create(input: CreateSuiteInput): Promise<SuiteRecord>;
  update(id: string, input: UpdateSuiteInput): Promise<SuiteRecord>;
  setCases(suiteId: string, caseIdsOrdered: string[]): Promise<void>;
  softDelete(id: string): Promise<void>;
}
