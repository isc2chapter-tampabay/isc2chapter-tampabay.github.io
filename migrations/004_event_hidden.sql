-- Migration 004: Hidden (draft) events, visible only in /admin
-- Run against remote D1 BEFORE deploying the matching code:
--   npx wrangler d1 execute isc2-tampa-db --remote --file=migrations/004_event_hidden.sql

ALTER TABLE events ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
