// Importing references (RIS, BibTeX) and repeating tasks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-refimp-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { readReferences, latex } = await import('../src/research/refimport.js');
const { nextDue } = await import('../src/repo.js');
const { exchange } = await import('../src/research/cite.js');

const TOKEN = 'refimport-test-token-'.padEnd(48, 'r');
let server, base, db, cookie = '';
async function call(method, url, body) {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, { method, headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', 'X-Synchronia': '1', Cookie: cookie }, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
const read = (s) => readReferences(Buffer.from(s));
before(async () => {
  db = openDatabase(':memory:');
  server = createApp(db, { accessToken: TOKEN }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  cookie = (await fetch(`${base}/open?token=${TOKEN}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const RIS = [
  'TY  - JOUR', 'AU  - Reyes, Ana C.', 'AU  - dela Cruz, Juan', 'TI  - Burnout among Filipino teachers', 'T2  - Philippine Journal of Psychology', 'PY  - 2021/03/14/', 'VL  - 12', 'IS  - 3', 'SP  - 45', 'EP  - 60',
  'DO  - https://doi.org/10.1000/pjp.2021.3', 'AB  - First line of the abstract', 'that continues on a second line.', 'KW  - burnout', 'KW  - teachers', 'ER  - ', '',
  'TY  - CHAP', 'A1  - Santos, Maria', 'T1  - Scale adaptation', 'BT  - Handbook of Testing', 'A2  - Lim, Jose', 'Y1  - 2018', 'SP  - 101-120', 'PB  - UP Press', 'CY  - Quezon City', 'ER  - ', '',
  'TY  - BOOK', 'AU  - World Health Organization', 'TI  - Guidelines on mental health at work', 'PY  - 2022', 'PB  - WHO', 'ER  - ',
].join('\r\n');

test('RIS: types, people, dates, pages, wrapped lines', () => {
  const r = read(RIS);
  assert.equal(r.format, 'RIS');
  const [a, b, c] = r.items;
  assert.deepEqual(a, { item_type: 'journal_article', title: 'Burnout among Filipino teachers', authors: 'Reyes, Ana C.; dela Cruz, Juan', year: '2021', source: 'Philippine Journal of Psychology', volume: '12', issue: '3', pages: '45-60',
    doi: '10.1000/pjp.2021.3', abstract: 'First line of the abstract that continues on a second line.', tags: 'burnout, teachers' });
  assert.equal(b.item_type, 'book_chapter'); assert.equal(b.source, 'Handbook of Testing'); assert.equal(b.editors, 'Lim, Jose'); assert.equal(b.pages, '101-120'); assert.equal(b.place, 'Quezon City');
  assert.equal(c.item_type, 'book'); assert.equal(c.authors, 'World Health Organization'); assert.equal(c.source, undefined);
});

test('BibTeX: accents, name forms, strings, nested braces, damaged entries', () => {
  const r = read(String.raw`% exported
@string{pjp = "Philippine Journal of Psychology"}
@comment{ignored @article{x, title={no}} }
@article{garcia2020,
  title = {The {DASS-21} in {F}ilipino students: 50\% reliability \& more},
  author = {Garc{\'\i}a, Jos{\'e} and Ana Mar{\'i}a de la Pe{\~n}a and {World Health Organization} and others},
  journal = pjp # { Supplement}, year = 2020, month = jan, volume={4}, number="2", pages={10--22},
  doi={10.1000/abc_1}, url = {https://example.org/a_b?x=1&y=2}, keywords = {stress, students}
}
@article{broken, title = {Never closed, year = 2019
@phdthesis{s19, author="Mu{\"n}oz, Jr., Carlo", title="A thesis", school="De La Salle University", address={Manila}, year={2019}}
@misc{w, title={A page}, howpublished={\url{https://example.org/p}}, note={Accessed 2024-02-03}, year={2024}}
@online{z, title={Main}, subtitle={Sub}, date={2023-05-01}, url={https://example.org/z}, urldate={2023-06-07}, organization={APA}}`);
  const [a, t, w, z] = r.items;
  assert.equal(r.items.length, 4); assert.equal(r.broken, 1);
  assert.equal(a.title, 'The DASS-21 in Filipino students: 50% reliability & more');
  assert.equal(a.authors, 'García, José; de la Peña, Ana María; World Health Organization');
  assert.equal(a.source, 'Philippine Journal of Psychology Supplement'); assert.equal(a.pages, '10-22'); assert.equal(a.issue, '2'); assert.equal(a.doi, '10.1000/abc_1'); assert.equal(a.url, 'https://example.org/a_b?x=1&y=2');
  assert.equal(t.item_type, 'thesis'); assert.equal(t.publisher, 'De La Salle University'); assert.equal(t.place, 'Manila'); assert.match(t.authors, /Jr\., Carlo$/);
  assert.equal(w.item_type, 'web'); assert.equal(w.url, 'https://example.org/p'); assert.equal(w.accessed, '2024-02-03');
  assert.equal(z.title, 'Main: Sub'); assert.equal(z.year, '2023'); assert.equal(z.accessed, '2023-06-07'); assert.equal(z.source, 'APA');
  assert.equal(latex(String.raw`\"{o} \c{c} \v{s} \o{} na\"ive`), 'ö ç š ø naïve');
  assert.equal(latex(String.raw`\textit{Homo sapiens} --- x`), 'Homo sapiens — x');
});

test('what SYNCHRONIA exports comes back the same', () => {
  const l = { id: 1, item_type: 'journal_article', title: 'Café & 100% “quotes”', authors: 'Peña, Ana María; Cruz, Juan', year: '2020', source: 'J. Test', volume: '1', issue: '2', pages: '3-9', doi: '10.1000/x_y', url: 'https://example.org/a_b' };
  for (const f of ['ris', 'bibtex', 'biblatex']) {
    const [b] = read(exchange([l], f)).items;
    for (const k of ['item_type', 'title', 'authors', 'year', 'source', 'volume', 'issue', 'pages', 'doi', 'url']) assert.equal(b[k], l[k], `${f} ${k}`);
  }
});

test('old Windows encoding is read; other files are refused plainly', () => {
  assert.equal(readReferences(Buffer.from('TY  - JOUR\r\nTI  - Peña\r\nER  - \r\n', 'latin1')).items[0].title, 'Peña');
  assert.equal(readReferences(Buffer.from('\uFEFFTY  - JOUR\nTI  - Peña\nER  - \n', 'utf16le')).items[0].title, 'Peña');
  assert.throws(() => read('hello, me@example.org {x}'), /No references were found/);
  assert.throws(() => read(''), /empty/);
});

test('import: preview writes nothing, existing ones are skipped, a project links them all', async () => {
  const project = (await call('POST', '/records/research_projects', { title: 'Burnout study' })).body;
  await call('POST', '/records/literature', { item_type: 'journal_article', title: 'BURNOUT among Filipino Teachers!', year: '2021', findings: 'mine' });
  const file = Buffer.from(`${RIS}\r\n\r\n${RIS.slice(RIS.indexOf('TY  - BOOK'))}\r\nTY  - JOUR\r\nAU  - Nobody, X.\r\nER  - \r\n`);
  const pre = await call('POST', '/research/literature/import', file);
  assert.equal(pre.status, 200, JSON.stringify(pre.body));
  assert.deepEqual([pre.body.total, pre.body.added, pre.body.existing, pre.body.untitled], [5, 2, 2, 1]);
  assert.deepEqual(pre.body.rows.map((r) => r.status), ['existing', 'new', 'new', 'repeated', 'untitled']);
  assert.equal(db.prepare('SELECT count(*) n FROM literature').get().n, 1);
  const done = await call('POST', `/research/literature/import?commit=1&project_id=${project.id}`, file);
  assert.equal(done.status, 201, JSON.stringify(done.body)); assert.equal(done.body.added, 2);
  assert.equal(db.prepare('SELECT count(*) n FROM literature').get().n, 3);
  assert.equal(db.prepare('SELECT count(*) n FROM research_project_literature WHERE project_id = ?').get(project.id).n, 3);
  assert.equal(db.prepare("SELECT findings FROM literature WHERE title LIKE 'BURNOUT%'").get().findings, 'mine');
  const again = await call('POST', '/research/literature/import?commit=1', file);
  assert.equal(again.body.added, 0);
  assert.equal((await call('POST', '/research/literature/import?project_id=9999', file)).status, 404);
  assert.equal((await call('POST', '/research/literature/import', Buffer.from('nothing'))).status, 422);
});

test('import: 5,000 references in a few seconds', async () => {
  const big = Buffer.from(Array.from({ length: 5000 }, (_, i) => `@article{k${i}, title={Study number ${i} of many things}, author={Cruz, Ana}, year={2001}, doi={10.5555/n.${i}}}`).join('\n'));
  const t = Date.now(); const r = await call('POST', '/research/literature/import?commit=1', big);
  assert.equal(r.body.added, 5000); assert.ok(Date.now() - t < 20000, `${Date.now() - t} ms`);
});

test('next due date: month ends, leap years, late tasks', () => {
  assert.equal(nextDue('2026-01-31', 'monthly', null, '2026-01-31'), '2026-02-28');
  assert.equal(nextDue('2026-02-28', 'monthly', 31, '2026-02-28'), '2026-03-31');
  assert.equal(nextDue('2024-02-29', 'yearly', 29, '2024-02-29'), '2025-02-28');
  assert.equal(nextDue('2026-12-28', 'weekly', null, '2026-12-20'), '2027-01-04');
  assert.equal(nextDue('2026-08-31', 'every_semester', null, '2026-08-31'), '2027-02-28');
  assert.equal(nextDue('2026-01-05', 'weekly', null, '2026-03-04'), '2026-03-09', 'done late: the next one is not already overdue');
});

test('a repeating task: done makes the next, once; reopening takes it back; alerts follow', async () => {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const none = await call('POST', '/records/tasks', { title: 'X', repeats: 'weekly' });
  assert.equal(none.status, 422); assert.ok(none.body.details.due_date);
  const a = (await call('POST', '/records/tasks', { title: 'Submit report', repeats: 'weekly', due_date: day(0), is_deadline: true, priority: 'high', notes: 'n', module: 'research' })).body;
  assert.equal((await call('PATCH', `/records/tasks/${a.id}`, { due_date: null })).status, 422);
  const d = (await call('PATCH', `/records/tasks/${a.id}`, { status: 'done' })).body;
  assert.equal(d.repeat_next.due_date, day(7));
  const b = (await call('GET', `/records/tasks/${d.repeat_next.id}`)).body;
  assert.deepEqual([b.title, b.status, b.repeats, b.is_deadline, b.priority, b.notes, b.module], ['Submit report', 'open', 'weekly', true, 'high', 'n', 'research']);
  const live = () => db.prepare("SELECT count(*) n FROM tasks WHERE title = 'Submit report' AND deleted_at IS NULL").get().n;
  await call('PATCH', `/records/tasks/${a.id}`, { status: 'done', notes: 'again' }); assert.equal(live(), 2);
  const due = await call('POST', '/deadline-alerts', {}); assert.match(JSON.stringify(due.body), /Submit report/);
  await call('PATCH', `/records/tasks/${a.id}`, { status: 'open' }); assert.equal(live(), 1, 'a mistaken tick is undone');
  const e = (await call('PATCH', `/records/tasks/${a.id}`, { status: 'done' })).body; assert.equal(live(), 2);
  await call('PATCH', `/records/tasks/${e.repeat_next.id}`, { notes: 'edited' });
  await call('PATCH', `/records/tasks/${a.id}`, { status: 'open' }); assert.equal(live(), 2, 'an edited next task is kept');
  await call('PATCH', `/records/tasks/${a.id}`, { status: 'done' }); assert.equal(live(), 2, 'and not made twice');
  await call('PATCH', `/records/tasks/${e.repeat_next.id}`, { repeats: 'none' });
  const stop = (await call('PATCH', `/records/tasks/${e.repeat_next.id}`, { status: 'done' })).body; assert.equal(stop.repeat_next, undefined);
});

test('a repeat is stopped by clearing the field, and can be set in Gestalt Insight', async () => {
  const t = await call('POST', '/capture', { kind: 'task', title: 'Monthly DTR', due_date: '2030-01-31', repeats: 'monthly' });
  assert.equal(t.body.repeats, 'monthly');
  assert.equal((await call('POST', '/capture', { kind: 'task', title: 'No date', repeats: 'monthly' })).status, 422);
  assert.equal((await call('PATCH', `/records/tasks/${t.body.id}`, { repeats: null })).body.repeats, 'none');
});

test('training hours: your own target, and a year that starts in any month', async () => {
  const now = new Date(); const ym = (n) => { const d = new Date(now.getFullYear(), now.getMonth() + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const cpd = async () => { const n = (await call('GET', '/nexus')).body; return { ...n.command.sync.areas.find((a) => a.key === 'cpd'), pd: n.pd }; };
  for (const [m, hours] of [[0, 10], [-2, 20], [-3, 100]]) await call('POST', '/records/trainings', { title: `T${m}`, start_date: `${ym(m)}-01`, hours });
  const start = Number(ym(-2).slice(5));
  let p = await call('PUT', '/preferences', { training_target: 60, training_year_start: start });
  if (p.status === 404) p = await call('PATCH', '/preferences', { training_target: 60, training_year_start: start });
  assert.equal(p.status, 200, JSON.stringify(p.body)); assert.equal(p.body.training_target, 60);
  const c = await cpd();
  assert.equal(c.value, 50, 'two months ago to now is 30 of 60; the month before the start is last year');
  assert.equal(c.pd.year_hours, 30); assert.deepEqual(c.chart.items.map((i) => i.value), [20, 0, 10]);
  await call('POST', '/records/trainings', { title: 'Year only', start_date: ym(-2).slice(0, 4), hours: 6 });
  assert.equal((await cpd()).pd.year_hours, 36);
  for (const bad of [{ training_target: 0 }, { training_target: 'x' }, { training_year_start: 13 }]) assert.ok([404, 422].includes((await call('PUT', '/preferences', bad)).status));
});
