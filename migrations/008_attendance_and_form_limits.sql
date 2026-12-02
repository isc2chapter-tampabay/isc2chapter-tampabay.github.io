ALTER TABLE rsvps ADD COLUMN attended INTEGER NOT NULL DEFAULT 0 CHECK (attended IN (0, 1));
ALTER TABLE rsvps ADD COLUMN attended_at TEXT;

CREATE TABLE form_rate_limits (
  id TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_form_rate_limits_expiry ON form_rate_limits(expires_at);
