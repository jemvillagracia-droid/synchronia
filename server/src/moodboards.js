// Idea moodboards: endless canvases of cards (ideas, text, headings, to-do lists, links, pictures, columns, board
// links, colour swatches, lines and sketches); up to ten infinite boards plus one board per place of work.
// Card text is searchable; pictures are stored pictures (/api/doc-images/…), never outside links.
import express from 'express';
import { HttpError, audit, searchPut, searchDrop } from './repo.js';
import { tx } from './db.js';

const CONTEXTS = { general: null, research_projects: 'research_projects', courses: 'courses', syllabi: 'syllabi' };
const COLORS = ['violet', 'yellow', 'pink', 'green', 'blue', 'orange', 'red', 'teal', 'brown', 'grey', 'white', 'clear'];
/** Infinite boards a person can keep at once: the General board and the boards made with New board. */
export const FREE_BOARD_LIMIT = 30;
const LOCAL_IMAGE = /^\/api\/doc-images\/\d+$/;
const num = (v, d, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d; };

function titleFor(db, userId, type, id) {
  if (type === 'general') return 'General ideas';
  const t = { research_projects: ['research_projects', 'title'], courses: ['courses', "code || ' · ' || title"], syllabi: ['syllabi', 'version_label'] }[type];
  const row = db.prepare(`SELECT ${t[1]} AS t FROM ${t[0]} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`).get(Number(id), userId);
  if (!row) throw new HttpError(404, 'That place of work was not found');
  return String(row.t).slice(0, 300);
}

