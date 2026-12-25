CREATE TABLE csr_monthly_metrics (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  month DATE NOT NULL,
  label VARCHAR(80) NOT NULL,
  value INTEGER NOT NULL,
  target INTEGER,
  unit VARCHAR(20) NOT NULL DEFAULT '',
  note VARCHAR(160) NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT csr_monthly_metrics_month_start CHECK (EXTRACT(DAY FROM month) = 1),
  CONSTRAINT csr_monthly_metrics_values CHECK (value >= 0 AND (target IS NULL OR target > 0))
);
CREATE INDEX csr_monthly_metrics_month_idx ON csr_monthly_metrics (department_id, month, sort_order, id);

CREATE TABLE csr_events (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE,
  title VARCHAR(180) NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT csr_events_date_order CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX csr_events_date_idx ON csr_events (department_id, start_date, id);

CREATE TABLE csr_follow_ups (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  responsible VARCHAR(120) NOT NULL DEFAULT '',
  is_safety BOOLEAN NOT NULL DEFAULT FALSE,
  raised_date DATE NOT NULL,
  due_date DATE,
  closed_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT csr_follow_ups_close_order CHECK (closed_date IS NULL OR closed_date >= raised_date)
);
CREATE INDEX csr_follow_ups_raised_idx ON csr_follow_ups (department_id, raised_date, id);

-- Dates are not unique: the team may walk the area twice in one day.
CREATE TABLE csr_patrols (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  patrol_date DATE NOT NULL,
  note VARCHAR(240) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX csr_patrols_date_idx ON csr_patrols (department_id, patrol_date, id);

CREATE TABLE csr_patrol_findings (
  id SERIAL PRIMARY KEY,
  patrol_id INTEGER NOT NULL REFERENCES csr_patrols(id) ON DELETE CASCADE,
  area VARCHAR(20) NOT NULL,
  category VARCHAR(20) NOT NULL,
  detail VARCHAR(500) NOT NULL,
  action VARCHAR(500) NOT NULL DEFAULT '',
  CONSTRAINT csr_patrol_findings_area CHECK (area IN ('ZONE_1', 'ZONE_2', 'ZONE_3', 'ZONE_4', 'RECYCLING', 'SLUDGE', 'STAFF')),
  CONSTRAINT csr_patrol_findings_category CHECK (category IN ('WASTE', 'SHARPS', 'ELECTRICAL', 'STRUCTURE', 'TAPS', 'CHEMICALS', 'OTHER'))
);
CREATE INDEX csr_patrol_findings_patrol_idx ON csr_patrol_findings (patrol_id, id);

CREATE TABLE csr_animal_sightings (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  sighting_date DATE NOT NULL,
  animal VARCHAR(10) NOT NULL DEFAULT 'DOG',
  count INTEGER NOT NULL,
  location VARCHAR(120) NOT NULL DEFAULT '',
  note VARCHAR(500) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT csr_animal_sightings_animal CHECK (animal IN ('DOG', 'CAT')),
  CONSTRAINT csr_animal_sightings_count CHECK (count > 0)
);
CREATE INDEX csr_animal_sightings_date_idx ON csr_animal_sightings (department_id, sighting_date, id);

CREATE TABLE csr_grounds_jobs (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  job_date DATE NOT NULL,
  job VARCHAR(20) NOT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT csr_grounds_jobs_job CHECK (job IN ('POND_WATER', 'POND_GRASS', 'SEDIMENT', 'DEAD_FISH', 'WEED_KILLER', 'WASTE', 'OTHER'))
);
CREATE INDEX csr_grounds_jobs_date_idx ON csr_grounds_jobs (department_id, job_date, id);

ALTER TABLE media_attachments
  ADD COLUMN csr_event_id INTEGER REFERENCES csr_events(id) ON DELETE CASCADE;
ALTER TABLE media_attachments DROP CONSTRAINT media_attachments_single_owner;
ALTER TABLE media_attachments ADD CONSTRAINT media_attachments_single_owner
  CHECK (num_nonnulls(issue_id, activity_id, network_service_id, dashboard_settings_id, cctv_meeting_case_id, csr_event_id) = 1);
CREATE INDEX media_attachments_csr_event_id_idx ON media_attachments (csr_event_id, id);
