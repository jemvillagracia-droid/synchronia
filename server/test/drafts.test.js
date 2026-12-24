// Drafts of unsaved form text: kept per user, replaced in place, listed newest first, cleared on request,
// validated (key, data shape, size) and dropped after 30 days.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-drafts-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const TOKEN = 'drafts-test-token-'.padEnd(48, 'd');
let server, base, db, cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
before(async () => {
  db = openDatabase(':memory:');
  server = createApp(db, { accessToken: TOKEN }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  cookie = (await fetch(`${base}/open?token=${TOKEN}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('a draft is saved, read back, replaced in place and listed without its contents', async () => {
  assert.equal((await call('GET', '/drafts/record:trainings:new')).body, null);
  assert.equal((await call('PUT', '/drafts/record:trainings:new', { label: 'Training', type: 'trainings', id: null, data: { title: 'Leadership seminar' } })).status, 200);
  assert.equal((await call('PUT', '/drafts/record:trainings:new', { label: 'Training', type: 'trainings', id: null, data: { title: 'Leadership seminar II', hours: 8 } })).status, 200);
  const d = (await call('GET', '/drafts/record:trainings:new')).body;
  assert.deepEqual(d.data, { title: 'Leadership seminar II', hours: 8 });
  assert.equal(d.type, 'trainings'); assert.equal(d.id, null); assert.ok(d.at);
  await call('PUT', '/drafts/gestalt', { label: 'Gestalt Insight', data: { title: 'Idea' } });
  const list = (await call('GET', '/drafts')).body;
  assert.equal(list.length, 2); assert.equal(list[0].key, 'gestalt'); assert.equal(list[0].data, undefined);
});

test('a draft is removed when cleared', async () => {
  await call('DELETE', '/drafts/gestalt');
  assert.equal((await call('GET', '/drafts/gestalt')).body, null);
  assert.deepEqual((await call('GET', '/drafts')).body.map((x) => x.key), ['record:trainings:new']);
});

test('bad keys, bad data and oversized drafts are refused', async () => {
  assert.equal((await call('PUT', '/drafts/Bad%20Key', { label: 'x', data: {} })).status, 422);
  assert.equal((await call('PUT', '/drafts/ok', { label: 'x', data: 'text' })).status, 422);
  assert.equal((await call('PUT', '/drafts/ok', { label: 'x', data: [1] })).status, 422);
  assert.equal((await call('PUT', '/drafts/ok', { label: 'x', data: { t: 'x'.repeat(61_000_000) } })).status, 413);
});

test('drafts older than 30 days are dropped', async () => {
  await call('PUT', '/drafts/old', { label: 'Old', data: { a: 1 } });
  db.prepare("UPDATE drafts SET updated_at = '2020-01-01T00:00:00.000Z' WHERE key = 'old'").run();
  assert.ok(!(await call('GET', '/drafts')).body.some((x) => x.key === 'old'));
});
