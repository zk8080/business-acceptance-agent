-- Case list ops fields for workbench (priority / summary / group)
-- See docs/WORKBENCH-MIDSCENE-CHANGEPLAN.md Phase 4

ALTER TABLE cases ADD COLUMN priority TEXT NOT NULL DEFAULT 'p1';
ALTER TABLE cases ADD COLUMN summary TEXT;
ALTER TABLE cases ADD COLUMN group_key TEXT;
