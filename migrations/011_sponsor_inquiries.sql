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
