-- Credentials Tracker cycles (DBM-CHED JC No. 3 reclassification runs in cycles). Saving a cycle keeps a complete,
-- read-only copy of the tracker as it stood (checklist ticks, documents, notes and claimed records with points);
-- the faculty member then chooses what to reset for the next cycle. Portfolio records themselves are never touched.
CREATE TABLE jc_cycles (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  started_at    TEXT,
  closed_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  summary_json  TEXT NOT NULL,
  snapshot_json TEXT NOT NULL
);
CREATE INDEX idx_jc_cycles_user ON jc_cycles(user_id, closed_at);
-- The cycle in progress: its name and when it began.
CREATE TABLE jc_cycle_current (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  started_at TEXT
);
