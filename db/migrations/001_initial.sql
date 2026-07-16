-- Business Acceptance Agent — initial schema
-- See docs/DATA.md

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  yaml_body TEXT NOT NULL,
  status TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_ref TEXT,
  source_url TEXT,
  schema_version INTEGER NOT NULL DEFAULT 1,
  checksum TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_source_ref ON cases(source_ref);
CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at);

CREATE TABLE IF NOT EXISTS suites (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  on_case_fail TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS suite_cases (
  suite_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (suite_id, case_id),
  FOREIGN KEY (suite_id) REFERENCES suites(id),
  FOREIGN KEY (case_id) REFERENCES cases(id)
);

CREATE INDEX IF NOT EXISTS idx_suite_cases_order ON suite_cases(suite_id, position);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  result_json TEXT,
  error_code TEXT,
  error_message TEXT,
  run_id TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_type_status ON jobs(type, status);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE,
  trigger TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL,
  on_case_fail TEXT NOT NULL,
  session_meta_json TEXT,
  summary_json TEXT,
  artifacts_path TEXT,
  report_summary_path TEXT,
  report_midscene_path TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (job_id) REFERENCES jobs(id)
);

CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
CREATE INDEX IF NOT EXISTS idx_runs_started_at ON runs(started_at);
CREATE INDEX IF NOT EXISTS idx_runs_target_id ON runs(target_id);

CREATE TABLE IF NOT EXISTS run_cases (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  case_id TEXT,
  case_slug TEXT NOT NULL,
  case_name TEXT NOT NULL,
  case_yaml_snapshot TEXT NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  started_at TEXT,
  finished_at TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id)
);

CREATE INDEX IF NOT EXISTS idx_run_cases_order ON run_cases(run_id, position);

CREATE TABLE IF NOT EXISTS run_steps (
  id TEXT PRIMARY KEY,
  run_case_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  step_type TEXT NOT NULL,
  step_payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  evidence_path TEXT,
  duration_ms INTEGER,
  started_at TEXT,
  finished_at TEXT,
  FOREIGN KEY (run_case_id) REFERENCES run_cases(id)
);

CREATE INDEX IF NOT EXISTS idx_run_steps_order ON run_steps(run_case_id, position);
