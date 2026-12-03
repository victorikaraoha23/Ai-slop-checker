CREATE TABLE IF NOT EXISTS site_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_url text NOT NULL,
  host text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed')),
  stage text NOT NULL DEFAULT 'queued',
  discovered integer NOT NULL DEFAULT 0 CHECK (discovered >= 0),
  scanned integer NOT NULL DEFAULT 0 CHECK (scanned >= 0),
  failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  skipped integer NOT NULL DEFAULT 0 CHECK (skipped >= 0),
  coverage smallint NOT NULL DEFAULT 0 CHECK (coverage BETWEEN 0 AND 100),
  crawl_complete boolean NOT NULL DEFAULT false,
  robots_status text CHECK (robots_status IS NULL OR robots_status IN ('found','missing','unavailable')),
  error_message text,
  report jsonb,
  qstash_message_id text,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days')
);
CREATE INDEX IF NOT EXISTS site_scans_status_created_idx ON site_scans (status, created_at);
CREATE INDEX IF NOT EXISTS site_scans_host_created_idx ON site_scans (host, created_at DESC);
CREATE INDEX IF NOT EXISTS site_scans_expires_idx ON site_scans (expires_at);
CREATE TABLE IF NOT EXISTS site_scan_pages (
  scan_id uuid NOT NULL REFERENCES site_scans(id) ON DELETE CASCADE,
  page_url text NOT NULL,
  depth smallint NOT NULL CHECK (depth >= 0),
  status text NOT NULL CHECK (status IN ('scanned','failed','skipped')),
  title text,
  error text,
  links_found integer NOT NULL DEFAULT 0 CHECK (links_found >= 0),
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  good_marks jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scan_id, page_url)
);
CREATE INDEX IF NOT EXISTS site_scan_pages_scan_status_idx ON site_scan_pages (scan_id, status);
CREATE TABLE IF NOT EXISTS site_scan_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scan_id uuid NOT NULL REFERENCES site_scans(id) ON DELETE CASCADE,
  stage text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS site_scan_events_scan_created_idx ON site_scan_events (scan_id, created_at);
