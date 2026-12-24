// Reference styles: every style generates a sensible reference, a reference saved by hand wins everywhere, the
// preferred style drives lists and exports, reference-manager formats parse, and text never becomes unreadable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-refs-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { STYLES, cite, citeParts, people, titleCase, exchange } = await import('../src/research/cite.js');

const TOKEN = 'refs-test-token-'.padEnd(48, 'r');
let server, base, db, cookie = '';
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  try { return { status: res.status, body: t ? JSON.parse(t) : null, text: t }; } catch { return { status: res.status, body: null, text: t }; }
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

const ART = { id: 1, item_type: 'journal_article', title: 'Academic resilience among Filipino students', authors: 'Santos, Maria Rosa; Lim, Jose P.; Dela Cruz, Ana', year: '2024',
  source: 'Philippine Journal of Psychology', volume: '57', issue: '2', pages: '45-67', doi: 'https://doi.org/10.31710/pjp.57.2' };

test('every style produces a clean reference for articles, books, chapters and sparse records', () => {
  assert.ok(STYLES.length >= 14);
  const book = { item_type: 'book', title: 'Psychometric theory', authors: 'Nunnally, Jum C.; Bernstein, Ira H.', year: '1994', edition: '3', publisher: 'McGraw-Hill', place: 'New York' };
  const chap = { item_type: 'book_chapter', title: 'Validity', authors: 'Messick, Samuel', year: '1989', source: 'Educational measurement', editors: 'Linn, Robert L.', pages: '13-103', publisher: 'Macmillan' };
  const bare = { item_type: 'journal_article', title: 'Untitled working paper' };
  for (const s of STYLES) {
    for (const l of [ART, book, chap, bare]) {
      const t = cite(l, s.key, 3);
      assert.ok(t.length > 10, `${s.key}: empty`);
      assert.doesNotMatch(t, /\.\.(?!\.)|,\.|;,|\s[.,;:]|\(\)|undefined|null|NaN|“”|‘’/, `${s.key} has stray punctuation: ${t}`);
      assert.match(t, /[.?!”’)]$|10\.\S+$|https?:\/\/\S+$/, `${s.key} does not end cleanly: ${t}`);
    }
  }
  assert.equal(cite(ART, 'apa7'), 'Santos, M. R., Lim, J. P., & Dela Cruz, A. (2024). Academic resilience among Filipino students. Philippine Journal of Psychology, 57(2), 45–67. https://doi.org/10.31710/pjp.57.2');
  assert.equal(cite(ART, 'mla9'), 'Santos, Maria Rosa, et al. “Academic Resilience among Filipino Students.” Philippine Journal of Psychology, vol. 57, no. 2, 2024, pp. 45–67. https://doi.org/10.31710/pjp.57.2.');
  assert.equal(cite(ART, 'chicago_nb'), 'Santos, Maria Rosa, Jose P. Lim, and Ana Dela Cruz. “Academic Resilience among Filipino Students.” Philippine Journal of Psychology 57, no. 2 (2024): 45–67. https://doi.org/10.31710/pjp.57.2.');
  assert.equal(cite(ART, 'ieee', 7), '[7] M. R. Santos, J. P. Lim, and A. Dela Cruz, “Academic resilience among Filipino students,” Philippine Journal of Psychology, vol. 57, no. 2, pp. 45–67, 2024. doi: 10.31710/pjp.57.2.');
  assert.equal(cite(ART, 'vancouver', 2), '2. Santos MR, Lim JP, Dela Cruz A. Academic resilience among Filipino students. Philippine Journal of Psychology. 2024;57(2):45-67. doi:10.31710/pjp.57.2');
  assert.equal(cite(bare, 'apa7'), 'Untitled working paper. (n.d.).', 'no author: the title moves to the front');
  // Italics where the style wants them.
  assert.ok(citeParts(ART, 'apa7').some((p) => p.i && p.t === 'Philippine Journal of Psychology'));
  assert.ok(citeParts(ART, 'acs').some((p) => p.b && p.t === '2024'));
  // Names: "Family, Given" and organisations; title case keeps acronyms and lowers short words.
  assert.deepEqual(people('World Health Organization; Cruz, Ana'), [{ org: 'World Health Organization' }, { family: 'Cruz', given: 'Ana' }]);
  // Authors typed already in APA form, with "&", are read as the same people.
  assert.equal(cite({ title: 'T', authors: 'Reyes, A. C., Cruz, D. M., & Tan, L.', year: '2024' }, 'mla9'), 'Reyes, A. C., et al. “T.” 2024.');
  assert.deepEqual(people('Santos, M. R., & Lim, J. P.'), [{ family: 'Santos', given: 'M. R.' }, { family: 'Lim', given: 'J. P.' }]);
  assert.equal(titleCase('validity of the PSS-10 among nurses'), 'Validity of the PSS-10 among Nurses');
});

