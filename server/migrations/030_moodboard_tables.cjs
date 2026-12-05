// Moodboard: table and comment cards. SQLite cannot alter a CHECK constraint, so the cards table is rebuilt
// the same way as migration 029 (indexes kept, card count and foreign keys checked).
module.exports = function up(db) {
  const before = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'moodboard_items'").get().sql;
  if (before.includes("'table'")) return;
  const from = "CHECK (kind IN ('note','image','link','heading','todo','column','board','swatch','line','sketch'))";
  if (!before.includes(from)) throw new Error('moodboard_items CHECK constraint not in the expected form');
  const extras = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = 'moodboard_items' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
  const count = db.prepare('SELECT COUNT(*) AS n FROM moodboard_items').get().n;
  const cols = db.prepare('PRAGMA table_info(moodboard_items)').all().map((c) => `"${c.name}"`).join(', ');
  const wider = "CHECK (kind IN ('note','image','link','heading','todo','column','board','swatch','line','sketch','table','comment'))";
  db.exec(before.replace(from, wider).replace(/^CREATE TABLE\s+"?moodboard_items"?/i, 'CREATE TABLE moodboard_items_new'));
  db.exec(`INSERT INTO moodboard_items_new (${cols}) SELECT ${cols} FROM moodboard_items`);
  db.exec('DROP TABLE moodboard_items');
  db.exec('ALTER TABLE moodboard_items_new RENAME TO moodboard_items');
  for (const e of extras) db.exec(e.sql);
  if (db.prepare('SELECT COUNT(*) AS n FROM moodboard_items').get().n !== count) throw new Error('Card count changed while widening the moodboard card types');
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length) throw new Error(`Foreign key check failed after rebuilding moodboard_items (${broken.length} rows)`);
};
module.exports.foreignKeysOff = true;
