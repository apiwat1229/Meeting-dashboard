ALTER TABLE projects
  ADD COLUMN priority VARCHAR(10),
  ADD COLUMN overall_end_date DATE;

ALTER TABLE projects
  ADD CONSTRAINT projects_priority_value CHECK (priority IS NULL OR priority IN ('HIGH', 'MEDIUM', 'LOW'));
