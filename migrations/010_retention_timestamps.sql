-- Preparation only: this migration does not delete any personal data.
ALTER TABLE mentorship_requests ADD COLUMN archived_at TEXT;
ALTER TABLE volunteer_applications ADD COLUMN archived_at TEXT;

-- Existing archives start their retention clock now, not at creation time.
UPDATE mentorship_requests SET archived_at = CURRENT_TIMESTAMP WHERE status = 'archived' AND archived_at IS NULL;
UPDATE volunteer_applications SET archived_at = CURRENT_TIMESTAMP WHERE status = 'archived' AND archived_at IS NULL;
