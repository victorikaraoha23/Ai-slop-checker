-- Fence worker writes so an expired/retried worker cannot overwrite a newer claim.
ALTER TABLE site_scans ADD COLUMN IF NOT EXISTS lease_token uuid;
CREATE INDEX IF NOT EXISTS site_scans_lease_token_idx
  ON site_scans (id, lease_token)
  WHERE status = 'running';
