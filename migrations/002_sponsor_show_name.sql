-- Migration 002: Optional sponsor name text next to the logo (off by default)
-- Run against remote D1 BEFORE deploying the matching code:
--   npx wrangler d1 execute isc2-tampa-db --remote --file=migrations/002_sponsor_show_name.sql

ALTER TABLE sponsors ADD COLUMN show_name INTEGER NOT NULL DEFAULT 0;
