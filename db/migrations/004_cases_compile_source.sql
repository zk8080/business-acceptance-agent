-- Two-layer case body for authoring-time compile (source vs execution).
-- yaml_body remains the execution / export / workbench truth.
-- See docs/CASE-STEP-COMPILE.design.md

ALTER TABLE cases ADD COLUMN source_yaml_body TEXT;
ALTER TABLE cases ADD COLUMN source_fingerprint TEXT;
ALTER TABLE cases ADD COLUMN compiled_from_fingerprint TEXT;
