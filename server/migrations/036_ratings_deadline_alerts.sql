-- Credentials Tracker, KRA I: Student (SET) and Supervisor (SEF) evaluation ratings per semester, on the 100-point scale.
-- Their averages give the points of I.A.1 and I.A.2.
CREATE TABLE jc_ratings (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  academic_year TEXT NOT NULL,               -- "2025-2026"
  semester      INTEGER NOT NULL CHECK (semester IN (1, 2, 3)),  -- 3 = summer / midyear
  set_rating    REAL CHECK (set_rating > 0 AND set_rating <= 100),
  sef_rating    REAL CHECK (sef_rating > 0 AND sef_rating <= 100),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (user_id, academic_year, semester)
);
-- Windows alerts for deadlines: each one is shown once per stage (7 days, 1 day, the day itself). A changed due date
-- starts again, because the date is part of the key.
CREATE TABLE deadline_alerts (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item     TEXT NOT NULL,                    -- "tasks:12"
  due      TEXT NOT NULL,
  stage    INTEGER NOT NULL,
  shown_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, item, due, stage)
);
ALTER TABLE user_profiles ADD COLUMN notify_deadlines INTEGER NOT NULL DEFAULT 1;
