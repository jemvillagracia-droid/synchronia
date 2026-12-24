// The search index stays one entry per record through create, edit, delete, restore and rebuild,
// and replacing an entry is a keyed lookup (it no longer scans the whole index on every save).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-search-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase, tx } = await import('../src/db.js');
const repo = await import('../src/repo.js');
const { search } = await import('../src/nexus.js');

const db = openDatabase(path.join(tmp, 's.db'));
const uid = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('o@x.local', '!')").run().lastInsertRowid);
const entries = (type, id) => db.prepare('SELECT COUNT(*) AS n FROM search_index WHERE entity_type = ? AND entity_id = ?').get(type, id).n;
const consistent = () => {
  const idx = db.prepare('SELECT COUNT(*) AS n FROM search_index').get().n;
  const map = db.prepare('SELECT COUNT(*) AS n FROM search_rows').get().n;
  const orphans = db.prepare('SELECT COUNT(*) AS n FROM search_rows m LEFT JOIN search_index s ON s.rowid = m.fts_rowid WHERE s.rowid IS NULL').get().n;
  assert.equal(idx, map, 'every index entry is mapped'); assert.equal(orphans, 0, 'no mapping points at a missing entry');
};

test('one entry per record through edit, delete, restore and rebuild', () => {
  const t = repo.create(db, uid, 'trainings', { title: 'Seminar on inclusive assessment', start_date: '2025-03-01', hours: 8, ld_type: 'technical' });
  assert.equal(entries('trainings', t.id), 1);
  repo.update(db, uid, 'trainings', t.id, { title: 'Seminar on differentiated assessment' });
  assert.equal(entries('trainings', t.id), 1);
  assert.equal(search(db, uid, 'differentiated').results.length, 1);
  assert.equal(search(db, uid, 'inclusive').results.length, 0, 'the old wording is gone from search');
  repo.remove(db, uid, 'trainings', t.id);
  assert.equal(entries('trainings', t.id), 0);
  repo.restore(db, uid, 'trainings', t.id);
  assert.equal(entries('trainings', t.id), 1);
  consistent();
  repo.rebuildSearchIndex(db);
  assert.equal(entries('trainings', t.id), 1);
  consistent();
});

test('replacing an entry uses the keyed lookup, not a scan of the index', () => {
  const plan = db.prepare('EXPLAIN QUERY PLAN SELECT fts_rowid FROM search_rows WHERE entity_type = ? AND entity_id = ?').all('trainings', 1).map((r) => r.detail).join(' ');
  assert.match(plan, /SEARCH search_rows USING PRIMARY KEY/);
  // Saves stay flat as the index grows: the last 2,000 of 6,000 take about as long as the first 2,000.
  const batch = (k) => { const t0 = performance.now(); tx(db, () => { for (let i = 0; i < 2000; i++) repo.create(db, uid, 'tasks', { title: `Follow up item ${k}-${i}`, due_date: '2025-01-01', status: 'open', priority: 'normal', module: 'general' }); }); return performance.now() - t0; };
  const first = batch(1); batch(2); let last = batch(3);
  // A busy machine can slow one batch; measure again before calling it a slowdown (the old full scan grew ~5×).
  if (last >= first * 2.5) last = Math.min(last, batch(4));
  assert.ok(last < first * 2.5, `saves slowed as the index grew (${first.toFixed(0)} ms → ${last.toFixed(0)} ms)`);
  consistent();
});

test('opening the app rebuilds the index only when it is out of date', () => {
  db.exec('DELETE FROM app_meta'); // as in a library made by an older version
  const first = repo.ensureSearchIndex(db);
  assert.equal(first.rebuilt, true, 'no fingerprint yet: rebuilt once');
  assert.equal(repo.ensureSearchIndex(db).rebuilt, false, 'up to date: the next start does not rebuild');
  const t = repo.create(db, uid, 'trainings', { title: 'Workshop on rubric writing', start_date: '2025-04-01', hours: 4, ld_type: 'technical' });
  assert.equal(repo.ensureSearchIndex(db).rebuilt, false, 'saving keeps the index in step, so no rebuild is needed');
  // An index that lost entries (for example a backup restored from an older version) is rebuilt and found again.
  db.prepare("DELETE FROM search_index WHERE rowid = (SELECT fts_rowid FROM search_rows WHERE entity_type = 'trainings' AND entity_id = ?)").run(t.id);
  db.prepare("DELETE FROM search_rows WHERE entity_type = 'trainings' AND entity_id = ?").run(t.id);
  assert.equal(search(db, uid, 'rubric').results.length, 0);
  assert.equal(repo.ensureSearchIndex(db).rebuilt, true);
  assert.equal(search(db, uid, 'rubric').results.length, 1);
  // A changed fingerprint (a new version of the app indexes differently) rebuilds too.
  db.prepare("UPDATE app_meta SET value = 'old' WHERE key = 'search_index'").run();
  assert.equal(repo.ensureSearchIndex(db).rebuilt, true);
  consistent();
});

test('a large library is refreshed in the background: search keeps working and nothing is left stale', async () => {
  const before = db.prepare('SELECT COUNT(*) n FROM search_rows').get().n;
  // A stale entry for a record that no longer exists, and a missing entry for one that does.
  db.prepare("INSERT INTO search_index (entity_type, entity_id, user_id, title, body) VALUES ('trainings', 999999, ?, 'Ghost entry', '')").run(uid);
  db.prepare("INSERT INTO search_rows (entity_type, entity_id, fts_rowid) VALUES ('trainings', 999999, last_insert_rowid())").run();
  const t = repo.create(db, uid, 'trainings', { title: 'Mentoring circle on thesis advising', start_date: '2025-05-01', hours: 2, ld_type: 'technical' });
  repo.searchDrop(db, 'trainings', t.id);
  db.prepare("UPDATE app_meta SET value = 'old' WHERE key = 'search_index'").run();
  const job = repo.refreshSearchIndexInBackground(db);
  assert.equal(search(db, uid, 'differentiated').results.length, 1, 'existing entries are still found while the refresh runs');
  const r = await job.done;
  assert.equal(r.done, true, JSON.stringify(r));
  assert.equal(search(db, uid, 'Mentoring').results.length, 1, 'the missing entry was added');
  assert.equal(search(db, uid, 'Ghost').results.length, 0, 'the stale entry was removed');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM search_rows').get().n, before + 1);
  assert.equal(repo.ensureSearchIndex(db).rebuilt, false, 'afterwards the index is up to date');
  consistent();
});
