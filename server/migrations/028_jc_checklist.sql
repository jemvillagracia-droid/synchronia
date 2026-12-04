-- Simple credentials checklist: one row per DBM-CHED Annex A requirement the faculty member has ticked or noted,
-- independent of portfolio claims (for preparing before, or alongside, the detailed tracker).
CREATE TABLE jc_checklist (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  indicator  TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  na         INTEGER NOT NULL DEFAULT 0,   -- not applicable to this faculty member: left out of the progress count
  docs_json  TEXT,                        -- { "<document index>": true }
  note       TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, indicator)
);
