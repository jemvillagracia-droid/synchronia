// Generic, registry-driven data access: validation, ownership scoping, soft delete,
// audit trail (which doubles as version history) and full-text index maintenance.
import crypto from 'node:crypto';
import { plainText } from './richdoc.js';
import { RESOURCES, DATE_ORDER } from './resources.js';
import { encrypt, decrypt } from './secrets.js';
import { tx, inChunks } from './db.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PARTIAL_RE = /^\d{4}(-(0[1-9]|1[0-2])(-\d{2})?)?$/;
/** Earliest and latest full date a (possibly partial) date can mean: "2019" → 2019-01-01 … 2019-12-31. */
export const dateStart = (d) => (!d ? d : d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d);
export const dateEnd = (d) => {
  if (!d || d.length === 10) return d;
  if (d.length === 4) return `${d}-12-31`;
  const [y, m] = d.split('-').map(Number);
  return `${d}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const now = () => new Date().toISOString();

export function getResource(key) {
  const r = RESOURCES[key];
  if (!r) throw new HttpError(404, `Unknown record type "${key}"`);
  return r;
}

/** Validate and coerce input into column values. partial=true for PATCH. */
export function validate(db, userId, r, input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Expected a JSON object');
  const errors = {};
  const out = {};
  for (const name of Object.keys(input)) {
    if (!r.fields[name]) errors[name] = 'Unknown field';
  }
  for (const [name, f] of Object.entries(r.fields)) {
    const present = Object.prototype.hasOwnProperty.call(input, name);
    let v = present ? input[name] : undefined;
    if (typeof v === 'string') v = v.trim();
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (f.required && (!partial || present)) errors[name] = 'Required';
      else if (present) {
        if (f.type === 'secret') { out[`${name}_enc`] = null; out[`${name}_last4`] = null; }
        else if (f.type === 'bool') out[name] = 0;
        else if (f.type === 'enum') { if (partial && f.values[0] === 'none') out[name] = 'none'; /* otherwise fall back to the column default: skip */ }
        else out[name] = null;
      }
      continue;
    }
    switch (f.type) {
      case 'text':
        if (typeof v !== 'string') { errors[name] = 'Must be text'; break; }
        if (!f.unlimited && v.length > f.max) { errors[name] = `At most ${f.max.toLocaleString('en-US')} characters (this has ${v.length.toLocaleString('en-US')})`; break; }
        if (f.pattern && !f.pattern.test(v)) { errors[name] = f.patternMessage || 'Invalid format'; break; }
        out[name] = v;
        break;
      case 'date':
        if (f.partial && typeof v === 'string' && PARTIAL_RE.test(v) && v.length < 10) { out[name] = v; break; }
        if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
          errors[name] = f.partial ? 'Use YYYY, YYYY-MM or YYYY-MM-DD' : 'Use YYYY-MM-DD'; break;
        }
        out[name] = v;
        break;
      case 'int':
      case 'real': {
        const n = Number(v);
        if (!Number.isFinite(n) || (f.type === 'int' && !Number.isInteger(n))) { errors[name] = f.type === 'int' ? 'Must be a whole number' : 'Must be a number'; break; }
        // Absurd magnitudes (1e308, beyond exact integers) are typing mistakes, never real counts, points or amounts.
        if (f.type === 'int' ? !Number.isSafeInteger(n) : Math.abs(n) > 1e12) { errors[name] = 'This number is too large'; break; }
        if (f.min !== undefined && n < f.min) { errors[name] = `Must be ≥ ${f.min}`; break; }
        if (f.max !== undefined && n > f.max) { errors[name] = `Must be ≤ ${f.max}`; break; }
        out[name] = n;
        break;
      }
      case 'bool':
        out[name] = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
        break;
      case 'enum':
        if (!f.values.includes(v)) { errors[name] = `One of: ${f.values.join(', ')}`; break; }
        out[name] = v;
        break;
      case 'json':
        try { out[name] = typeof v === 'string' ? JSON.stringify(JSON.parse(v)) : JSON.stringify(v); }
        catch { errors[name] = 'Invalid JSON'; }
        break;
      case 'ref': {
        const target = RESOURCES[f.resource];
        const id = Number(v);
        const row = Number.isInteger(id) && db.prepare(`SELECT id FROM ${target.table} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`).get(id, userId);
        if (!row) { errors[name] = `No such ${target.label.toLowerCase()}`; break; }
        out[name] = id;
        break;
      }
      case 'secret': {
        const s = String(v);
        if (s.length > 200) { errors[name] = 'Too long'; break; }
        out[`${name}_enc`] = encrypt(s);
        out[`${name}_last4`] = s.slice(-4);
        break;
      }
      default:
        throw new Error(`Unhandled field type ${f.type}`);
    }
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'Validation failed', errors);
  return out;
}

/** Shape a DB row for the API: parse JSON, booleans, mask secrets, add display fields. */
export function present(r, row) {
  if (!row) return row;
  const out = { ...row };
  delete out.user_id;
  for (const [name, f] of Object.entries(r.fields)) {
    if (f.type === 'bool') out[name] = !!row[name];
    if (f.type === 'json' && row[name]) { try { out[name] = JSON.parse(row[name]); } catch { /* keep raw */ } }
    if (f.type === 'secret') {
      delete out[`${name}_enc`];
      delete out[`${name}_last4`];
      out[`${name}_masked`] = row[`${name}_last4`] ? `••••${row[`${name}_last4`]}` : null;
    }
  }
  out._type = r.key;
  out._title = displayTitle(r, row);
  if (r.recommended) out._missing = missingRecommended(r, row);
  return out;
}

/** Recommended fields that are still empty — drives per-record completeness indicators. */
export function missingRecommended(r, row) {
  return (r.recommended || []).filter((n) => {
    const v = r.fields[n]?.type === 'secret' ? row[`${n}_enc`] : row[n];
    return v === null || v === undefined || v === '';
  });
}

/** Records that take evidence (linked files, Drive documents, web links): verified records, and research records flagged `evidence`. */
const hasVerification = (r) => !!r.fields.verification || !!r.evidence;

/** Number of active evidence references linked to each of the given record ids. */
export function evidenceCounts(db, r, ids) {
  if (!ids.length || !hasVerification(r)) return {};
  const rows = inChunks(ids, (chunk, ph) => db.prepare(`SELECT e.entity_id id, COUNT(*) n FROM evidence_links e
      JOIN external_file_references f ON f.id = e.file_ref_id AND f.deleted_at IS NULL
      WHERE e.entity_type = ? AND e.entity_id IN (${ph}) GROUP BY e.entity_id`).all(r.key, ...chunk));
  return Object.fromEntries(rows.map((x) => [x.id, x.n]));
}

function withEvidence(db, r, items) {
  if (!hasVerification(r)) return items;
  const counts = evidenceCounts(db, r, items.map((i) => i.id));
  for (const i of items) i._evidence_count = counts[i.id] || 0;
  return items;
}

function checkDateOrder(r, row) {
  const errors = {};
  for (const [a, b] of DATE_ORDER) {
    if (r.fields[a] && r.fields[b] && row[a] && row[b] && dateEnd(row[b]) < dateStart(row[a])) errors[b] = `Must be on or after ${a.replace(/_/g, ' ')}`;
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'Dates are out of order', errors);
}

const TERM = { first: '1st Sem', second: '2nd Sem', summer: 'Summer', other: 'Term' };
export function displayTitle(r, row) {
  if (r.key === 'teaching_assignments') return [row.academic_year, TERM[row.semester] || row.semester, row.section && `Sec ${row.section}`].filter(Boolean).join(' · ');
  const t = row[r.title];
  return t === null || t === undefined || t === '' ? `${r.label} #${row.id}` : String(t);
}

