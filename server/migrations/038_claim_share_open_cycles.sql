-- Work done with others: the percentage share agreed in the Certificate of Contribution (Annexes C and D).
ALTER TABLE jc_claims ADD COLUMN share REAL NOT NULL DEFAULT 100 CHECK (share > 0 AND share <= 100);
-- Two evaluation periods can be open together (one being applied for, the next being prepared). The tracker's own
-- tables always hold the cycle on screen; the other open cycles wait here, complete, until they are switched to.
CREATE TABLE jc_open_cycles (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  started_at TEXT,
  data_json  TEXT NOT NULL,      -- { "jc_claims": [rows], "jc_checklist": [rows], "jc_ratings": [rows] }
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_jc_open_cycles_user ON jc_open_cycles(user_id);