test('saved references, the preferred style, lists in any style and reference-manager files', async () => {
  const a = await call('POST', '/records/literature', { ...ART, id: undefined });
  const b = await call('POST', '/records/literature', { item_type: 'book', title: 'Basic statistics', authors: 'Abad, Ana', year: '2019', publisher: 'Rex' });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  const styles = await call('GET', '/research/literature/styles');
  assert.equal(styles.body.style, 'apa7'); assert.ok(styles.body.exchange.some((x) => x.key === 'csl'));
  assert.equal((await call('PUT', '/research/literature/styles', { style: 'nope' })).status, 422);
  // Save a corrected MLA reference; it is used in the matrix, the lists and the panel.
  const fixed = 'Santos, María Rosa, et al. “Academic Resilience.” PJP, vol. 57, 2024.';
  assert.equal((await call('PUT', `/research/literature/${a.body.id}/references`, { style: 'mla9', text: `  ${fixed}\n` })).status, 200);
  assert.equal((await call('PUT', `/research/literature/${a.body.id}/references`, { style: 'bogus', text: 'x' })).status, 422);
  assert.equal((await call('PUT', '/research/literature/999999/references', { style: 'mla9', text: 'x' })).status, 404);
  const panel = (await call('GET', `/research/literature/${a.body.id}/references`)).body;
  assert.equal(panel.styles.length, STYLES.length);
  assert.equal(panel.styles.find((s) => s.key === 'mla9').saved, fixed);
  assert.match(panel.styles.find((s) => s.key === 'apa7').html, /<i>Philippine Journal of Psychology<\/i>/);
  assert.equal((await call('PUT', '/research/literature/styles', { style: 'mla9' })).status, 200);
  const list = (await call('GET', '/research/literature')).body;
  assert.equal(list.style, 'mla9');
  assert.equal(list.items.find((i) => i.id === a.body.id).ref, fixed, 'the saved reference is shown in the matrix');
  const txt = await call('GET', '/research/literature/citations');
  assert.ok(txt.text.startsWith('Abad, Ana. Basic Statistics.'), 'MLA list is alphabetical: ' + txt.text.slice(0, 60));
  assert.ok(txt.text.includes(fixed));
  const ieee = await call('GET', '/research/literature/citations?format=ieee');
  assert.match(ieee.text, /^\[1\] .*\n\n\[2\] /s, 'numbered styles are numbered');
  // Clearing goes back to the generated reference.
  await call('PUT', `/research/literature/${a.body.id}/references`, { style: 'mla9', text: '' });
  assert.notEqual((await call('GET', '/research/literature')).body.items.find((i) => i.id === a.body.id).ref, fixed);
  // Reference-manager formats.
  const csl = JSON.parse((await call('GET', '/research/literature/citations?format=csl')).text);
  assert.equal(csl.length, 2); assert.equal(csl.find((c) => c.DOI).DOI, '10.31710/pjp.57.2'); assert.deepEqual(csl.find((c) => c.DOI).author[0], { family: 'Santos', given: 'Maria Rosa' });
  const ris = (await call('GET', '/research/literature/citations?format=ris')).text;
  assert.equal((ris.match(/^ER {2}- /gm) || []).length, 2); assert.match(ris, /SP {2}- 45\r\nEP {2}- 67/);
  for (const f of ['bibtex', 'biblatex', 'endnote', 'refworks']) assert.ok((await call('GET', `/research/literature/citations?format=${f}`)).text.includes('Basic statistics'), f);
  assert.equal((await call('GET', '/research/literature/citations?format=wat')).status, 422);
  // A Word reference list with a heading for the style, hanging indents and real italics.
  const doc = await call('POST', '/research/literature/references/export', { style: 'apa7', format: 'docx' });
  assert.equal(doc.status, 201, JSON.stringify(doc.body));
  const row = db.prepare('SELECT file_path FROM reports WHERE id = ?').get(doc.body.id);
  const xml = await (await JSZip.loadAsync(fs.readFileSync(path.resolve(tmp, row.file_path)))).file('word/document.xml').async('string');
  assert.match(xml, /References/); assert.match(xml, /w:hanging="720"/); assert.match(xml, /<w:i\/>.*Philippine Journal of Psychology/s);
  await call('PUT', '/research/literature/styles', { style: 'apa7' });
});