/** All string values inside a JSON document (syllabus content, minutes, notes), for full-text search. */
function jsonText(j, out = [], budget = { n: 30000 }) {
  let v = j;
  if (typeof j === 'string') { try { v = JSON.parse(j); } catch { return out; } }
  const walk = (x) => {
    if (budget.n <= 0 || x == null) return;
    if (typeof x === 'string') { if (x.trim() && !/^\d{4}-\d{2}-\d{2}/.test(x)) { out.push(x); budget.n -= x.length; } }
    else if (Array.isArray(x)) x.forEach(walk);
    else if (typeof x === 'object') Object.values(x).forEach(walk);
  };
  walk(v);
  return out;
}

function indexText(r, row) {
  const parts = r.searchFields.filter((n) => n !== r.title).map((n) => row[n]).filter(Boolean);
  for (const n of r.searchJson || []) if (row[n]) jsonText(row[n], parts);
  // Word-processor documents: index their words, not the editor's structure.
  for (const n of r.searchRich || []) if (row[n]) { try { parts.push(plainText(JSON.parse(row[n])).slice(0, 60000)); } catch { /* unreadable: skip */ } }
  return { title: displayTitle(r, row), body: parts.join(' \n ') };
}

/**
 * Search index entries are found through search_rows (entity → index row), because the full-text
 * table cannot look up by entity without scanning every row.
 */
