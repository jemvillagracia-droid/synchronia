// Literature matrix (fields shown, custom fields, coding status, year filter, exports) and the instrument
// validation register (filed by year, the current year always listed, exports per year).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-matrix-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const TOKEN = 'matrix-test-token-'.padEnd(48, 'm');
let server, base, db, cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
before(async () => {
  db = openDatabase(path.join(tmp, 'synchronia.db'));
  server = createApp(db, { accessToken: TOKEN, dataDir: tmp }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  cookie = (await fetch(`${base}/open?token=${TOKEN}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  await call('PUT', '/profile', { full_name: 'Maria Santos' });
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const xlsxRows = async (id, sheet) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.resolve(tmp, db.prepare('SELECT file_path FROM reports WHERE id = ?').get(id).file_path)); const ws = sheet ? wb.getWorksheet(sheet) : wb.worksheets[0]; const out = []; ws.eachRow((r) => out.push(r.values.slice(1).map((v) => (v == null ? '' : String(v))))); return { out, sheets: wb.worksheets.map((w) => w.name) }; };

test('matrix: default fields, coding status follows the shown fields, custom fields and year filter', async () => {
  let m = (await call('GET', '/research/literature/matrix')).body;
  assert.deepEqual(m.columns.filter((c) => c.visible).map((c) => c.key), ['sample', 'design', 'measures', 'findings', 'limitations', 'relevance']);
  const a = (await call('POST', '/records/literature', { title: 'Procedural justice and recidivism', authors: 'Penner, Erika', year: '2014', sample: '92 youth on probation', design: 'Prospective longitudinal', measures: 'Procedural justice; Legitimacy', findings: 'Predicted offending at 3 months', limitations: 'Small sample', relevance: 'Measures for my scale' })).body;
  const b = (await call('POST', '/records/literature', { title: 'Adolescent contact', year: '2023', sample: 'Two multisite studies' })).body;
  await call('POST', '/records/literature', { title: 'Not yet read', year: '2023' });
  let list = (await call('GET', '/research/literature')).body;
  const st = Object.fromEntries(list.items.map((l) => [l.title, l.coding]));
  assert.deepEqual(st, { 'Procedural justice and recidivism': 'fully_coded', 'Adolescent contact': 'in_progress', 'Not yet read': 'not_started' });
  assert.deepEqual(list.years, ['2023', '2014']);
  assert.equal((await call('GET', '/research/literature?year=2023')).body.items.length, 2);

  // A custom field makes the coded source "in progress" until it is filled
  const cols = m.columns.map((c) => ({ ...c })); cols.push({ label: 'Reliability reported', custom: true, visible: true });
  m = (await call('PUT', '/research/literature/matrix', { columns: cols })).body;
  const custom = m.columns.find((c) => c.custom); assert.equal(custom.key, 'c_reliability_reported');
  assert.equal((await call('GET', '/research/literature')).body.items.find((l) => l.id === a.id).coding, 'in_progress');
  const p = await call('PATCH', `/records/literature/${a.id}`, { custom_json: { c_reliability_reported: 'α = .89' } });
  assert.equal(p.status, 200);
  list = (await call('GET', '/research/literature')).body;
  assert.equal(list.items.find((l) => l.id === a.id).coding, 'fully_coded');
  assert.equal(list.items.find((l) => l.id === a.id).custom_json.c_reliability_reported, 'α = .89');
  // Hiding a field takes it out of the status
  m = (await call('PUT', '/research/literature/matrix', { columns: m.columns.map((c) => (c.key === 'sample' ? c : { ...c, visible: false })) })).body;
  assert.equal((await call('GET', '/research/literature')).body.items.find((l) => l.id === b.id).coding, 'fully_coded');
  assert.equal((await call('PUT', '/research/literature/matrix', { columns: m.columns.map((c) => ({ ...c, visible: false })) })).status, 422);
  assert.equal((await call('PUT', '/research/literature/matrix', { columns: [{ label: '', custom: true }] })).status, 422);
  // Back to the defaults
  m = (await call('PUT', '/research/literature/matrix', { columns: null })).body;
  assert.equal(m.columns.filter((c) => c.visible).length, 6);
  // Search covers measures
  assert.equal((await call('GET', '/research/literature?q=Legitimacy')).body.items.length, 1);
});

test('matrix export follows the shown fields and lists measures one per line', async () => {
  const r = await call('POST', '/research/literature/matrix/export', { format: 'xlsx' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const { out } = await xlsxRows(r.body.id);
  assert.deepEqual(out[0], ['Reference (APA 7th)', 'Year', 'Sample', 'Design', 'Measures', 'Key findings', 'Limitations', 'Relevance to my research', 'Coding status', 'DOI / link'].slice(0, out[0].length));
  const row = out.find((x) => /Procedural justice/.test(x[0]));
  assert.equal(row[4], 'Procedural justice\nLegitimacy');
  const w = await call('POST', '/research/literature/matrix/export', { format: 'docx' });
  assert.equal(w.status, 201, JSON.stringify(w.body));
});

test('validation register: filed by year, the current year always listed, validated input, exports per year', async () => {
  const thisYear = new Date().getFullYear();
  let reg = (await call('GET', '/research/validations')).body;
  assert.deepEqual(reg.years, [{ year: thisYear, count: 0 }]);
  const add = (v) => call('POST', '/records/instrument_validations', v);
  assert.equal((await add({ instrument: 'No year' })).status, 422);
  assert.equal((await add({ year: 2024, instrument: 'X', role: 'boss' })).status, 422);
  const v1 = await add({ year: 2024, instrument: 'Academic Resilience Scale', acronym: 'ARS-30', developer: 'Cassidy (2016)', construct: 'Academic resilience', language: 'Filipino', items_count: 30,
    validation_types: 'Translation and back-translation; Content validity; CFA; Internal consistency', role: 'lead_psychometrician', sample_size: 412, population: 'Senior high school students',
    methods: 'CFA (WLSMV)', reliability: 'α = .91; ω = .92', validity_evidence: 'CFI = .95, RMSEA = .05', status: 'completed', end_date: '2024-11-30' });
  assert.equal(v1.status, 201, JSON.stringify(v1.body));
  await add({ year: 2025, instrument: 'Teacher Burnout Inventory', validation_types: 'Content validity', role: 'expert_validator', status: 'completed' });
  await add({ year: 2025, instrument: 'Career Adaptability Scale', role: 'co_validator', status: 'ongoing' });
  reg = (await call('GET', '/research/validations')).body;
  assert.deepEqual(reg.years.map((y) => [y.year, y.count]), [[thisYear, 0], [2025, 2], [2024, 1]].filter(([y]) => y !== 2025 || thisYear !== 2025).sort((a, b) => b[0] - a[0]).map((x) => (x[0] === thisYear && thisYear === 2025 ? [2025, 2] : x)));
  assert.equal(reg.total, 3);
  const y25 = (await call('GET', '/research/validations?year=2025')).body;
  assert.deepEqual(y25.items.map((v) => v.instrument), ['Career Adaptability Scale', 'Teacher Burnout Inventory']);
  assert.equal((await call('GET', '/research/validations?year=abc')).status, 422);

  const x = await call('POST', '/research/validations/export', { format: 'xlsx' });
  assert.equal(x.status, 201, JSON.stringify(x.body));
  const { out, sheets } = await xlsxRows(x.body.id, '2024');
  assert.ok(sheets.includes('2024') && sheets.includes('2025'), sheets.join(','));
  assert.equal(out[1][1], 'Academic Resilience Scale (ARS-30)'); assert.equal(out[1][7], 'Lead psychometrician'); assert.equal(out[1][9], 'N = 412, Senior high school students');
  const one = await call('POST', '/research/validations/export', { format: 'docx', year: 2025 });
  assert.equal(one.status, 201, JSON.stringify(one.body));
  assert.match(one.body.file_name, /2025/);
});

test('research statistics: counts per area and per year, undated kept apart', async () => {
  const y = new Date().getFullYear();
  const mk = async (t, b) => { const r = await call('POST', `/records/${t}`, b); assert.equal(r.status, 201, `${t}: ${JSON.stringify(r.body)}`); };
  await call('POST', '/records/research_projects', { title: 'P1', start_date: `${y}-02-01` });
  await call('POST', '/records/research_projects', { title: 'P2' });
  await mk('publications', { authors: 'Santos, M.', title: 'Pub A', publication_date: `${y}-05`, status: 'published' });
  await mk('publications', { authors: 'Santos, M.', title: 'Pub B', publication_date: `${y - 1}`, status: 'published' });
  await mk('publications', { authors: 'Santos, M.', title: 'Pub C' });
  await mk('presentations', { title: 'Talk', conference: 'PAP Convention', presentation_date: `${y}-03-03` });
  await mk('research_submissions', { title: 'S1', status: 'accepted' });
  await mk('research_submissions', { title: 'S2', status: 'rejected' });
  await mk('research_submissions', { title: 'S3', status: 'under_review' });
  const r = await call('GET', '/research/stats');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body;
  assert.equal(s.year, y); assert.equal(s.years.length, 6);
  assert.equal(s.projects.total, 2); assert.equal(s.projects.started.per_year[0].count, 1); assert.equal(s.projects.started.undated, 1);
  assert.equal(s.publications.total, 3); assert.equal(s.this_year.publications, 1); assert.equal(s.last_year.publications, 1); assert.equal(s.publications.undated, 1);
  assert.equal(s.presentations.total, 1); assert.equal(s.this_year.presentations, 1);
  assert.equal(s.submissions.total, 3); assert.equal(s.submissions.decided, 2); assert.equal(s.submissions.accepted, 1); assert.equal(s.submissions.in_review, 1);
  assert.equal(s.literature.total, 3); assert.equal(s.literature.fully_coded + s.literature.in_progress + s.literature.not_started, 3);
  assert.equal(s.validations.total, 3); assert.equal(s.validations.completed, 2); assert.equal(s.validations.participants, 412);
  assert.equal(s.validations.per_year.find((x) => x.year === 2024)?.count, 1);
  assert.deepEqual(s.validations.by_role.map((x) => x.label).sort(), ['Co-validator', 'Expert validator', 'Lead psychometrician']);
  assert.equal(s.validations.by_type.find((x) => x.label === 'Content validity').count, 2);
});
