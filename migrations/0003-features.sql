-- External AI tools (MCP). Only a SHA-256 hash of each access token is stored.
CREATE TABLE IF NOT EXISTS mcp_tokens (hash TEXT PRIMARY KEY, label TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER);
-- Latest AI interview analysis per job. Removed together with the job.
CREATE TABLE IF NOT EXISTS analyses (job TEXT PRIMARY KEY, data TEXT NOT NULL, fingerprint TEXT NOT NULL, generated INTEGER NOT NULL);
-- Answer recordings kept with a saved mock interview. Objects live in R2 under `key`.
CREATE TABLE IF NOT EXISTS interview_clips (record TEXT NOT NULL, turn INTEGER NOT NULL, key TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, seconds INTEGER, PRIMARY KEY (record, turn));
-- Google Calendar: automatic sync (time zone set = enabled) and the calendars to read.
ALTER TABLE calendar_link ADD COLUMN auto_zone TEXT;
ALTER TABLE calendar_link ADD COLUMN sources TEXT;
ALTER TABLE calendar_link ADD COLUMN auto_issue TEXT;