export function searchDrop(db, type, id) {
  const m = db.prepare('SELECT fts_rowid FROM search_rows WHERE entity_type = ? AND entity_id = ?').get(type, Number(id));
  if (!m) return;
  db.prepare('DELETE FROM search_index WHERE rowid = ?').run(m.fts_rowid);
  db.prepare('DELETE FROM search_rows WHERE entity_type = ? AND entity_id = ?').run(type, Number(id));
}

export function searchPut(db, type, id, userId, title, body) {
  searchDrop(db, type, id);
  const res = db.prepare('INSERT INTO search_index (entity_type, entity_id, user_id, title, body) VALUES (?, ?, ?, ?, ?)')
    .run(type, Number(id), userId, title, body);
  db.prepare('INSERT INTO search_rows (entity_type, entity_id, fts_rowid) VALUES (?, ?, ?)').run(type, Number(id), res.lastInsertRowid);
}

/** Generated documents are searchable by title (their content stays in the file). */
export function indexReport(db, report) {
  searchPut(db, 'reports', report.id, report.user_id, report.title,
    [report.report_type, report.format, report.period_start, report.period_end].filter(Boolean).join(' '));
}

export function reindex(db, r, row) {
  if (row.deleted_at) return searchDrop(db, r.key, row.id);
  const { title, body } = indexText(r, row);
  searchPut(db, r.key, row.id, row.user_id, title, body);
}

const PROFILE_SEARCH = ['email', 'professional_title', 'academic_designation', 'specialization', 'research_interests',
  'current_position', 'current_office', 'current_institution', 'biography'];

export function indexProfile(db, userId) {
  const p = db.prepare('SELECT * FROM professional_profiles WHERE user_id = ?').get(userId);
  if (!p) return;
  searchPut(db, 'profile', p.id, userId, p.full_name || 'Professional Profile', PROFILE_SEARCH.map((k) => p[k]).filter(Boolean).join(' \n '));
}

/**
 * What the search index is built from: the indexing code and every record type's fields. When any of it changes (a new
 * version of the app), the stored fingerprint no longer matches and the index is rebuilt once.
 */
function searchFingerprint() {
  const cfg = Object.values(RESOURCES).map((r) => [r.key, r.table, r.title, r.subtitle, r.searchRich, Object.keys(r.fields)]);
  return crypto.createHash('sha256').update(indexText.toString() + displayTitle.toString() + plainText.toString() + JSON.stringify(cfg)).digest('hex').slice(0, 24);
}

/**
 * Rebuild the search index only when it is out of date: the app's indexing changed, or the index does not hold one
 * entry per record (for example after restoring a backup made by an older version). Rebuilding reads every record, which
 * takes minutes for a library of hundreds of thousands of sources, so it is not done at every start.
 */
