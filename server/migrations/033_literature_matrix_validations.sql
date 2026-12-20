-- Literature matrix: sample, design and measures for each source, plus the user's own matrix fields (custom_json
-- holds their values; research_settings.matrix_json holds which fields are shown and in what order).
ALTER TABLE literature ADD COLUMN sample TEXT;
ALTER TABLE literature ADD COLUMN design TEXT;
ALTER TABLE literature ADD COLUMN measures TEXT;
ALTER TABLE literature ADD COLUMN custom_json TEXT;
ALTER TABLE research_settings ADD COLUMN matrix_json TEXT;

-- Instrument validation register: every instrument the user validated, filed by year. Results are recorded as
-- reported; SYNCHRONIA does not compute statistics.
CREATE TABLE instrument_validations (
  id                 INTEGER PRIMARY KEY,
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year               INTEGER NOT NULL,
  instrument         TEXT NOT NULL,
  acronym            TEXT,
  developer          TEXT,
  construct          TEXT,
  language           TEXT,
  items_count        INTEGER,
  response_format    TEXT,
  validation_types   TEXT,
  role               TEXT CHECK (role IS NULL OR role IN ('lead_psychometrician','co_validator','expert_validator','statistician','translator','adviser','other')),
  requested_by       TEXT,
  project_id         INTEGER REFERENCES research_projects(id) ON DELETE SET NULL,
  instrument_id      INTEGER REFERENCES research_instruments(id) ON DELETE SET NULL,
  sample_size        INTEGER,
  population         TEXT,
  methods            TEXT,
  reliability        TEXT,
  validity_evidence  TEXT,
  outcome            TEXT,
  status             TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('planned','ongoing','completed','discontinued')),
  start_date         TEXT,
  end_date           TEXT,
  output             TEXT,
  notes              TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at         TEXT
);
CREATE INDEX ix_validations_user_year ON instrument_validations(user_id, deleted_at, year);
