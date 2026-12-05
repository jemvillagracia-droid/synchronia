// UHD QA: large-dataset performance. Seeds 50,000 records through the real API, then times the screens' data calls.
//   node scripts/qa/perf-large.mjs [count]   → prints timings, exits 1 if an interactive call exceeds its budget
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-perf-')); process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../../server/src/db.js'); const { createApp } = await import('../../server/src/app.js');
const TOKEN = 'qa-access-token-'.padEnd(48, 'q'); const db = openDatabase(path.join(tmp, 'perf.db'));
const server = createApp(db, { accessToken: TOKEN }).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/api`; let cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await res.text(); let b; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, bytes: t.length };
}
await call('GET', `/open?token=${TOKEN}&next=/`);
const N = Number(process.argv[2] || 50000);
const schema = (await call('GET', '/schema')).body;
// Types that need only text/date/enum fields, so seeding is direct.
const pick = Object.keys(schema).filter((t) => Object.values(schema[t].fields).every((f) => !f.required || ['text', 'string', 'date', 'enum', 'int', 'real', undefined].includes(f.type))).slice(0, 10);
const words = ['learning', 'outcomes', 'assessment', 'Ñoño', 'research', 'extension', 'curriculum', 'rubric', 'pedagogy', 'evaluation', '日本語'];
const value = (n, f, i) => f.type === 'enum' ? f.values[i % f.values.length] : f.type === 'date' ? `20${String(10 + (i % 15)).padStart(2, '0')}-0${1 + (i % 9)}-1${i % 9}` : f.type === 'int' ? Math.max(f.min ?? 1, Math.min(f.max ?? 9, 1 + (i % 9))) : f.type === 'real' ? Math.max(f.min ?? 1, Math.min(f.max ?? 9, 1.5)) : `${words[i % words.length]} ${words[(i * 7) % words.length]} record ${i}`.slice(0, f.max ?? 200);
let seeded = 0; const t0 = performance.now(); const failures = {};
const per = Math.ceil(N / pick.length);
for (const type of pick) {
  const fields = schema[type].fields; let i = 0;
  while (i < per && seeded < N) {
    const batch = [];
    for (let k = 0; k < 25 && i < per; k++, i++) { const body = {}; for (const [n, f] of Object.entries(fields)) if (f.required || (f.type === 'text' && /title|name|description/.test(n))) { if (f.readonly || f.hidden || f.type === 'ref') continue; body[n] = value(n, f, seeded + k); } batch.push(call('POST', `/records/${type}`, body)); }
    for (const r of await Promise.all(batch)) { if (r.status < 300) seeded++; else failures[type] = (failures[type] || 0) + 1; if (failures[type] > 20) { i = per; break; } }
  }
}
console.log(`seeded ${seeded} records across ${pick.length} types in ${((performance.now() - t0) / 1000).toFixed(1)}s`, Object.keys(failures).length ? failures : '');
const checks = [];
async function time(label, url, budget) {
  const runs = []; let r; for (let k = 0; k < 3; k++) { const s = performance.now(); r = await call('GET', url); runs.push(performance.now() - s); }
  const med = runs.sort((a, b) => a - b)[1]; checks.push({ label, ms: Math.round(med), budget, status: r.status, kb: Math.round(r.bytes / 1024) });
}
await time('Command deck (nexus)', '/nexus', 1500);
await time('Portfolio summary', '/portfolio/summary', 1500);
await time('Notifications', '/notifications', 1500);
await time('Record counts', '/stats/counts', 1000);
await time('Global search', '/search?q=assessment', 1000);
await time('Global search (Unicode)', '/search?q=%C3%91o%C3%B1o', 1000);
for (const type of pick.slice(0, 4)) { await time(`List ${type} (first page)`, `/records/${type}?limit=50`, 1000); await time(`Filter ${type}`, `/records/${type}?q=pedagogy&limit=50`, 1000); }
await time('Academic overview', '/academic/overview', 2000);
await time('Research overview', '/research/overview', 2000);
await time('Reports analytics', '/intelligence/analytics', 3000);
await time('Recycle bin', '/recycle-bin', 1500);
await time('Audit log', '/audit', 1500);
await time('Full JSON export', '/export', 15000);
const t1 = performance.now(); const ic = db.prepare('PRAGMA integrity_check').get(); const icMs = performance.now() - t1;
const size = fs.statSync(path.join(tmp, 'perf.db')).size;
let slow = 0;
for (const c of checks) { const over = c.ms > c.budget || c.status !== 200; if (over) slow++; console.log(`${over ? 'SLOW' : 'ok  '} ${c.label.padEnd(44)} ${String(c.ms).padStart(6)} ms (budget ${c.budget}) ${c.status} ${c.kb} KB`); }
console.log(`integrity_check ${Object.values(ic)[0]} in ${Math.round(icMs)} ms; database ${(size / 1048576).toFixed(1)} MB`);
server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(slow ? 1 : 0);
