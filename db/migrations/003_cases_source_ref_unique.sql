-- Partial unique: one active case per (source_type, source_ref)
-- Soft-deleted rows may share the same source_ref (revive picks latest deleted_at).
CREATE UNIQUE INDEX IF NOT EXISTS idx_cases_source_type_ref_active
  ON cases(source_type, source_ref)
  WHERE source_ref IS NOT NULL AND deleted_at IS NULL;
