CREATE TABLE IF NOT EXISTS calendar_link (id INTEGER PRIMARY KEY CHECK (id=1), credential TEXT, issue TEXT, synced INTEGER, snapshot TEXT, lease TEXT, until_ms INTEGER DEFAULT 0);
INSERT OR IGNORE INTO calendar_link (id) VALUES (1);
CREATE TABLE IF NOT EXISTS calendar_pending (state TEXT PRIMARY KEY, session TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calendar_targets (account TEXT PRIMARY KEY, target TEXT NOT NULL, marker TEXT NOT NULL);
