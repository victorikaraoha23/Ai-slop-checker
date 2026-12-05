-- Fence worker writes so an expired/retried worker cannot overwrite a newer claim.
ALTER TABLE site_scans ADD COLUMN IF NOT EXISTS lease_token uuid;
