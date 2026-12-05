// UHD QA: Research Development at 100,000 entries (projects, literature, milestones, documents/sections) plus 100,000
// autosave writing sessions on one section, all through the real API. Times every Research screen's data call.
//   node scripts/qa/research-scale.mjs [total]   → prints timings, exits 1 if anything fails or exceeds its budget
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-rscale-')); process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../../server/src/db.js'); const { createApp } = await import('../../server/src/app.js');
const TOKEN = 'qa-access-token-'.padEnd(48, 'q'); const db = openDatabase(path.join(tmp, 'r.db'));
const server = createApp(db, { accessToken: TOKEN }).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/api`; let cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await res.text(); let b; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, bytes: t.length };
}
await call('GET', `/open?token=${TOKEN}&next=/`);
const TOTAL = Number(process.argv[2] || 100000);
const plan = { projects: Math.round(TOTAL * 0.4), literature: Math.round(TOTAL * 0.3), milestones: Math.round(TOTAL * 0.25), documents: Math.round(TOTAL * 0.01) }; // documents ×5 sections ≈ 5%
const W = ['learning analytics', 'formative assessment', 'Ñoño pedagogy', 'outcomes-based education', 'teacher efficacy', 'blended learning', '日本語 corpus', 'rubric reliability', 'student engagement', 'curriculum mapping'];
const errors = []; const seedTime = {};
async function seed(label, n, mk, conc = 25) {
  const t0 = performance.now(); let ok = 0; const ids = [];
  for (let i = 0; i < n; i += conc) {
    const rs = await Promise.all(Array.from({ length: Math.min(conc, n - i) }, (_, k) => mk(i + k)));
    for (const r of rs) { if (r.status < 300) { ok++; ids.push(r.body?.id ?? r.body?.literature?.id ?? r.body?.document?.id); } else if (errors.length < 30) errors.push(`${label}: ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`); }
    if (i && i % 10000 < conc) process.stdout.write(`  ${label} ${i}/${n} (${((performance.now() - t0) / 1000).toFixed(0)}s)\n`);
  }
  seedTime[label] = { n: ok, s: +((performance.now() - t0) / 1000).toFixed(1) }; return ids;
}
const STAGES = ['idea', 'question', 'proposal', 'data_collection', 'analysis', 'writing', 'completed'];
const projects = await seed('projects', plan.projects, (i) => call('POST', '/records/research_projects', { title: `${W[i % 10]} study ${i}`, research_area: W[(i * 3) % 10], tags: W[(i * 7) % 10] }));
const lit = await seed('literature', plan.literature, (i) => call('POST', '/research/literature', { title: `${W[i % 10]}: evidence from cohort ${i}`, authors: `Santos, M.; Cruz, J. ${i}`, year: String(1995 + (i % 30)), theme: W[(i * 3) % 10], doi: i % 2 ? `10.5555/qa.${i}` : undefined, project_id: i % 50 === 0 ? projects[i % projects.length] : undefined }));
const ms = await seed('milestones', plan.milestones, (i) => call('POST', '/records/research_milestones', { project_id: projects[i % projects.length], title: `Milestone ${i}`, due_date: `2027-0${1 + (i % 9)}-1${i % 9}`, status: i % 3 ? 'pending' : 'done' }));
const docs = await seed('documents', plan.documents, (i) => call('POST', '/research/documents', { project_id: projects[i % projects.length], kind: ['proposal', 'manuscript', 'concept_paper'][i % 3] }), 10);
const counts = db.prepare("SELECT (SELECT COUNT(*) FROM research_projects) p, (SELECT COUNT(*) FROM literature) l, (SELECT COUNT(*) FROM research_milestones) m, (SELECT COUNT(*) FROM research_documents) d, (SELECT COUNT(*) FROM research_sections) s").get();
const entries = counts.p + counts.l + counts.m + counts.d + counts.s;
console.log(`research entries stored: ${entries} (projects ${counts.p}, literature ${counts.l}, milestones ${counts.m}, documents ${counts.d}, sections ${counts.s})`);
// 100,000 writing sessions: autosaves into one section, always with the latest base so the conflict guard accepts them.
const dv = (await call('GET', `/research/documents/${docs[0]}`)).body; const sec = (dv.sections || [])[0];
let base_updated_at = sec.updated_at; const SESS = Number(process.argv[3] || 100000); const ts = performance.now(); let sessOk = 0;
for (let i = 0; i < SESS; i++) {
  const r = await call('PUT', `/research/sections/${sec.id}`, { base_updated_at, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Session ${i}: ${W[i % 10]} draft paragraph.` }] }] } });
  if (r.status === 200) { sessOk++; base_updated_at = r.body.updated_at ?? r.body.section?.updated_at ?? (r.body.sections || []).find((s) => s.id === sec.id)?.updated_at; } else if (errors.length < 30) errors.push(`session ${i}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  // Sessions are hours apart in real use: age the newest recovery point so each 100th save starts a new one.
  if (i % 100 === 99) db.prepare("UPDATE research_section_versions SET created_at = '2020-01-01T00:00:00.000Z' WHERE section_id = ?").run(sec.id);
  if (!base_updated_at) { errors.push('save response did not return updated_at'); break; }
  if (i && i % 20000 === 0) process.stdout.write(`  sessions ${i}/${SESS} (${((performance.now() - ts) / 1000).toFixed(0)}s)\n`);
}
const versions = db.prepare('SELECT COUNT(*) n FROM research_section_versions WHERE section_id = ?').get(sec.id).n;
console.log(`writing sessions saved: ${sessOk}/${SESS} in ${((performance.now() - ts) / 1000).toFixed(0)}s; recovery points kept: ${versions} (cap 40)`);
const checks = [];
async function time(label, method, url, budget, body) {
  const runs = []; let r; for (let k = 0; k < (budget > 10000 ? 1 : 3); k++) { const s = performance.now(); r = await call(method, url, body); runs.push(performance.now() - s); }
  checks.push({ label, ms: Math.round(runs.sort((a, b) => a - b)[Math.floor(runs.length / 2)]), budget, status: r.status, kb: Math.round(r.bytes / 1024), err: r.status >= 400 ? JSON.stringify(r.body).slice(0, 160) : '' });
}
await time('Research overview', 'GET', '/research/overview', 2000);
await time('Research overview (archived)', 'GET', '/research/overview?archived=1', 2000);
await time('Project workspace', 'GET', `/research/projects/${projects[0]}`, 1000);
await time('Project suggestions', 'GET', `/research/projects/${projects[1]}/suggestions`, 1000);
await time('Literature list', 'GET', '/research/literature', 1500);
await time('Literature search', 'GET', '/research/literature?q=pedagogy', 1500);
await time('Literature by theme', 'GET', `/research/literature?theme=${encodeURIComponent(W[0])}`, 1500);
await time('Literature for a project', 'GET', `/research/literature?project_id=${projects[0]}`, 1000);
await time('Duplicate check (new title)', 'POST', '/research/literature/duplicates', 300, { title: 'A completely new reference title for checking', year: '2024' });
await time('Add reference (duplicate check + save)', 'POST', '/research/literature', 500, { title: 'Fresh reference added at scale for timing purposes', year: '2026' });
await time('Projects tab: first page', 'GET', '/research/projects?limit=60', 1000);
await time('Projects tab: page 500', 'GET', '/research/projects?limit=60&offset=30000', 1500);
await time('Projects tab: stage + search', 'GET', '/research/projects?stage=idea&q=pedagogy&limit=60', 1000);
await time('APA list (every reference)', 'GET', '/research/literature/citations?format=apa', 15000);
await time('Literature matrix Excel (every reference)', 'POST', '/research/literature/matrix/export', 120000, { format: 'xlsx' });
await time('Document view', 'GET', `/research/documents/${docs[0]}`, 1000);
await time('Section recovery points', 'GET', `/research/sections/${sec.id}/versions`, 500);
await time('Projects list (records)', 'GET', '/records/research_projects?limit=50', 1000);
await time('Milestones list (records)', 'GET', '/records/research_milestones?limit=50', 1000);
await time('Global search', 'GET', '/search?q=pedagogy', 1000);
await time('Command deck (nexus)', 'GET', '/nexus', 1500);
await time('Notifications', 'GET', '/notifications', 1500);
await time('Reports analytics', 'GET', '/intelligence/analytics', 5000);
let bad = 0;
for (const c of checks) { const over = c.ms > c.budget || c.status >= 400; if (over) bad++; console.log(`${over ? 'FAIL' : 'ok  '} ${c.label.padEnd(40)} ${String(c.ms).padStart(6)} ms (budget ${c.budget}) ${c.status} ${c.kb} KB ${c.err}`); }
for (const [k, v] of Object.entries(seedTime)) console.log(`seed ${k}: ${v.n} in ${v.s}s`);
for (const e of errors) console.log('ERROR', e);
const ic = Object.values(db.prepare('PRAGMA integrity_check').get())[0]; console.log(`integrity_check ${ic}; database ${(fs.statSync(path.join(tmp, 'r.db')).size / 1048576).toFixed(1)} MB`);
server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad || errors.length || ic !== 'ok' ? 1 : 0);
