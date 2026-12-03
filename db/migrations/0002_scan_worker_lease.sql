ALTER TABLE site_scans ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz;
CREATE INDEX IF NOT EXISTS site_scans_running_lease_idx ON site_scans (lease_expires_at) WHERE status = 'running';
