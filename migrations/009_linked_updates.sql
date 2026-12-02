-- New automatic announcements follow their event's visibility and deletion.
-- Historical announcements have no reliable event identifier and need manual review.
ALTER TABLE updates ADD COLUMN event_id TEXT REFERENCES events(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_updates_event_id ON updates(event_id);