export function ensureSearchIndex(db, { background = false } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)');
  const want = searchFingerprint();
  const have = db.prepare("SELECT value FROM app_meta WHERE key = 'search_index'").get()?.value;
  let expected = db.prepare('SELECT (SELECT COUNT(*) FROM professional_profiles WHERE user_id IN (SELECT id FROM users)) + (SELECT COUNT(*) FROM reports) n').get().n;
  for (const r of Object.values(RESOURCES)) expected += db.prepare(`SELECT COUNT(*) n FROM ${r.table} WHERE deleted_at IS NULL`).get().n;
  const indexed = db.prepare('SELECT COUNT(*) n FROM search_rows').get().n;
  if (have === want && indexed === expected) return { rebuilt: false, entries: indexed };
  // A large library is refreshed in the background so the window opens at once; search keeps working meanwhile.
  if (background && expected > BACKGROUND_FROM) return { rebuilt: false, rebuilding: true, job: refreshSearchIndexInBackground(db) };
  rebuildSearchIndex(db);
  return { rebuilt: true, entries: db.prepare('SELECT COUNT(*) n FROM search_rows').get().n };
}

const BACKGROUND_FROM = 20000;
const BATCH = 1000;

/**
 * Refresh the search index in small batches between other work. Entries are replaced in place (never all deleted
 * first), so search keeps finding records while the refresh runs; entries for records that no longer exist are removed
 * at the end, and the fingerprint is stored last. Saves made meanwhile update their own entries as usual.
 * Returns { done, stop(), progress } — stop() ends it early (when the app closes); the next start finishes the job.
 */
