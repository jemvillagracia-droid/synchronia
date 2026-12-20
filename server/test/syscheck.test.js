// System Check: every check runs and reports in plain words; problems are found (missing picture, stale search,
// empty space, unexpected errors) and each offered repair fixes them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-check-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const TOKEN = 'syscheck-test-token-'.padEnd(48, 's');
let server, base, db, cookie = '';
const health = {};
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const find = (r, id) => r.checks.find((c) => c.id === id);

before(async () => {
  db = openDatabase(path.join(tmp, 'synchronia.db'));
  server = createApp(db, { accessToken: TOKEN, dataDir: tmp, health }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  cookie = (await fetch(`${base}/open?token=${TOKEN}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  await call('PUT', '/profile', { full_name: 'Maria Santos' });
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('a healthy installation: every check runs, nothing fails', async () => {
  const r = (await call('GET', '/system/check')).body;
  for (const id of ['integrity', 'links', 'schema', 'size', 'journal', 'writable', 'disk', 'pictures', 'backup', 'copy', 'search', 'errors', 'memory']) assert.ok(find(r, id), `check ${id} runs`);
  assert.equal(find(r, 'integrity').status, 'ok');
  assert.equal(find(r, 'schema').status, 'ok');
  assert.equal(find(r, 'writable').status, 'ok');
  assert.equal(find(r, 'search').status, 'ok');
  assert.equal(r.counts.fail, 0, JSON.stringify(r.checks.filter((c) => c.status === 'fail')));
  for (const c of r.checks) { assert.ok(['ok', 'warn', 'fail', 'info'].includes(c.status)); assert.ok(c.detail.length > 3 && c.title && c.area); }
  // Nothing to keep yet: no backup is not a problem, and nothing reads "(s)"
  assert.equal(find(r, 'backup').status, 'info', 'an empty installation is not warned');
  assert.equal(find(r, 'backup').fix, undefined);
  assert.ok(!r.checks.some((c) => /\(s\)/.test(c.detail)), r.checks.map((c) => c.detail).filter((d) => /\(s\)/.test(d)).join(' | '));
  // Once there is something to keep, a missing backup is worth a look, with a way to make one
  await call('POST', '/records/courses', { code: 'EDUC 101', title: 'Foundations of Education', units: 3 });
  const r2 = (await call('GET', '/system/check')).body;
  assert.equal(find(r2, 'backup').status, 'warn', 'no backup yet');
  assert.equal(find(r2, 'backup').fix.action, 'backup');
});

test('problems are found and the repairs fix them', async () => {
  // A backup
  let f = (await call('POST', '/system/check/fix', { action: 'backup' })).body;
  assert.match(f.done, /Backup written/); assert.equal(find(f.check, 'backup').status, 'ok');
  // Search out of step
  assert.equal((await call('POST', '/records/education', { degree: 'Master of Arts in Education', institution: 'State University', graduation_date: '2024-06-15' })).status, 201);
  db.exec('DELETE FROM search_rows; DELETE FROM search_index;');
  let r = (await call('GET', '/system/check')).body;
  assert.equal(find(r, 'search').status, 'warn'); assert.equal(find(r, 'search').fix.action, 'reindex');
  f = (await call('POST', '/system/check/fix', { action: 'reindex' })).body;
  assert.equal(find(f.check, 'search').status, 'ok', find(f.check, 'search').detail);
  // A missing picture: brought back from the backup copy of pictures
  const name = 'a'.repeat(32) + '.png';
  fs.mkdirSync(path.join(tmp, 'backups', 'doc-images'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'backups', 'doc-images', name), 'png');
  const cols = db.prepare('PRAGMA table_info(doc_images)').all();
  const vals = Object.fromEntries(cols.filter((c) => c.notnull && c.dflt_value == null && !c.pk).map((c) => [c.name, c.name === 'file' ? `doc-images/${name}` : c.type.includes('INT') ? 1 : 'x']));
  vals.file = `doc-images/${name}`; if ('mime' in vals) vals.mime = 'image/png';
  db.prepare(`INSERT INTO doc_images (${Object.keys(vals).join(',')}) VALUES (${Object.keys(vals).map(() => '?').join(',')})`).run(...Object.values(vals));
  r = (await call('GET', '/system/check')).body;
  assert.equal(find(r, 'pictures').status, 'warn', find(r, 'pictures').detail);
  f = (await call('POST', '/system/check/fix', { action: 'heal-pictures' })).body;
  assert.match(f.done, /1 picture/); assert.equal(find(f.check, 'pictures').status, 'ok');
  // Optimise and tidy always work
  assert.match((await call('POST', '/system/check/fix', { action: 'optimize' })).body.done, /Optimised/);
  assert.match((await call('POST', '/system/check/fix', { action: 'checkpoint' })).body.done, /journal/);
  // Unknown repairs are refused
  assert.equal((await call('POST', '/system/check/fix', { action: 'rm -rf' })).status, 422);
  // Unexpected errors are counted
  health.errors = [{ at: new Date().toISOString(), where: 'GET /x', message: 'boom' }];
  r = (await call('GET', '/system/check')).body;
  assert.equal(find(r, 'errors').status, 'warn'); assert.match(find(r, 'errors').detail, /boom/);
  assert.equal(r.status, 'warn');
});

test('window crashes from the crash log are noted: none, one, and still crashing', async () => {
  const log = path.join(tmp, 'logs', 'crashes.log');
  fs.rmSync(log, { force: true });
  let c = find((await call('GET', '/system/check')).body, 'crashes');
  assert.equal(c.status, 'ok'); assert.match(c.detail, /None in the last 7 days/);
  assert.equal((await call('GET', '/system/status')).body.crashes_today, 0);

  fs.mkdirSync(path.dirname(log), { recursive: true });
  const old = new Date(Date.now() - 10 * 86400e3).toISOString();
  fs.writeFileSync(log, `${old} window crashed (exit code 2)\nnot a log line\n${new Date().toISOString()} window crashed (exit code 2)\n`);
  c = find((await call('GET', '/system/check')).body, 'crashes');
  assert.equal(c.status, 'info', 'one crash is noted, an older one is ignored'); assert.match(c.detail, /^1 crash in the last 7 days \(1 today\).*the window crashed/);
  assert.doesNotMatch(c.detail, /Still crashing/);

  fs.appendFileSync(log, `${new Date().toISOString()} window not responding, reloaded\n${new Date().toISOString()} window oom (exit code 9)\n`);
  c = find((await call('GET', '/system/check')).body, 'crashes');
  assert.equal(c.status, 'warn'); assert.match(c.detail, /^Still crashing: 3 crashes in the last 7 days \(3 today\).*ran out of memory.*logs\/crashes\.log/);
  assert.equal((await call('GET', '/system/status')).body.crashes_today, 3);
  fs.rmSync(log, { force: true });
});
