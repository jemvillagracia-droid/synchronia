-- The user's own training-hours target, and the month their training year starts (8 = August, a school year).
ALTER TABLE user_profiles ADD COLUMN training_target REAL NOT NULL DEFAULT 40;
ALTER TABLE user_profiles ADD COLUMN training_year_start INTEGER NOT NULL DEFAULT 1;