test('text is never cut off or unreadable: NUL characters are removed before saving', async () => {
  const r = await call('POST', '/records/literature', { title: 'Before\u0000after', findings: 'one\u0000two\u0000three', custom_json: { c_x: 'a\u0000b' } });
  assert.equal(r.status, 201);
  const g = (await call('GET', `/records/literature/${r.body.id}`)).body;
  assert.equal(g.title, 'Beforeafter'); assert.equal(g.findings, 'onetwothree'); assert.equal(g.custom_json.c_x, 'ab');
  const tricky = 'Niño Ñañez — “quoted” 心理測量學 اختبار 👩🏽‍🔬 <b>x</b> & O\'Brien\nline two';
  const t = await call('POST', '/records/literature', { title: 'Tricky', findings: tricky });
  assert.equal((await call('GET', `/records/literature/${t.body.id}`)).body.findings, tricky, 'every character comes back exactly');
});

test('literature text has no length limit: very long text is saved and read back whole', async () => {
  const para = 'Students who reported stronger school belonging also reported higher academic resilience. ';
  const findings = para.repeat(3000); // about 270,000 characters (≈ 40,000 words)
  const title = 'T'.repeat(5000); const theme = 'Resilience and belonging '.repeat(100);
  const r = await call('POST', '/records/literature', { title, findings, theme, custom_json: { c_long: para.repeat(1000) } });
  assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  const g = (await call('GET', `/records/literature/${r.body.id}`)).body;
  assert.equal(g.findings, findings.trim()); assert.equal(g.title, title); assert.equal(g.theme, theme.trim()); assert.equal(g.custom_json.c_long.length, para.length * 1000);
  // A saved reference of any length.
  const ref = 'Santos, M. R. (2024). '.repeat(400).trim();
  assert.equal((await call('PUT', `/research/literature/${r.body.id}/references`, { style: 'apa7', text: ref })).status, 200);
  // Short structural fields keep their limits, with a message saying how long the text is.
  const y = await call('POST', '/records/literature', { title: 'Year test', year: '2'.repeat(30) });
  assert.equal(y.status, 422); assert.match(y.body.details.year, /At most 20 characters \(this has 30\)/);
  // Excel cells hold 32,767 characters: longer text is shortened in the workbook only, with a note.
  const { excelCell } = await import('../src/research/exports.js');
  const cell = excelCell(findings);
  assert.ok(cell.length <= 32767); assert.match(cell, /continues: 270,000 characters in full/);
  assert.equal(excelCell('short'), 'short');
});
