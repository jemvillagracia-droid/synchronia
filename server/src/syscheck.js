// System Check: looks over the whole installation for problems and says, in plain words, what is wrong and what to
// do. Every check is read-only; the few repairs (optimise, tidy the journal, rebuild search, bring back pictures, make
// a backup) are separate, explicit actions that are safe to run at any time.
import fs from 'node:fs';
import path from 'node:path';
import { RESOURCES } from './resources.js';
import { integrity, listBackups, getBackupCopy, copyTarget, backupNow, healPictures } from './backup.js';
import { rebuildSearchIndex } from './repo.js';
import { ROOT, APP_VERSION } from './config.js';

const MB = 1024 * 1024;
const size = (n) => (n >= 1024 * MB ? `${(n / 1024 / MB).toFixed(1)} GB` : n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const ago = (ms) => { const n = (v, u) => `${v} ${u}${v === 1 ? '' : 's'} ago`; const h = ms / 3600e3; return h < 1 ? n(Math.max(1, Math.round(ms / 60e3)), 'minute') : h < 48 ? n(Math.round(h), 'hour') : n(Math.round(h / 24), 'day'); };
/** "1 picture", "3 pictures", "1,204 records". */
const pl = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;
const PIC_RE = /^[0-9a-f]{32}\.(png|jpe?g|gif|webp|svg|bmp)$/i;

/** Window crashes written by the desktop shell to logs/crashes.log ("<ISO time> window crashed (exit code 2)"), newest
 *  last, from the last `days` days. Hangs that were reloaded count too. */
export function readCrashes(dataDir, days = 7) {
  if (!dataDir) return [];
  let txt = ''; try { txt = fs.readFileSync(path.join(dataDir, 'logs', 'crashes.log'), 'utf8'); } catch { return []; }
  const since = Date.now() - days * 86400e3; const out = [];
  for (const line of txt.split('\n').slice(-500)) {
    const m = /^(\S+) (.+)$/.exec(line.trim()); if (!m) continue;
    const t = Date.parse(m[1]); if (!Number.isFinite(t) || t < since) continue;
    out.push({ at: new Date(t).toISOString(), what: m[2].slice(0, 120) });
  }
  return out;
}
/** Plain words for a crash-log line: "window crashed (exit code 2)" → "the window crashed". */
const crashWords = (what) => (/not responding/.test(what) ? 'the window stopped responding and was reloaded'
  : /oom/.test(what) ? 'the window ran out of memory' : /killed/.test(what) ? 'the window was stopped by the computer'
  : /launch-failed/.test(what) ? 'the window could not start' : 'the window crashed');

/** Remembers the latest unexpected server errors (shown by the check; never sent anywhere). */
export function noteError(health, req, err) {
  health.errors ||= [];
  health.errors.push({ at: new Date().toISOString(), where: `${req.method} ${String(req.path || '').replace(/\d+/g, ':id').slice(0, 80)}`, message: String(err?.message || err).slice(0, 200) });
  if (health.errors.length > 20) health.errors.splice(0, health.errors.length - 20);
}

/** Runs every check. Each: { id, area, title, status: ok | warn | fail | info, detail, fix?: { action, label } }. */
export function systemCheck(db, { dataDir = null, health = {} } = {}) {
  const dbPath = db.prepare('PRAGMA database_list').all().find((d) => d.name === 'main')?.file || null;
  const out = [];
  const add = (area, id, title, status, detail, fix) => out.push({ area, id, title, status, detail, ...(fix ? { fix } : {}) });
  const t0 = Date.now();

  // ── Database ──────────────────────────────────────────
  const ic = integrity(db); health.integrity = ic;
  add('Database', 'integrity', 'Database structure', ic === 'ok' ? 'ok' : 'fail',
    ic === 'ok' ? 'The database file is sound.' : `The database reports damage: ${ic.slice(0, 200)}. Restore the newest backup from Settings › Backup and Recovery.`);
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length) {
    const by = {}; for (const r of fk) by[r.table] = (by[r.table] || 0) + 1;
    add('Database', 'links', 'Links between records', 'warn', `${pl(fk.length, 'record')} ${fk.length === 1 ? 'points' : 'point'} to something that no longer exists (${Object.entries(by).map(([t, n]) => `${t}: ${n}`).join(', ')}). They still open; restore a backup if something looks missing.`);
  } else add('Database', 'links', 'Links between records', 'ok', 'Every record points to records that exist.');
  try {
    const known = fs.readdirSync(path.join(ROOT, 'server', 'migrations')).filter((f) => f.endsWith('.sql') || f.endsWith('.cjs'));
    const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
    const pending = known.filter((f) => !applied.has(f)); const unknown = [...applied].filter((f) => !known.includes(f));
    if (pending.length) add('Database', 'schema', 'Database version', 'fail', `${pending.length === 1 ? '1 update was' : `${pending.length} updates were`} not applied (${pending.slice(0, 3).join(', ')}). Restart SYNCHRONIA; if this stays, restore a backup.`);
    else if (unknown.length) add('Database', 'schema', 'Database version', 'warn', `This database was updated by a newer SYNCHRONIA (${unknown.slice(0, 3).join(', ')}). Install the newest version so nothing is lost.`);
    else add('Database', 'schema', 'Database version', 'ok', `Up to date for SYNCHRONIA ${APP_VERSION} (${known.length} updates applied).`);
  } catch (e) { add('Database', 'schema', 'Database version', 'warn', `Could not be read: ${e.message}`); }
  const pages = db.prepare('PRAGMA page_count').get().page_count; const pageSize = db.prepare('PRAGMA page_size').get().page_size;
  const free = db.prepare('PRAGMA freelist_count').get().freelist_count;
  const total = pages * pageSize; const spare = free * pageSize;
  const bloated = spare > 32 * MB && spare > total * 0.3;
  add('Database', 'size', 'Database size', bloated ? 'warn' : 'ok',
    `${size(total)}${spare > MB ? `, of which ${size(spare)} is empty space left by removed records` : ''}.${bloated ? ' Optimising gives that space back and speeds up the app.' : ''}`,
    bloated ? { action: 'optimize', label: 'Optimise now' } : undefined);
  if (dbPath) {
    let wal = 0; try { wal = fs.statSync(`${dbPath}-wal`).size; } catch { /* no journal */ }
    const big = wal > 64 * MB;
    add('Database', 'journal', 'Save journal', big ? 'warn' : 'ok', big ? `The save journal has grown to ${size(wal)}. Tidying it folds the changes into the database.` : `Small (${wal ? size(wal) : 'empty'}); changes are folded in as you work.`,
      big ? { action: 'checkpoint', label: 'Tidy now' } : undefined);
  }

  // ── Storage ───────────────────────────────────────────
  if (dataDir) {
    try {
      const probe = path.join(dataDir, `.check-${process.pid}`); fs.writeFileSync(probe, 'ok'); fs.rmSync(probe);
      add('Storage', 'writable', 'Data folder', 'ok', `SYNCHRONIA can save in ${dataDir}.`);
    } catch (e) { add('Storage', 'writable', 'Data folder', 'fail', `SYNCHRONIA cannot write in ${dataDir} (${e.code || e.message}). Check that the drive is connected and not full or read-only.`); }
    try {
      const s = fs.statfsSync(dataDir); const avail = s.bavail * s.bsize;
      add('Storage', 'disk', 'Free disk space', avail < 300 * MB ? 'fail' : avail < 2048 * MB ? 'warn' : 'ok',
        avail < 300 * MB ? `Only ${size(avail)} free. Saving and backups may fail; free some space on this drive.` : avail < 2048 * MB ? `${size(avail)} free. Consider freeing space soon; backups need room.` : `${size(avail)} free.`);
    } catch { add('Storage', 'disk', 'Free disk space', 'info', 'Not available on this computer.'); }
    // Pictures (documents, moodboards, CV photographs) live beside the database
    let rows = []; try { rows = db.prepare('SELECT file FROM doc_images').all(); } catch { rows = []; }
    const dir = path.join(dataDir, 'doc-images');
    const missing = rows.filter(({ file }) => { const n = path.basename(String(file || '')); return PIC_RE.test(n) && !fs.existsSync(path.join(dir, n)); }).length;
    // Once a search of the backups (at start, or by "Bring them back") found none of them, offering it again would only fail again.
    const h = health.heal || health.pictures; const tried = !!h && !h.restored && h.missing >= missing;
    const are = missing === 1 ? 'is' : 'are';
    add('Storage', 'pictures', 'Pictures', missing ? 'warn' : 'ok',
      !missing ? (rows.length > 1 ? `All ${pl(rows.length, 'picture')} are in place.` : rows.length ? 'The picture is in place.' : 'No pictures yet.')
        : tried ? `${missing} of ${pl(rows.length, 'picture')} ${are} missing from the data folder and not in any backup, so ${missing === 1 ? 'it' : 'they'} cannot be brought back. Where ${missing === 1 ? 'it was' : 'they were'} used, add the picture again.`
          : `${missing} of ${pl(rows.length, 'picture')} ${are} missing from the data folder. Bringing them back copies them from the backups.`,
      missing && !tried ? { action: 'heal-pictures', label: 'Bring them back' } : undefined);
  }

  // ── Backups ───────────────────────────────────────────
  if (dataDir) {
    const list = listBackups(dataDir); const last = list[0];
    if (health.backup_error) add('Backups', 'backup', 'Automatic backups', 'fail', `The last automatic backup failed: ${health.backup_error}`, { action: 'backup', label: 'Back up now' });
    else if (!last) {
      // A new installation has nothing to keep yet: backups start by themselves once there is.
      let kept = 0;
      for (const r of Object.values(RESOURCES)) { try { kept += db.prepare(`SELECT COUNT(*) n FROM ${r.table} WHERE deleted_at IS NULL`).get().n; } catch { /* table missing */ } if (kept) break; }
      if (!kept) { try { kept = db.prepare('SELECT COUNT(*) n FROM moodboard_items WHERE deleted_at IS NULL').get().n; } catch { kept = 0; } }
      const empty = !kept;
      if (empty) add('Backups', 'backup', 'Automatic backups', 'info', 'None yet, because there is nothing to keep yet. Backups are made by themselves at every start and every six hours once you add something.');
      else add('Backups', 'backup', 'Automatic backups', 'warn', 'No backup yet. One is made at the next start or within six hours; you can make one now.', { action: 'backup', label: 'Back up now' });
    }
    else {
      const age = Date.now() - Date.parse(last.at);
      add('Backups', 'backup', 'Automatic backups', age > 3 * 86400e3 ? 'warn' : 'ok', `${pl(list.length, 'backup')}; the newest was made ${ago(age)} (${size(last.size_bytes)}).`, age > 86400e3 ? { action: 'backup', label: 'Back up now' } : undefined);
    }
    const cfg = getBackupCopy(dataDir);
    if (!cfg.dir) add('Backups', 'copy', 'Copy on another drive', 'info', 'Not set. Settings › Backup and Recovery can keep a copy in a cloud-synced folder (Google Drive, OneDrive) for other computers.');
    else {
      let okDir = false; try { okDir = fs.statSync(copyTarget(cfg.dir)).isDirectory(); } catch { okDir = false; }
      add('Backups', 'copy', 'Copy on another drive', !okDir || cfg.last_error ? 'warn' : 'ok', !okDir ? `The folder ${cfg.dir} cannot be reached (drive disconnected or renamed?).` : cfg.last_error ? `The last copy failed: ${cfg.last_error}` : `Copies go to ${cfg.dir}.`);
    }
  }

  // ── Search and records ────────────────────────────────
  try {
    const nIndex = db.prepare('SELECT COUNT(*) n FROM search_index').get().n; const nRows = db.prepare('SELECT COUNT(*) n FROM search_rows').get().n;
    let expected = 0; const stale = [];
    for (const r of Object.values(RESOURCES)) {
      const live = db.prepare(`SELECT COUNT(*) n FROM ${r.table} WHERE deleted_at IS NULL`).get().n;
      const indexed = db.prepare('SELECT COUNT(*) n FROM search_rows WHERE entity_type = ?').get(r.key).n;
      expected += live; if (live !== indexed) stale.push(`${r.label}: ${indexed} of ${live}`);
    }
    const bad = nIndex !== nRows || stale.length;
    add('Records', 'search', 'Search index', bad ? 'warn' : 'ok', bad ? `Search may miss records (${stale.slice(0, 3).join('; ') || 'index out of step'}). Rebuilding takes a few seconds.` : (expected ? `${pl(expected, 'record')}, all searchable.` : 'No records yet.'),
      bad ? { action: 'reindex', label: 'Rebuild search' } : undefined);
  } catch (e) { add('Records', 'search', 'Search index', 'warn', `Could not be checked: ${e.message}`, { action: 'reindex', label: 'Rebuild search' }); }
  try {
    // Moodboard lines whose ends were removed (they show as loose arrows)
    const loose = db.prepare(`SELECT COUNT(*) n FROM moodboard_items l WHERE l.kind = 'line' AND l.deleted_at IS NULL AND (
      (json_extract(l.data, '$.from') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM moodboard_items c WHERE c.id = json_extract(l.data, '$.from') AND c.deleted_at IS NULL)) OR
      (json_extract(l.data, '$.to') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM moodboard_items c WHERE c.id = json_extract(l.data, '$.to') AND c.deleted_at IS NULL)))`).get().n;
    const boards = db.prepare('SELECT COUNT(*) n FROM moodboards WHERE deleted_at IS NULL').get().n; const cards = db.prepare('SELECT COUNT(*) n FROM moodboard_items i JOIN moodboards b ON b.id = i.board_id WHERE i.deleted_at IS NULL AND b.deleted_at IS NULL').get().n;
    add('Records', 'moodboards', 'Moodboards', loose ? 'info' : 'ok', `${pl(boards, 'board')}, ${pl(cards, 'card')}.${loose ? ` ${pl(loose, 'line')} lost a card at one end; ${loose === 1 ? 'it stays' : 'they stay'} where ${loose === 1 ? 'it was' : 'they were'} drawn.` : ''}`);
  } catch { /* no moodboards yet */ }

  // ── This session ──────────────────────────────────────
  const errs = health.errors || [];
  const recent = errs.filter((e) => Date.now() - Date.parse(e.at) < 24 * 3600e3);
  add('App', 'errors', 'Unexpected errors', recent.length ? 'warn' : 'ok',
    recent.length ? `${pl(recent.length, 'unexpected error')} since the app started; the latest: “${recent[recent.length - 1].message}” (${recent[recent.length - 1].where}). Your data is not affected; if it repeats, note what you were doing.` : 'None since the app started.');
  const crashes = readCrashes(dataDir, 7);
  if (!crashes.length) add('App', 'crashes', 'Window crashes', 'ok', 'None in the last 7 days.');
  else {
    const last = crashes[crashes.length - 1]; const today = crashes.filter((c) => Date.parse(c.at) >= new Date().setHours(0, 0, 0, 0)).length;
    const still = crashes.length > 1;
    add('App', 'crashes', 'Window crashes', still ? 'warn' : 'info',
      `${still ? 'Still crashing: ' : ''}${pl(crashes.length, 'crash', 'crashes')} in the last 7 days${today ? ` (${today} today)` : ''}; the latest ${ago(Date.now() - Date.parse(last.at))}, when ${crashWords(last.what)}. `
      + `SYNCHRONIA reloaded the window each time and your saved work is safe.${still ? ' If it keeps happening, restart the computer, install the newest SYNCHRONIA, and note what you were doing when it happened. The full list is in logs/crashes.log in the data folder.' : ''}`);
  }
  if (health.restore) add('App', 'restore', 'Last restore', health.restore.ok === false ? 'fail' : 'info', health.restore.ok === false ? `A restore could not be applied: ${health.restore.error || 'unknown reason'}.` : `Restored from ${health.restore.file || 'a backup'} at the last start.`);
  if (health.pictures?.missing) add('App', 'pictures-start', 'Pictures at start', 'info', `${pl(health.pictures.missing, 'picture')} could not be found at start${health.pictures.restored ? `; ${health.pictures.restored} ${health.pictures.restored === 1 ? 'was' : 'were'} brought back from the backups` : ''}.`);
  const mem = process.memoryUsage().rss;
  const up = ago(process.uptime() * 1000).replace(' ago', '');
  add('App', 'memory', 'Memory in use', mem > 1536 * MB ? 'warn' : 'ok', `${size(mem)} by the data service, running for ${up}${mem > 1536 * MB ? '. Restarting SYNCHRONIA frees it.' : '.'}`);

  const counts = { ok: 0, warn: 0, fail: 0, info: 0 }; for (const c of out) counts[c.status]++;
  return { at: new Date().toISOString(), version: APP_VERSION, took_ms: Date.now() - t0, status: counts.fail ? 'fail' : counts.warn ? 'warn' : 'ok', counts, checks: out };
}

