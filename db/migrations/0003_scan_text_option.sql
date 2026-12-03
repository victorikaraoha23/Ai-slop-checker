ALTER TABLE site_scans ADD COLUMN IF NOT EXISTS include_text boolean NOT NULL DEFAULT true;
