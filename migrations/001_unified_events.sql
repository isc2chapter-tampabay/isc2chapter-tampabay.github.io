-- Migration 001: Unified events, speakers/resources, sponsors, updates, RSVPs, CFP, and Mentorship
-- Run against remote D1 with:
--   npx wrangler d1 execute isc2-tampa-db --remote --file=migrations/001_unified_events.sql

-- 1. Enrich events with CPE credits, parking/venue notes, built-in RSVP toggle, and sister-group hosting info
ALTER TABLE events ADD COLUMN cpe_credits TEXT;
ALTER TABLE events ADD COLUMN parking_info TEXT;
ALTER TABLE events ADD COLUMN rsvp_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN is_external INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN host_org TEXT;

-- 2. Link presentations to events
ALTER TABLE presentations ADD COLUMN event_id TEXT REFERENCES events(id) ON DELETE SET NULL;
ALTER TABLE presentations ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_presentations_event_id ON presentations(event_id);

-- Backfill existing presentations whose date matches an event date (when unambiguous)
UPDATE presentations
SET event_id = (
  SELECT e.id FROM events e WHERE e.date = presentations.date LIMIT 1
)
WHERE event_id IS NULL
  AND (SELECT COUNT(*) FROM events e WHERE e.date = presentations.date) = 1;

-- 3. Sponsors library
CREATE TABLE IF NOT EXISTS sponsors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo TEXT,
  summary TEXT,
  url TEXT,
  is_annual INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 4. Event <-> Sponsor join table
CREATE TABLE IF NOT EXISTS event_sponsors (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sponsor_id TEXT NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, sponsor_id)
);

CREATE INDEX IF NOT EXISTS idx_event_sponsors_event_id ON event_sponsors(event_id);

-- 5. General updates & critical announcements
CREATE TABLE IF NOT EXISTS updates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT,
  date TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'general' CHECK (level IN ('general', 'critical')),
  link_url TEXT,
  link_text TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_updates_date ON updates(date DESC);

-- 6. Built-in Event RSVPs
CREATE TABLE IF NOT EXISTS rsvps (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  is_member INTEGER NOT NULL DEFAULT 0,
  isc2_id TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (event_id, email)
);

CREATE INDEX IF NOT EXISTS idx_rsvps_event_id ON rsvps(event_id);

-- 7. Mentorship requests
CREATE TABLE IF NOT EXISTS mentorship_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  linkedin TEXT,
  role TEXT NOT NULL CHECK (role IN ('mentor', 'mentee', 'both')),
  focus_areas TEXT,
  bio TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'matched', 'archived')),
  created_at TEXT DEFAULT (datetime('now'))
);

-- 9. Volunteer Openings / Positions
CREATE TABLE IF NOT EXISTS volunteer_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'board', 'event', 'committee')),
  description TEXT,
  commitment TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'paused')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Seed initial chapter volunteer roles (idempotent)
INSERT OR IGNORE INTO volunteer_roles (id, name, category, description, commitment, status, sort_order) VALUES
  ('role-event-coord', 'Event Coordination', 'event', 'Help plan and run quarterly chapter meetings, the annual holiday party, and BSides Tampa. Includes venue coordination, speaker logistics, and day-of support.', '5-10 hrs/quarter', 'open', 1),
  ('role-marketing', 'Marketing & Social Media', 'committee', 'Manage the chapter''s LinkedIn presence, create event promotional graphics, and help grow community engagement online.', '2-4 hrs/month', 'open', 2),
  ('role-speaker-outreach', 'Speaker Outreach', 'committee', 'Recruit speakers for chapter meetings and BSides Tampa. Review talk proposals and coordinate with presenters on topics and logistics.', '3-5 hrs/quarter', 'open', 3),
  ('role-tech-web', 'Technology & Web', 'committee', 'Maintain the chapter website, manage membership systems, and support technical infrastructure for events and communications.', '2-4 hrs/month', 'open', 4),
  ('role-education', 'Education & Training', 'committee', 'Develop and deliver member-led classes, bootcamps, and study groups covering topics like CISSP prep, cloud security, and penetration testing.', '5-8 hrs/quarter', 'open', 5);

-- 10. Volunteer Applications
CREATE TABLE IF NOT EXISTS volunteer_applications (
  id TEXT PRIMARY KEY,
  role_id TEXT REFERENCES volunteer_roles(id) ON DELETE SET NULL,
  role_name TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  linkedin TEXT,
  availability TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'accepted', 'archived')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_volunteer_apps_role_id ON volunteer_applications(role_id);