/** The repairs offered by the check. Each is safe at any time and reports what it did. */
export function systemFix(db, action, { dataDir = null, health = {} } = {}) {
  switch (action) {
    case 'optimize': { const before = db.prepare('PRAGMA page_count').get().page_count; db.exec('PRAGMA optimize; VACUUM;'); const after = db.prepare('PRAGMA page_count').get().page_count; const ps = db.prepare('PRAGMA page_size').get().page_size; return `Optimised: ${size(Math.max(0, before - after) * ps)} given back.`; }
    case 'checkpoint': db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); return 'The save journal is folded into the database.';
    case 'reindex': rebuildSearchIndex(db); return 'Search rebuilt.';
    case 'heal-pictures': { if (!dataDir) return 'Only in the desktop app.'; const r = healPictures(db, dataDir); health.heal = { at: new Date().toISOString(), ...r }; return { text: r.restored ? `${pl(r.restored, 'picture')} brought back${r.missing ? `; ${r.missing} could not be found in any backup` : ''}.` : `No picture could be brought back: ${r.missing === 1 ? 'it is' : 'they are'} not in any backup.`, partial: !!r.missing }; }
    case 'backup': { if (!dataDir) return 'Only in the desktop app.'; const b = backupNow(db, dataDir, 'manual'); health.backup_error = null; return `Backup written: ${b.file}.`; }
    default: return null;
  }
}
