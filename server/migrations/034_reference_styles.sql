-- Reference styles: the extra details some styles need (edition, editors of a chapter, place of publication, the
-- date a web page was accessed), a reference saved by hand for any style (saved_refs_json: { style: text }), and the
-- style the user prefers for lists and exports.
ALTER TABLE literature ADD COLUMN edition TEXT;
ALTER TABLE literature ADD COLUMN editors TEXT;
ALTER TABLE literature ADD COLUMN place TEXT;
ALTER TABLE literature ADD COLUMN accessed TEXT;
ALTER TABLE literature ADD COLUMN saved_refs_json TEXT;
ALTER TABLE research_settings ADD COLUMN cite_style TEXT;

-- Large libraries: the matrix pages through sources newest year first, then by title; filters by theme.
CREATE INDEX ix_literature_order ON literature(user_id, deleted_at, year DESC, title, id);
CREATE INDEX ix_literature_theme ON literature(user_id, deleted_at, theme);
