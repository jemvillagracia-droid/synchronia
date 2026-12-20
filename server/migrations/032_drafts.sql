-- Drafts: unsaved text in open forms, written as it is typed so a crash, forced quit or power cut never loses it.
-- A draft is removed when its form is saved or the person discards it. Secret fields are never stored here.
CREATE TABLE drafts (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,              -- 'record:trainings:12', 'record:trainings:new', 'gestalt'
  label      TEXT NOT NULL,
  type       TEXT,
  record_id  INTEGER,
  data_json  TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, key)
);
