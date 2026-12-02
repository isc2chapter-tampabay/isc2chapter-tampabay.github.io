-- Events table
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  end_date TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  location TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('chapter', 'community', 'holiday')),
  description TEXT,
  url TEXT,
  image TEXT,
  cpe_credits TEXT,
  parking_info TEXT,
  rsvp_enabled INTEGER NOT NULL DEFAULT 1,
  is_external INTEGER NOT NULL DEFAULT 0,
  host_org TEXT,
  cost TEXT,
  register_url TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  members_only INTEGER NOT NULL DEFAULT 0,
  show_on_home INTEGER NOT NULL DEFAULT 0,
  food TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Presentations / Speakers / Resources table
CREATE TABLE IF NOT EXISTS presentations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  speaker TEXT NOT NULL DEFAULT '',
  speaker_role TEXT,
  linkedin TEXT,
  date TEXT NOT NULL,
  event TEXT NOT NULL,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  slides TEXT,
  video TEXT,
  image TEXT,
  tags TEXT DEFAULT '[]',
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_presentations_event_id ON presentations(event_id);

-- Sponsors library
CREATE TABLE IF NOT EXISTS sponsors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo TEXT,
  summary TEXT,
  url TEXT,
  is_annual INTEGER NOT NULL DEFAULT 0,
  show_name INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Event <-> Sponsor associations
CREATE TABLE IF NOT EXISTS event_sponsors (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sponsor_id TEXT NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, sponsor_id)
);

CREATE INDEX IF NOT EXISTS idx_event_sponsors_event_id ON event_sponsors(event_id);

-- General updates & critical announcements
CREATE TABLE IF NOT EXISTS updates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT,
  event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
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
CREATE INDEX IF NOT EXISTS idx_updates_event_id ON updates(event_id);

-- Built-in Event RSVPs (with optional ISC2 Member ID for CPE reporting)
CREATE TABLE IF NOT EXISTS rsvps (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  is_member INTEGER NOT NULL DEFAULT 0,
  isc2_id TEXT,
  notes TEXT,
  attended INTEGER NOT NULL DEFAULT 0 CHECK (attended IN (0, 1)),
  attended_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (event_id, email)
);

CREATE INDEX IF NOT EXISTS idx_rsvps_event_id ON rsvps(event_id);

CREATE TABLE IF NOT EXISTS form_rate_limits (
  id TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_form_rate_limits_expiry ON form_rate_limits(expires_at);

-- Mentorship Program Requests
-- Sponsorship interest submitted from the /sponsorship/ page
CREATE TABLE IF NOT EXISTS sponsor_inquiries (
  id TEXT PRIMARY KEY,
  company TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  tier TEXT NOT NULL CHECK (tier IN ('sustaining', 'supporter', 'not_sure')),
  message TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'archived')),
  archived_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mentorship_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  linkedin TEXT,
  role TEXT NOT NULL CHECK (role IN ('mentor', 'mentee', 'both')),
  focus_areas TEXT,
  bio TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'matched', 'archived')),
  archived_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Volunteer Openings / Positions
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

-- Volunteer Applications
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
  archived_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_volunteer_apps_role_id ON volunteer_applications(role_id);