export function refreshSearchIndexInBackground(db, { onDone } = {}) {
  const job = { done: null, stopped: false, indexed: 0, stop() { this.stopped = true; } };
  const steps = [];
  for (const r of Object.values(RESOURCES)) {
    let last = 0;
    steps.push(() => {
      const rows = db.prepare(`SELECT * FROM ${r.table} WHERE deleted_at IS NULL AND id > ? ORDER BY id LIMIT ${BATCH}`).all(last);
      if (!rows.length) return true;
      tx(db, () => { for (const row of rows) reindex(db, r, row); });
      last = rows[rows.length - 1].id; job.indexed += rows.length;
      return rows.length < BATCH;
    });
  }
  steps.push(() => {
    tx(db, () => {
      for (const { id } of db.prepare('SELECT id FROM users').all()) indexProfile(db, id);
      for (const rep of db.prepare('SELECT * FROM reports').all()) indexReport(db, rep);
      // Remove entries whose record is gone (deleted, or of a type the app no longer has).
      const live = (type, table) => `(entity_type = '${type}' AND NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.id = m.entity_id${table === 'reports' || table === 'professional_profiles' ? '' : ' AND t.deleted_at IS NULL'}))`;
      const known = [...Object.values(RESOURCES).map((r) => [r.key, r.table]), ['reports', 'reports'], ['profile', 'professional_profiles']];
      const stale = `SELECT m.fts_rowid FROM search_rows m WHERE ${known.map(([k, t]) => live(k, t)).join(' OR ')} OR m.entity_type NOT IN (${known.map(([k]) => `'${k}'`).join(', ')})`;
      db.exec(`DELETE FROM search_index WHERE rowid IN (${stale}); DELETE FROM search_rows WHERE fts_rowid NOT IN (SELECT rowid FROM search_index);`);
      db.prepare("INSERT INTO app_meta (key, value) VALUES ('search_index', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(searchFingerprint());
    });
    return true;
  });
  job.done = new Promise((resolve) => {
    let i = 0;
    const tick = () => {
      if (job.stopped) return resolve({ stopped: true, indexed: job.indexed });
      try {
        if (steps[i]()) i++;
      } catch (e) { return resolve({ error: e.message, indexed: job.indexed }); }
      if (i >= steps.length) { resolve({ done: true, indexed: job.indexed }); onDone?.(); return; }
      setTimeout(tick, 0); // let requests in between batches
    };
    setTimeout(tick, 0);
  });
  return job;
}

export function rebuildSearchIndex(db) {
  tx(db, () => {
    db.exec('DELETE FROM search_index; DELETE FROM search_rows;');
    for (const r of Object.values(RESOURCES)) {
      for (const row of db.prepare(`SELECT * FROM ${r.table} WHERE deleted_at IS NULL`).iterate()) reindex(db, r, row);
    }
    for (const { id } of db.prepare('SELECT id FROM users').all()) indexProfile(db, id);
    for (const rep of db.prepare('SELECT * FROM reports').all()) indexReport(db, rep);
    db.exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)');
    db.prepare("INSERT INTO app_meta (key, value) VALUES ('search_index', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(searchFingerprint());
  });
}

export function audit(db, userId, entityType, entityId, action, summary, changes) {
  db.prepare('INSERT INTO audit_logs (user_id, entity_type, entity_id, action, summary, changes_json) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, entityType, entityId ?? null, action, summary ?? null, changes ? JSON.stringify(changes) : null);
}

function diff(before, after) {
  const changes = {};
  for (const k of Object.keys(after)) {
    if (k === 'updated_at') continue;
    const b = before ? before[k] ?? null : null;
    const a = after[k] ?? null;
    if (b !== a) changes[k] = k.endsWith('_enc') ? ['(encrypted)', '(encrypted)'] : [b, a];
  }
  return changes;
}

function translateConstraint(err) {
  const m = String(err.message);
  if (m.includes('UNIQUE constraint failed')) return new HttpError(409, 'A matching record already exists (duplicate prevented).');
  if (m.includes('CHECK constraint failed')) return new HttpError(422, 'A value is outside the allowed range.');
  if (m.includes('FOREIGN KEY constraint failed')) return new HttpError(422, 'A linked record does not exist.');
  return err;
}

const SORTABLE = new Set(['created_at', 'updated_at', 'id']);

export function list(db, userId, key, { deleted = false, limit = 50, offset = 0, sort = 'updated_at', order = 'desc', where = {} } = {}) {
  const r = getResource(key);
  const clauses = ['user_id = ?', deleted ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const params = [userId];
  for (const [k, v] of Object.entries(where)) {
    if (!r.fields[k] || r.fields[k].type === 'secret' || r.fields[k].type === 'json') continue;
    clauses.push(`${k} = ?`);
    params.push(v);
  }
  const col = SORTABLE.has(sort) || (r.fields[sort] && r.fields[sort].type !== 'secret') ? sort : 'updated_at';
  const dir = order === 'asc' ? 'ASC' : 'DESC';
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 500);
  const off = Math.max(Number(offset) || 0, 0);
  const sqlWhere = clauses.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM ${r.table} WHERE ${sqlWhere}`).get(...params).n;
  const rows = db.prepare(`SELECT * FROM ${r.table} WHERE ${sqlWhere} ORDER BY ${col} ${dir}, id DESC LIMIT ? OFFSET ?`)
    .all(...params, lim, off);
  return { total, items: withEvidence(db, r, rows.map((row) => present(r, row))) };
}

function getRaw(db, userId, r, id, { includeDeleted = false } = {}) {
  const row = db.prepare(`SELECT * FROM ${r.table} WHERE id = ? AND user_id = ?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`)
    .get(Number(id), userId);
  if (!row) throw new HttpError(404, `${r.label} not found`);
  return row;
}

export function get(db, userId, key, id) {
  const r = getResource(key);
  return withEvidence(db, r, [present(r, getRaw(db, userId, r, id))])[0];
}

/** A record may only be marked evidence_verified when supporting evidence is actually linked. */
function guardVerification(db, r, values, id) {
  if (values.verification !== 'evidence_verified') return;
  const n = id ? (evidenceCounts(db, r, [Number(id)])[Number(id)] || 0) : 0;
  if (!n) {
    throw new HttpError(422, 'Link supporting evidence before marking this record as evidence-verified.', {
      verification: 'Requires linked supporting evidence — use “User confirmed” instead',
    });
  }
}

/** Per-resource defaults applied before validation on create (e.g. registry numbering). Registered by feature modules. */
export const createHooks = {};
/** Per-resource input adjustments applied before validation on update (e.g. a derived field). */
export const updateHooks = {};

// ── Repeating tasks: marking one done creates the next ──
const REPEAT_MONTHS = { monthly: 1, quarterly: 3, every_semester: 6, yearly: 12 };
const isoDate = (d) => d.toISOString().slice(0, 10);
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** The next due date after both the last one and today (a late task does not come back already overdue). */
export function nextDue(due, repeats, day = null, today = localToday()) {
  const [y, m, d] = due.split('-').map(Number); const dom = day || d;
  for (let n = 1; n < 6000; n += 1) {
    let next;
    if (repeats === 'weekly') next = isoDate(new Date(Date.UTC(y, m - 1, d + 7 * n)));
    else {
      const first = new Date(Date.UTC(y, m - 1 + REPEAT_MONTHS[repeats] * n, 1));
      const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      next = isoDate(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(dom, last))));
    }
    if (next > today) return next;
  }
  return null;
}
function needsDue(repeats, due) {
  if (repeats && repeats !== 'none' && !due) throw new HttpError(422, 'A repeating task needs a due date', { due_date: 'Required when the task repeats' });
}
/** After a task changes status: done → the next one is created (once); reopened → an untouched next one goes away. */
function repeatTask(db, userId, before, row) {
  if (row.status === 'done' && before.status !== 'done' && row.repeats !== 'none' && row.due_date) {
    const have = row.repeat_next_id && db.prepare('SELECT 1 FROM tasks WHERE id = ? AND deleted_at IS NULL').get(row.repeat_next_id);
    const due = have ? null : nextDue(row.due_date, row.repeats, row.repeat_day);
    if (!due) return null;
    const next = create(db, userId, 'tasks', { title: row.title, notes: row.notes, due_date: due, is_deadline: !!row.is_deadline, repeats: row.repeats, priority: row.priority, status: 'open', module: row.module,
      linked_entity_type: row.linked_entity_type, linked_entity_id: row.linked_entity_id });
    db.prepare('UPDATE tasks SET repeat_day = ? WHERE id = ?').run(row.repeat_day || Number(row.due_date.slice(8)), next.id);
    db.prepare('UPDATE tasks SET repeat_next_id = ? WHERE id = ?').run(next.id, row.id);
    return { id: next.id, due_date: due };
  }
  if (before.status === 'done' && row.status !== 'done' && row.repeat_next_id) {
    const next = db.prepare("SELECT * FROM tasks WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND status = 'open'").get(row.repeat_next_id, userId);
    const touched = next && db.prepare("SELECT 1 FROM audit_logs WHERE entity_type = 'tasks' AND entity_id = ? AND action = 'update' LIMIT 1").get(next.id);
    if (next && !touched) remove(db, userId, 'tasks', next.id);
    if (!next || !touched) db.prepare('UPDATE tasks SET repeat_next_id = NULL WHERE id = ?').run(row.id);
  }
  return null;
}

export function create(db, userId, key, input) {
  const r = getResource(key);
  if (createHooks[key] && input && typeof input === 'object' && !Array.isArray(input)) input = createHooks[key](db, userId, { ...input });
  const values = validate(db, userId, r, input);
  guardVerification(db, r, values, null);
  checkDateOrder(r, values);
  if (key === 'tasks') needsDue(values.repeats, values.due_date);
  const cols = ['user_id', ...Object.keys(values)];
  try {
    return tx(db, () => {
      const res = db.prepare(`INSERT INTO ${r.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(userId, ...Object.values(values));
      const row = getRaw(db, userId, r, res.lastInsertRowid);
      reindex(db, r, row);
      audit(db, userId, key, row.id, 'create', `Created ${r.label.toLowerCase()}: ${displayTitle(r, row)}`, diff(null, values));
      return withEvidence(db, r, [present(r, row)])[0];
    });
  } catch (err) { throw translateConstraint(err); }
}

