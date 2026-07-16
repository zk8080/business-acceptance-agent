import type {
  CaseRepo,
  JobRepo,
  RunRepo,
  SettingsRepo,
  SuiteRepo,
} from "@baa/ports";
import type { SqliteDb } from "./db.js";
import { createSqliteCaseRepo } from "./sqlite/case-repo.js";
import { createSqliteJobRepo } from "./sqlite/job-repo.js";
import { createSqliteRunRepo } from "./sqlite/run-repo.js";
import { createSqliteSettingsRepo } from "./sqlite/settings-repo.js";
import { createSqliteSuiteRepo } from "./sqlite/suite-repo.js";

export interface AppRepos {
  settings: SettingsRepo;
  cases: CaseRepo;
  suites: SuiteRepo;
  jobs: JobRepo;
  runs: RunRepo;
}

export function createRepos(db: SqliteDb): AppRepos {
  return {
    settings: createSqliteSettingsRepo(db),
    cases: createSqliteCaseRepo(db),
    suites: createSqliteSuiteRepo(db),
    jobs: createSqliteJobRepo(db),
    runs: createSqliteRunRepo(db),
  };
}
