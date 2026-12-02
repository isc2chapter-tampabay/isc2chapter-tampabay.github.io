-- Migration 005: Members-only flag and food note on events, optional speaker title on talks
ALTER TABLE events ADD COLUMN members_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN food TEXT;
ALTER TABLE presentations ADD COLUMN speaker_role TEXT;