export function update(db, userId, key, id, input) {
  const r = getResource(key);
  if (updateHooks[key] && input && typeof input === 'object' && !Array.isArray(input)) input = updateHooks[key](db, userId, id, { ...input });
  const values = validate(db, userId, r, input, { partial: true });
  guardVerification(db, r, values, id);
  if (key === 'tasks' && 'status' in values) values.completed_at = values.status === 'done' ? now() : null;
  try {
    return tx(db, () => {
      const before = getRaw(db, userId, r, id);
      checkDateOrder(r, { ...before, ...values });
      if (key === 'tasks') {
        needsDue(values.repeats ?? before.repeats, 'due_date' in values ? values.due_date : before.due_date);
        // A due date chosen by hand sets the day it repeats on.
        if ('due_date' in values && values.due_date !== before.due_date) values.repeat_day = null;
      }
      const changes = diff(before, values);
      if (!Object.keys(changes).length) return withEvidence(db, r, [present(r, before)])[0];
      const sets = [...Object.keys(values).map((c) => `${c} = ?`), 'updated_at = ?'];
      db.prepare(`UPDATE ${r.table} SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
        .run(...Object.values(values), now(), before.id, userId);
      const row = getRaw(db, userId, r, id);
      reindex(db, r, row);
      audit(db, userId, key, row.id, 'update', `Updated ${r.label.toLowerCase()}: ${displayTitle(r, row)}`, changes);
      const next = key === 'tasks' && 'status' in values ? repeatTask(db, userId, before, row) : null;
      return { ...withEvidence(db, r, [present(r, row)])[0], ...(next ? { repeat_next: next } : {}) };
    });
  } catch (err) { throw translateConstraint(err); }
}

/** Move to recycle bin. */
export function remove(db, userId, key, id) {
  const r = getResource(key);
  return tx(db, () => {
    const row = getRaw(db, userId, r, id);
    const ts = now();
    db.prepare(`UPDATE ${r.table} SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(ts, ts, row.id);
    reindex(db, r, { ...row, deleted_at: ts });
    audit(db, userId, key, row.id, 'delete', `Moved to recycle bin: ${displayTitle(r, row)}`);
    return { ok: true };
  });
}

export function restore(db, userId, key, id) {
  const r = getResource(key);
  try {
    return tx(db, () => {
      const row = getRaw(db, userId, r, id, { includeDeleted: true });
      if (!row.deleted_at) return present(r, row);
      db.prepare(`UPDATE ${r.table} SET deleted_at = NULL, updated_at = ? WHERE id = ?`).run(now(), row.id);
      const restored = getRaw(db, userId, r, id);
      reindex(db, r, restored);
      audit(db, userId, key, row.id, 'restore', `Restored from recycle bin: ${displayTitle(r, row)}`);
      return present(r, restored);
    });
  } catch (err) { throw translateConstraint(err); }
}

export function history(db, userId, key, id) {
  const r = getResource(key);
  getRaw(db, userId, r, id, { includeDeleted: true });
  return db.prepare('SELECT id, action, summary, changes_json, at FROM audit_logs WHERE user_id = ? AND entity_type = ? AND entity_id = ? ORDER BY id DESC')
    .all(userId, key, Number(id))
    .map((a) => ({ ...a, changes: a.changes_json ? JSON.parse(a.changes_json) : null, changes_json: undefined }));
}

// ───────────────────────── Evidence ─────────────────────────

/** Extract a Google Drive file id from common share-link shapes. */
export function driveFileId(url) {
  const m = /\/d\/([\w-]{10,})/.exec(url || '') || /[?&]id=([\w-]{10,})/.exec(url || '');
  return m ? m[1] : null;
}

export function listEvidence(db, userId, key, id) {
  const r = getResource(key);
  if (!hasVerification(r)) throw new HttpError(400, `${r.label} records do not take evidence`);
  getRaw(db, userId, r, id);
  return db.prepare(`SELECT e.id AS link_id, e.created_at AS linked_at, f.id, f.provider, f.external_id, f.url, f.title, f.mime_type, f.created_at
      FROM evidence_links e JOIN external_file_references f ON f.id = e.file_ref_id
      WHERE e.user_id = ? AND e.entity_type = ? AND e.entity_id = ? AND f.deleted_at IS NULL ORDER BY e.id`).all(userId, key, Number(id));
}

/** Link an existing file reference ({ file_ref_id }) or create a new one ({ provider, title, url, ... }). */
export function attachEvidence(db, userId, key, id, body) {
  const r = getResource(key);
  if (!hasVerification(r)) throw new HttpError(400, `${r.label} records do not take evidence`);
  const target = getRaw(db, userId, r, id);
  let refId = Number(body?.file_ref_id);
  if (!refId) {
    const input = { ...body };
    delete input.file_ref_id;
    if (input.provider === 'google_drive') {
      if (!input.url || !/^https:\/\/(drive|docs)\.google\.com\//.test(input.url)) {
        throw new HttpError(422, 'Paste a Google Drive share link', { url: 'Must be a drive.google.com or docs.google.com link' });
      }
      input.external_id = driveFileId(input.url);
    }
    if (input.provider === 'url' && !/^https?:\/\//i.test(input.url || '')) throw new HttpError(422, 'Enter a web address', { url: 'Must start with http:// or https://' });
    if (input.provider === 'local_path' && !input.url) throw new HttpError(422, 'Choose a file', { url: 'Required' });
    // The same file already in the library is linked again rather than duplicated.
    try { refId = create(db, userId, 'file_references', input).id; } catch (err) {
      if (err.status === 409 && err.details?.existing_id) refId = err.details.existing_id; else throw err;
    }
  } else {
    const ref = db.prepare('SELECT id FROM external_file_references WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(refId, userId);
    if (!ref) throw new HttpError(404, 'File reference not found');
  }
  try {
    db.prepare('INSERT INTO evidence_links (user_id, file_ref_id, entity_type, entity_id) VALUES (?, ?, ?, ?)').run(userId, refId, key, target.id);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'That file is already linked to this record.');
    throw err;
  }
  audit(db, userId, key, target.id, 'update', `Linked evidence to ${r.label.toLowerCase()}: ${displayTitle(r, target)}`, { evidence: [null, refId] });
  return listEvidence(db, userId, key, id);
}

/** Unlink evidence. If no evidence remains, an "evidence verified" record falls back to self-reported. */
export function detachEvidence(db, userId, key, id, linkId) {
  const r = getResource(key);
  return tx(db, () => {
    const target = getRaw(db, userId, r, id);
    const res = db.prepare('DELETE FROM evidence_links WHERE id = ? AND user_id = ? AND entity_type = ? AND entity_id = ?').run(Number(linkId), userId, key, target.id);
    if (!res.changes) throw new HttpError(404, 'Evidence link not found');
    audit(db, userId, key, target.id, 'update', `Removed evidence from ${r.label.toLowerCase()}: ${displayTitle(r, target)}`);
    const remaining = evidenceCounts(db, r, [target.id])[target.id] || 0;
    if (!remaining && target.verification === 'evidence_verified') {
      db.prepare(`UPDATE ${r.table} SET verification = 'self_reported', updated_at = ? WHERE id = ?`).run(now(), target.id);
      audit(db, userId, key, target.id, 'update', 'Verification reset: no supporting evidence remains', { verification: ['evidence_verified', 'self_reported'] });
    }
    return { items: listEvidence(db, userId, key, id), record: get(db, userId, key, id) };
  });
}

/** Decrypt an encrypted field for the owner (e.g. to copy a licence number into an application). Audited. */
export function revealSecret(db, userId, key, id, field) {
  const r = getResource(key);
  if (r.fields[field]?.type !== 'secret') throw new HttpError(404, 'No such protected field');
  const row = getRaw(db, userId, r, id);
  audit(db, userId, key, row.id, 'export', `Revealed ${field.replace(/_/g, ' ')} of ${displayTitle(r, row)}`);
  return { value: decrypt(row[`${field}_enc`]) };
}
