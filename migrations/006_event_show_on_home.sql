-- Migration 006: Let a community event opt in to the home page (off by default)
ALTER TABLE events ADD COLUMN show_on_home INTEGER NOT NULL DEFAULT 0;
