-- Migration 003: Cost label and registration link for external events
-- Run against remote D1 BEFORE deploying the matching code:
--   npx wrangler d1 execute isc2-tampa-db --remote --file=migrations/003_event_cost_register.sql

ALTER TABLE events ADD COLUMN cost TEXT;
ALTER TABLE events ADD COLUMN register_url TEXT;
