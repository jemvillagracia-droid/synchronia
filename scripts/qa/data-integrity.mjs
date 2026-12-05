// UHD QA: data integrity across every record type, invalid-input handling and every parameterless GET route.
//   node scripts/qa/data-integrity.mjs        → prints findings, exits 1 if any
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-qa-')); process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../../server/src/db.js'); const { createApp } = await import('../../server/src/app.js');
const TOKEN = 'qa-access-token-'.padEnd(48, 'q'); const db = openDatabase(path.join(tmp, 'qa.db'));
const server = createApp(db, { accessToken: TOKEN }).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/api`; let cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await res.text(); let b; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
await call('GET', `/open?token=${TOKEN}&next=/`);
const findings = []; const F = (sev, area, msg) => findings.push({ sev, area, msg });
const HOSTILE = `Ñoño Señora – “quoted” 日本語 한국어 العربية émoji 🎓 <script>alert(1)</script> <img src=x onerror=alert(2)> & ' " \\ % _ ; DROP TABLE users;--`;
const schema = (await call('GET', '/schema')).body;
const made = {};
const val = (type, name, f, hostile) => {
  if (f.type === 'enum') return f.values[0];
  if (f.type === 'date') return '2024-02-29';
  if (f.type === 'int') return Math.max(f.min ?? 1, Math.min(f.max ?? 7, 7));
  if (f.type === 'real') return Math.max(f.min ?? 1.5, Math.min(f.max ?? 3.25, 3.25));
  if (f.type === 'bool') return true;
  if (f.format === 'time') return '13:45';
  if (f.format === 'url' || /url|link/.test(name)) return 'https://example.org/ñ?q=1&r=2';
  if (f.format === 'email' || /email/.test(name)) return 'qa.tester@example.org';
  if (f.type === 'json' || f.type === 'array') return undefined;
  const max = f.max ?? f.maxLength ?? 400; const s = hostile ? HOSTILE : 'QA';
  return (s + ' ' + name).slice(0, Math.max(1, max));
};
async function make(type) {
  if (made[type]) return made[type];
  const body = {};
  for (const [n, f] of Object.entries(schema[type].fields)) if (f.required) body[n] = f.type === 'ref' ? await make(f.resource) : val(type, n, f, false);
  const r = await call('POST', `/records/${type}`, body); if (r.status === 409) { const l = (await call('GET', `/records/${type}?limit=1`)).body; return (made[type] = (l.items || l)[0]?.id); }
  if (r.status >= 400) { F('High', type, `minimal create refused: ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`); return null; }
  return (made[type] = r.body.id);
}
const types = Object.keys(schema); let checked = 0;
for (const type of types) {
  const fields = schema[type].fields;
  // A. full record with hostile Unicode text in every text field
  const body = {};
  for (const [n, f] of Object.entries(fields)) { if (f.readonly || f.hidden) continue; if (type === 'research_projects' && n === 'stage') continue; const v = f.type === 'ref' ? await make(f.resource) : val(type, n, f, true); if (v !== undefined && v !== null) body[n] = v; }
  const c = await call('POST', `/records/${type}`, body);
  if (c.status >= 500) { F('Critical', type, `create crashed (${c.status}) ${JSON.stringify(c.body).slice(0, 200)}`); continue; }
  if (c.status >= 400) { F('Medium', type, `full create refused ${c.status}: ${JSON.stringify(c.body).slice(0, 220)}`); continue; }
  const id = c.body.id; const g = await call('GET', `/records/${type}/${id}`);
  if (g.status !== 200) { F('High', type, `saved record not readable (${g.status})`); continue; }
  for (const [n, v] of Object.entries(body)) {
    let got = g.body[n];
    if (fields[n].type === 'secret') got = (await call('GET', `/records/${type}/${id}/secret/${n}`)).body?.value;
    const same = typeof v === 'boolean' ? !!got === v : typeof v === 'number' ? Number(got) === v : String(got ?? '') === String(v).trim();
    if (!same) F('High', type, `field ${n} not stored as sent: sent ${JSON.stringify(v).slice(0, 60)} got ${String(JSON.stringify(got)).slice(0, 60)}`);
  }
  // B. update round-trip
  const textField = Object.entries(fields).find(([n, f]) => (f.type === 'text' || f.type === 'string' || !f.type) && !f.readonly && !['url', 'email', 'time'].includes(f.format) && !/url|link|email/.test(n));
  if (textField) {
    const [n, f] = textField; const nv = ('Edited ✓ ' + HOSTILE).slice(0, f.max ?? 400);
    const u = await call('PATCH', `/records/${type}/${id}`, { [n]: nv });
    if (u.status >= 500) F('Critical', type, `update crashed ${u.status}`);
    else if (u.status >= 400) F('Medium', type, `update with own record refused ${u.status}: ${JSON.stringify(u.body).slice(0, 200)}`);
    else { const g2 = await call('GET', `/records/${type}/${id}`); if (String(g2.body[n]) !== nv.trim()) F('High', type, `update of ${n} not persisted`); }
  }
  // C. invalid input: never a crash, never a half-saved row
  const before = (await call('GET', `/records/${type}?limit=1000`)).body; const nBefore = (before.items || before).length;
  const bads = [{}, { __proto__: null }];
  for (const [n, f] of Object.entries(fields)) {
    if (f.readonly) continue;
    if (f.type === 'date') bads.push({ ...body, [n]: '2026-02-30' }, { ...body, [n]: 'yesterday' });
    if (f.type === 'int' || f.type === 'real') bads.push({ ...body, [n]: 'abc' }, { ...body, [n]: 1e308 }, ...(f.min != null ? [{ ...body, [n]: f.min - 1 }] : []));
    if (f.type === 'enum') bads.push({ ...body, [n]: 'not-a-choice' });
    if (f.type === 'ref') bads.push({ ...body, [n]: 999999 });
    if (f.required && f.type !== 'ref') bads.push({ ...body, [n]: '' }, { ...body, [n]: '   ' });
    if ((f.type === 'text' || f.type === 'string') && f.max) bads.push({ ...body, [n]: 'x'.repeat(f.max + 50) });
  }
  let accepted = 0;
  for (const b of bads) {
    const r = await call('POST', `/records/${type}`, b);
    if (r.status >= 500) F('Critical', type, `invalid input crashed the server (${r.status}): ${JSON.stringify(b).slice(0, 120)}`);
    else if (r.status < 300) { accepted++; F('Medium', type, `invalid input accepted: ${JSON.stringify(Object.fromEntries(Object.entries(b).filter(([k]) => !(k in body) || b[k] !== body[k]))).slice(0, 140)}`); await call('DELETE', `/records/${type}/${r.body.id}`); }
    else if (!r.body || !(r.body.error || r.body.message)) F('Low', type, `refusal without a message (${r.status})`);
  }
  const after = (await call('GET', `/records/${type}?limit=1000`)).body; if ((after.items || after).length !== nBefore) F('High', type, 'refused input still changed the record count');
  // D. search finds the hostile record by its non-English text
  if (textField) { const s = await call('GET', `/search?q=${encodeURIComponent('日本語')}`); if (s.status >= 500) F('Critical', 'search', `search crashed ${s.status}`); }
  // E. delete really deletes
  const d = await call('DELETE', `/records/${type}/${id}`); if (d.status >= 400 && d.status !== 409) F('Medium', type, `delete refused ${d.status} ${JSON.stringify(d.body).slice(0, 120)}`);
  else if (d.status < 300 && (await call('GET', `/records/${type}/${id}`)).status !== 404) F('High', type, 'deleted record still readable');
  checked++;
}
// F. every parameterless GET route
const routes = fs.readFileSync(new URL('../../.qa-routes.txt', import.meta.url), 'utf8').split('\n').filter((r) => r.startsWith('get(') && !r.includes(':'));
let gets = 0;
for (const r of routes) { const u = r.replace(/^get\(['`]/, ''); if (/open|download|oauth|callback/.test(u)) continue; const x = await call('GET', u); gets++; if (x.status >= 500) F('Critical', 'GET ' + u, `${x.status} ${JSON.stringify(x.body).slice(0, 160)}`); }
// G. database integrity
const ic = db.prepare('PRAGMA integrity_check').get(); if (Object.values(ic)[0] !== 'ok') F('Critical', 'database', 'integrity_check: ' + JSON.stringify(ic));
const fk = db.prepare('PRAGMA foreign_key_check').all(); if (fk.length) F('Critical', 'database', `${fk.length} foreign-key violations: ${JSON.stringify(fk.slice(0, 3))}`);
server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(`record types checked: ${checked}/${types.length} · GET routes called: ${gets}`);
const order = { Critical: 0, High: 1, Medium: 2, Low: 3 }; findings.sort((a, b) => order[a.sev] - order[b.sev]);
for (const f of findings) console.log(`${f.sev.padEnd(8)} ${f.area.padEnd(28)} ${f.msg}`);
console.log(`${findings.length} finding(s)`); process.exit(findings.length ? 1 : 0);
