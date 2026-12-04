ALTER TABLE dashboard_settings
  ADD COLUMN cctv_meeting_cases_visible BOOLEAN NOT NULL DEFAULT TRUE;

-- Cases used to follow the CCTV Meeting toggle, so keep what each dashboard shows today.
UPDATE dashboard_settings SET cctv_meeting_cases_visible = cctv_meeting_visible;