function owned(db, userId, id) {
  const b = db.prepare('SELECT * FROM moodboards WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(Number(id), userId);
  if (!b) throw new HttpError(404, 'Moodboard not found');
  return b;
}

/** The board for a place of work, created on first use. */
export function boardFor(db, userId, type = 'general', id = null) {
  if (!(type in CONTEXTS)) throw new HttpError(422, 'Unknown place of work');
  const cid = type === 'general' ? null : Number(id);
  const found = db.prepare('SELECT * FROM moodboards WHERE user_id = ? AND context_type = ? AND COALESCE(context_id, 0) = ? AND deleted_at IS NULL').get(userId, type, cid || 0);
  if (found) return found;
  const title = titleFor(db, userId, type, cid);
  const r = db.prepare('INSERT INTO moodboards (user_id, title, context_type, context_id) VALUES (?, ?, ?, ?)').run(userId, title, type, cid);
  return db.prepare('SELECT * FROM moodboards WHERE id = ?').get(r.lastInsertRowid);
}

const freeCount = (db, userId) => db.prepare("SELECT COUNT(*) n FROM moodboards WHERE user_id = ? AND deleted_at IS NULL AND context_type IN ('general','custom')").get(userId).n;

/** A new infinite board (New board), up to FREE_BOARD_LIMIT together with the General board. */
export function createBoard(db, userId, body = {}) {
  boardFor(db, userId, 'general');
  const title = String(body.title ?? '').trim().slice(0, 200) || 'Untitled board';
  return tx(db, () => {
    if (freeCount(db, userId) >= FREE_BOARD_LIMIT) throw new HttpError(422, `You can keep up to ${FREE_BOARD_LIMIT} infinite boards. Delete one to make another.`);
    const next = db.prepare("SELECT COALESCE(MAX(context_id), 0) + 1 n FROM moodboards WHERE user_id = ? AND context_type = 'custom'").get(userId).n;
    const r = db.prepare("INSERT INTO moodboards (user_id, title, context_type, context_id) VALUES (?, ?, 'custom', ?)").run(userId, title, next);
    const b = db.prepare('SELECT * FROM moodboards WHERE id = ?').get(r.lastInsertRowid);
    audit(db, userId, 'moodboards', b.id, 'create', `New moodboard: ${b.title}`);
    reindexBoard(db, b);
    return b;
  });
}

/** Rename the General board or a board made with New board (boards of a project or course follow its name). */
export function renameBoard(db, userId, id, body = {}) {
  const b = owned(db, userId, id);
  if (!['general', 'custom'].includes(b.context_type)) throw new HttpError(422, 'This board takes its name from its project or course');
  const title = String(body.title ?? '').trim().slice(0, 200);
  if (!title) throw new HttpError(422, 'Give the board a name', { title: 'Required' });
  db.prepare("UPDATE moodboards SET title = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(title, b.id);
  const nb = owned(db, userId, b.id); reindexBoard(db, nb); return nb;
}

/** Delete a board made with New board, with its cards (kept in the database as deleted, like every record). */
export function deleteBoard(db, userId, id) {
  const b = owned(db, userId, id);
  if (b.context_type !== 'custom') throw new HttpError(422, b.context_type === 'general' ? 'The General board cannot be deleted' : 'A project or course keeps its board');
  return tx(db, () => {
    const at = new Date().toISOString();
    db.prepare('UPDATE moodboard_items SET deleted_at = ? WHERE board_id = ? AND deleted_at IS NULL').run(at, b.id);
    db.prepare('UPDATE moodboards SET deleted_at = ? WHERE id = ?').run(at, b.id);
    searchDrop(db, 'moodboards', b.id);
    audit(db, userId, 'moodboards', b.id, 'delete', `Deleted moodboard ${b.title}`);
    return { ok: true };
  });
}

export function listBoards(db, userId) {
  return db.prepare(`SELECT b.*, (SELECT COUNT(*) FROM moodboard_items i WHERE i.board_id = b.id AND i.deleted_at IS NULL) AS items
    FROM moodboards b WHERE b.user_id = ? AND b.deleted_at IS NULL ORDER BY b.updated_at DESC`).all(userId);
}

export function getBoard(db, userId, id) {
  const b = owned(db, userId, id);
  return { board: b, items: db.prepare('SELECT * FROM moodboard_items WHERE board_id = ? AND deleted_at IS NULL ORDER BY z, id').all(b.id) };
}

export const KINDS = ['note', 'image', 'link', 'heading', 'todo', 'column', 'board', 'swatch', 'line', 'sketch', 'table', 'comment',
  'quote', 'callout', 'code', 'date', 'progress', 'rating', 'shape', 'sticker', 'frame', 'timeline', 'stat', 'cite', 'divider', 'matrix', 'palette', 'proscons'];
export const SHAPES = ['rect', 'round', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud'];
const HEX = /^#[0-9a-f]{6}$/i;
const cardId = (v) => (v == null || v === '' ? null : Math.round(num(v, 0, 0, 1e12)) || null);
const MAX_DATA = 400000;
/** Tables: up to 10,000 rows and 10,000 columns. Only filled cells are kept ("row:column" → text), so a large,
 *  mostly empty table stays small; the whole table may hold up to about 15 MB of text. */
export const TABLE_MAX_ROWS = 10000;
export const TABLE_MAX_COLS = 10000;
const MAX_TABLE = 15 * 1024 * 1024;
const MAX_CELL = 5000;
function cleanTable(d) {
  const cells = {}; let usedR = 0; let usedC = 0;
  const put = (r, c, v) => {
    if (!(r >= 0 && r < TABLE_MAX_ROWS && c >= 0 && c < TABLE_MAX_COLS)) return;
    const t = String(v ?? '').slice(0, MAX_CELL); if (!t) return;
    cells[`${r}:${c}`] = t; usedR = Math.max(usedR, r + 1); usedC = Math.max(usedC, c + 1);
  };
  let nr; let nc;
  if (Array.isArray(d.rows)) { // the earlier form: a list of rows
    const rows = d.rows.slice(0, TABLE_MAX_ROWS);
    rows.forEach((row, r) => (Array.isArray(row) ? row : []).slice(0, TABLE_MAX_COLS).forEach((v, c) => put(r, c, v)));
    nr = rows.length; nc = Math.max(0, ...rows.map((x) => (Array.isArray(x) ? Math.min(x.length, TABLE_MAX_COLS) : 0)));
  } else {
    for (const [k, v] of Object.entries(d.cells || {})) { const m = /^(\d{1,5}):(\d{1,5})$/.exec(k); if (m) put(Number(m[1]), Number(m[2]), v); }
    nr = d.nr; nc = d.nc;
  }
  const out = {
    nr: Math.max(usedR, Math.round(num(nr, 3, 1, TABLE_MAX_ROWS))), nc: Math.max(usedC, Math.round(num(nc, 3, 1, TABLE_MAX_COLS))), cells,
    head: d.head !== false,
  };
  if (d.cw && typeof d.cw === 'object') {
    const cw = {}; let n = 0;
    for (const [k, v] of Object.entries(d.cw)) { const c = Number(k); if (Number.isInteger(c) && c >= 0 && c < out.nc && n++ < TABLE_MAX_COLS) cw[c] = Math.round(num(v, 120, 40, 1200)); }
    if (Object.keys(cw).length) out.cw = cw;
  }
  return out;
}

/** Per-kind details: to-do items, line ends, sketch strokes, the linked board. Kept as JSON, checked for shape and size. */
function cleanData(kind, raw) {
  if (raw == null) return null;
  let d = raw;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { throw new HttpError(422, 'Card details are not valid'); } }
  if (typeof d !== 'object' || Array.isArray(d)) throw new HttpError(422, 'Card details are not valid');
  const out = {};
  if (kind === 'todo' || Array.isArray(d.items)) {
    out.items = (Array.isArray(d.items) ? d.items : []).slice(0, 500).map((i) => ({ t: String(i?.t ?? '').slice(0, 2000), done: !!i?.done }));
    if (d.hideDone) out.hideDone = true;
  }
  if (kind === 'line' || 'dx' in d) {
    out.dx = num(d.dx, 200, -1e5, 1e5); out.dy = num(d.dy, 0, -1e5, 1e5); out.arrow = d.arrow !== false;
    if (d.start) out.start = true;
    if (['dash', 'dot'].includes(d.dash)) out.dash = d.dash;
    if ('width' in d) out.width = num(d.width, 2.5, 1, 12);
    if ('bend' in d) out.bend = Math.round(num(d.bend, 0, -1e5, 1e5));
    for (const k of ['from', 'to']) { const id = cardId(d[k]); if (id) out[k] = id; }
  }
  if (kind === 'table' || Array.isArray(d.rows) || (d.cells && typeof d.cells === 'object')) Object.assign(out, cleanTable(d));
  if (kind === 'image' && d.caption) out.caption = true;
  if (kind === 'image' && 'ar' in d) out.ar = num(d.ar, 1, 0.01, 100);
  if (kind === 'comment' && d.resolved) out.resolved = true;
  const str = (v, max) => String(v ?? '').slice(0, max);
  const list = (v, n, max) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => str(x, max));
  switch (kind) {
    case 'quote': if (d.by) out.by = str(d.by, 300); break;
    case 'callout': out.icon = str(d.icon || '💡', 16); break;
    case 'code': if (d.lang) out.lang = str(d.lang, 30); if (d.wrap) out.wrap = true; break;
    case 'date': out.date = /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : ''; if (/^\d{2}:\d{2}$/.test(d.time)) out.time = d.time; if (d.done) out.done = true; break;
    case 'progress': out.value = Math.round(num(d.value, 0, 0, 100)); break;
    case 'rating': out.value = Math.round(num(d.value, 0, 0, 5) * 2) / 2; break;
    case 'shape': out.shape = SHAPES.includes(d.shape) ? d.shape : 'round'; if (d.outline) out.outline = true; break;
    case 'timeline': out.events = (Array.isArray(d.events) ? d.events : []).slice(0, 300).map((e) => ({ d: str(e?.d, 40), t: str(e?.t, 2000), ...(e?.done ? { done: true } : null) })); break;
    case 'stat': out.value = str(d.value, 40); if (d.delta) out.delta = str(d.delta, 40); break;
    case 'cite': for (const k of ['au', 'yr', 'ti', 'src', 'doi']) if (d[k]) out[k] = str(d[k], k === 'ti' ? 1000 : 500); if (['apa', 'mla', 'chicago'].includes(d.style)) out.style = d.style; break;
    case 'matrix': out.q = list(d.q, 4, 5000); while (out.q.length < 4) out.q.push(''); out.ql = list(d.ql, 4, 80); while (out.ql.length < 4) out.ql.push(''); if (d.ax) out.ax = list(d.ax, 2, 80); break;
    case 'palette': out.colors = (Array.isArray(d.colors) ? d.colors : []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 12).map((c) => c.toLowerCase()); break;
    case 'proscons': out.pros = list(d.pros, 200, 2000); out.cons = list(d.cons, 200, 2000); if (d.l) out.l = list(d.l, 2, 40); break;
    default: break;
  }
  if (kind === 'sketch' || Array.isArray(d.paths)) {
    out.paths = (Array.isArray(d.paths) ? d.paths : []).slice(0, 2000).map((p) => ({ d: String(p?.d ?? '').replace(/[^MLQZ0-9.,\s-]/g, '').slice(0, 60000), c: /^#[0-9a-f]{6}$/i.test(p?.c) ? p.c : '#e8e8ee', w: num(p?.w, 3, 1, 40) }));
    out.vw = num(d.vw, 320, 1, 1e5); out.vh = num(d.vh, 240, 1, 1e5);
  }
  if (kind === 'board' || 'board_id' in d) out.board_id = d.board_id == null ? null : Math.round(num(d.board_id, 0, 0, 1e12));
  if ('style' in d && kind !== 'cite') out.style = ['h1', 'h2', 'h3'].includes(d.style) ? d.style : 'h1';
  const json = JSON.stringify(out);
  if (kind === 'table' ? json.length > MAX_TABLE : json.length > MAX_DATA) throw new HttpError(422, kind === 'table' ? 'This table holds too much text (up to about 15 MB)' : 'This card holds too much (a sketch can have up to about 400 KB of strokes)');
  return json;
}

function clean(body, partial, kind) {
  const v = {};
  if (!partial || 'kind' in body) { if (!KINDS.includes(body.kind)) throw new HttpError(422, 'Unknown kind of card'); v.kind = body.kind; }
  const k = v.kind || kind;
  for (const c of ['x', 'y']) if (!partial || c in body) v[c] = num(body[c], 0, -1e6, 1e6);
  if (!partial || 'w' in body) v.w = num(body.w, 240, 20, 4000);
  if (!partial || 'h' in body) v.h = num(body.h, 160, 20, 4000);
  if ('z' in body) v.z = Math.round(num(body.z, 0, -1e6, 1e6));
  if ('color' in body) v.color = HEX.test(body.color) ? body.color.toLowerCase() : k === 'swatch' ? '#8a3ffc' : COLORS.includes(body.color) ? body.color : null;
  if ('text' in body) v.text = body.text == null ? null : String(body.text).slice(0, 20000);
  if ('image_src' in body) { if (body.image_src && !LOCAL_IMAGE.test(body.image_src)) throw new HttpError(422, 'Pictures must be stored in SYNCHRONIA first'); v.image_src = body.image_src || null; }
  if ('url' in body) { if (body.url && !/^https?:\/\//i.test(body.url)) throw new HttpError(422, 'Links must start with http:// or https://'); v.url = body.url ? String(body.url).slice(0, 2000) : null; }
  if ('data' in body) v.data = cleanData(k, body.data);
  if ('parent_id' in body) v.parent_id = body.parent_id == null || body.parent_id === '' ? null : Math.round(Number(body.parent_id)) || null;
  return v;
}

/** A card may sit in a column of the same board; columns do not go inside columns. */
function checkParent(db, b, v, selfId, kind) {
  if (v.parent_id == null) return;
  if (kind === 'column') throw new HttpError(422, 'A column cannot go inside another column');
  if (v.parent_id === selfId) throw new HttpError(422, 'A card cannot go inside itself');
  const p = db.prepare("SELECT id FROM moodboard_items WHERE id = ? AND board_id = ? AND kind = 'column' AND deleted_at IS NULL").get(v.parent_id, b.id);
  if (!p) throw new HttpError(422, 'That column is not on this board');
}
function checkBoardLink(db, userId, v) {
  if (!v.data) return;
  const id = JSON.parse(v.data).board_id;
  if (id && !db.prepare('SELECT 1 FROM moodboards WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(id, userId)) throw new HttpError(422, 'That board was not found');
}

/** A line joins cards of its own board only; an end naming any other card is left free. */
function checkConnect(db, b, v, selfId) {
  if (!v.data) return;
  const d = JSON.parse(v.data); let changed = false;
  for (const k of ['from', 'to']) {
    if (d[k] == null) continue;
    const ok = d[k] !== selfId && db.prepare("SELECT 1 FROM moodboard_items WHERE id = ? AND board_id = ? AND kind != 'line'").get(d[k], b.id);
    if (!ok) { delete d[k]; changed = true; }
  }
  if (changed) v.data = JSON.stringify(d);
}

function touch(db, b) { db.prepare("UPDATE moodboards SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(b.id); }
function reindexBoard(db, b) {
  const words = (d) => { try { const j = JSON.parse(d || '{}'); const out = [...(j.items || []).map((i) => i.t), ...(j.events || []).map((e) => `${e.d} ${e.t}`), ...(j.q || []), ...(j.pros || []), ...(j.cons || []), j.by, j.au, j.ti, j.src, j.value]; for (const v of Object.values(j.cells || {})) { out.push(v); if (out.length > 5000) break; } return out.filter(Boolean).join(' ').slice(0, 30000); } catch { return ''; } };
  const text = db.prepare('SELECT text, url, data, kind FROM moodboard_items WHERE board_id = ? AND deleted_at IS NULL').all(b.id)
    .map((r) => [r.kind === 'swatch' ? null : r.text, r.url, ['todo', 'table', 'timeline', 'matrix', 'proscons', 'cite', 'quote', 'stat'].includes(r.kind) ? words(r.data) : null].filter(Boolean).join(' ')).join('\n').slice(0, 60000);
  searchPut(db, 'moodboards', b.id, b.user_id, `Moodboard · ${b.title}`, text);
}

export function addItem(db, userId, boardId, body = {}) {
  const b = owned(db, userId, boardId);
  const v = clean(body, false);
  if (v.kind === 'image' && !v.image_src) throw new HttpError(422, 'Choose a picture');
  if (v.kind === 'link' && !v.url) throw new HttpError(422, 'Give the link');
  if (['todo', 'line', 'sketch', 'board', 'table', 'callout', 'date', 'progress', 'rating', 'shape', 'timeline', 'stat', 'matrix', 'palette', 'proscons'].includes(v.kind) && !('data' in v)) v.data = cleanData(v.kind, {});
  if (v.kind === 'swatch' && !v.color) v.color = '#8a3ffc';
  checkBoardLink(db, userId, v);
  return tx(db, () => {
    checkParent(db, b, v, null, v.kind); checkConnect(db, b, v, null);
    const z = db.prepare('SELECT COALESCE(MAX(z), 0) + 1 AS z FROM moodboard_items WHERE board_id = ?').get(b.id).z;
    const cols = ['user_id', 'board_id', 'z', ...Object.keys(v).filter((k) => k !== 'z')];
    const r = db.prepare(`INSERT INTO moodboard_items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(userId, b.id, v.z ?? z, ...Object.entries(v).filter(([k]) => k !== 'z').map(([, x]) => x));
    touch(db, b); reindexBoard(db, b);
    return db.prepare('SELECT * FROM moodboard_items WHERE id = ?').get(r.lastInsertRowid);
  });
}

/** Several cards at once (paste, duplicate): all are added or none. A card can name its column in the same
 *  batch with parent_ref (the column's ref), so a copied column keeps its cards. */
export function addItems(db, userId, boardId, list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(422, 'Nothing to add');
  if (list.length > 500) throw new HttpError(422, 'Add at most 500 cards at a time');
  const rank = (x) => (x?.kind === 'line' ? 2 : x?.parent_ref != null ? 1 : 0); // columns, then their cards, then lines that join cards
  const order = [...list.keys()].sort((a, c) => rank(list[a]) - rank(list[c]));
  return tx(db, () => {
    const refs = new Map(); const out = new Array(list.length);
    for (const i of order) {
      const { ref, parent_ref, ...body } = list[i] || {};
      if (parent_ref != null) body.parent_id = refs.get(String(parent_ref)) ?? null;
      if (body.kind === 'line' && body.data && typeof body.data === 'object') {
        const d = { ...body.data };
        for (const k of ['from', 'to']) { if (d[`${k}_ref`] != null) d[k] = refs.get(String(d[`${k}_ref`])) ?? null; delete d[`${k}_ref`]; }
        body.data = d;
      }
      const it = addItem(db, userId, boardId, body);
      if (ref != null) refs.set(String(ref), it.id);
      out[i] = it;
    }
    return out;
  });
}

export function updateItem(db, userId, itemId, body = {}) {
  const it = db.prepare('SELECT * FROM moodboard_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(Number(itemId), userId);
  if (!it) throw new HttpError(404, 'Card not found');
  const v = clean(body, true, it.kind);
  delete v.kind;
  if (!Object.keys(v).length) return it;
  const b = owned(db, userId, it.board_id);
  checkParent(db, b, v, it.id, it.kind); checkBoardLink(db, userId, v); checkConnect(db, b, v, it.id);
  db.prepare(`UPDATE moodboard_items SET ${Object.keys(v).map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(...Object.values(v), it.id);
  touch(db, b); if ('text' in v || 'url' in v || 'data' in v) reindexBoard(db, b);
  return db.prepare('SELECT * FROM moodboard_items WHERE id = ?').get(it.id);
}

/** Remove a card. A removed column lets its cards go onto the board where they stood. */
export function removeItem(db, userId, itemId) {
  const it = db.prepare('SELECT * FROM moodboard_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(Number(itemId), userId);
  if (!it) throw new HttpError(404, 'Card not found');
  const b = owned(db, userId, it.board_id);
  return tx(db, () => {
    if (it.kind === 'column') {
      let y = it.y + 48;
      for (const c of db.prepare('SELECT id, h FROM moodboard_items WHERE parent_id = ? AND deleted_at IS NULL ORDER BY y, id').all(it.id)) {
        db.prepare('UPDATE moodboard_items SET parent_id = NULL, x = ?, y = ? WHERE id = ?').run(it.x + 12, y, c.id); y += c.h + 10;
      }
    }
    db.prepare("UPDATE moodboard_items SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(it.id);
    touch(db, b); reindexBoard(db, b);
    audit(db, userId, 'moodboards', b.id, 'delete', `Removed a ${it.kind} card from moodboard ${b.title}`);
    return { ok: true };
  });
}

/** Bring removed cards back (Undo), with their place, size and column when that column is still there. */
export function restoreItems(db, userId, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw new HttpError(422, 'Choose the cards to bring back');
  return tx(db, () => {
    const out = []; const boards = new Map();
    const list = ids.map((i) => db.prepare('SELECT * FROM moodboard_items WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL').get(Number(i), userId)).filter(Boolean);
    for (const it of list.sort((a, c) => (a.kind === 'column' ? 0 : 1) - (c.kind === 'column' ? 0 : 1))) {
      const b = db.prepare('SELECT * FROM moodboards WHERE id = ? AND deleted_at IS NULL').get(it.board_id); if (!b) continue;
      db.prepare('UPDATE moodboard_items SET deleted_at = NULL WHERE id = ?').run(it.id);
      if (it.parent_id && !db.prepare("SELECT 1 FROM moodboard_items WHERE id = ? AND deleted_at IS NULL AND kind = 'column'").get(it.parent_id)) db.prepare('UPDATE moodboard_items SET parent_id = NULL WHERE id = ?').run(it.id);
      boards.set(b.id, b); out.push(db.prepare('SELECT * FROM moodboard_items WHERE id = ?').get(it.id));
    }
    for (const b of boards.values()) { touch(db, b); reindexBoard(db, b); }
    return out;
  });
}

/** Cards removed from a board, newest first: removed cards are kept, so they can always be brought back. */
export function removedItems(db, userId, boardId) {
  const b = owned(db, userId, boardId);
  return db.prepare('SELECT * FROM moodboard_items WHERE board_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC LIMIT 500').all(b.id);
}

/** Deleted boards (made with New board), newest first, with how many cards each kept. */
export function deletedBoards(db, userId) {
  return db.prepare(`SELECT b.*, (SELECT COUNT(*) FROM moodboard_items i WHERE i.board_id = b.id) AS items
    FROM moodboards b WHERE b.user_id = ? AND b.deleted_at IS NOT NULL AND b.context_type = 'custom' ORDER BY b.deleted_at DESC LIMIT 200`).all(userId);
}

/** Bring a deleted board back with the cards it had when it was deleted (cards removed earlier stay in its Recently removed). */
export function restoreBoard(db, userId, id) {
  const b = db.prepare("SELECT * FROM moodboards WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL AND context_type = 'custom'").get(Number(id), userId);
  if (!b) throw new HttpError(404, 'Deleted board not found');
  return tx(db, () => {
    if (freeCount(db, userId) >= FREE_BOARD_LIMIT) throw new HttpError(422, `You already have ${FREE_BOARD_LIMIT} infinite boards. Delete one first, then bring this one back.`);
    db.prepare('UPDATE moodboard_items SET deleted_at = NULL WHERE board_id = ? AND deleted_at = ?').run(b.id, b.deleted_at);
    db.prepare("UPDATE moodboards SET deleted_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(b.id);
    const nb = owned(db, userId, b.id); reindexBoard(db, nb);
    audit(db, userId, 'moodboards', b.id, 'restore', `Brought back moodboard ${b.title}`);
    return nb;
  });
}

export function moodboardRouter(db) {
  const r = express.Router();
  const u = (req) => req.user.id;
  r.get('/', (req, res) => res.json(listBoards(db, u(req))));
  r.get('/limits', (req, res) => res.json({ free_boards: freeCount(db, u(req)), limit: FREE_BOARD_LIMIT }));
  r.get('/deleted', (req, res) => res.json(deletedBoards(db, u(req))));
  r.post('/', (req, res) => res.status(201).json(createBoard(db, u(req), req.body || {})));
  r.get('/:id/removed', (req, res) => res.json(removedItems(db, u(req), req.params.id)));
  r.patch('/:id', (req, res) => res.json(renameBoard(db, u(req), req.params.id, req.body || {})));
  r.delete('/:id', (req, res) => res.json(deleteBoard(db, u(req), req.params.id)));
  r.get('/for', (req, res) => res.json(getBoard(db, u(req), boardFor(db, u(req), String(req.query.type || 'general'), req.query.id).id)));
  r.get('/:id', (req, res) => res.json(getBoard(db, u(req), req.params.id)));
  r.post('/:id/items/batch', (req, res) => res.status(201).json(addItems(db, u(req), req.params.id, req.body?.items)));
  r.post('/:id/items', (req, res) => res.status(201).json(addItem(db, u(req), req.params.id, req.body || {})));
  r.post('/items/restore', (req, res) => res.json(restoreItems(db, u(req), req.body?.ids)));
  r.post('/:id/restore', (req, res) => res.json(restoreBoard(db, u(req), req.params.id)));
  r.patch('/items/:id', (req, res) => res.json(updateItem(db, u(req), req.params.id, req.body || {})));
  r.delete('/items/:id', (req, res) => res.json(removeItem(db, u(req), req.params.id)));
  return r;
}
