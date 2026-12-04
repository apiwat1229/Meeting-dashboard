CREATE TABLE dashboard_announcements (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  topic VARCHAR(180) NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  responsible VARCHAR(120) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX dashboard_announcements_department_idx
  ON dashboard_announcements (department_id, id);
