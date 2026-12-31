// DBM-CHED credentials checklist (JC No. 01 s. 2026, Annex A): catalogue, claims with document statuses, planned goals,
// criterion caps, the reclassification CV type, and importing a credentials tracker workbook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-jc-'));
process.env.SYNCHRONIA_DATA_DIR = tmp;
const { openDatabase } = await import('../src/db.js');
const repo = await import('../src/repo.js');
const jc = await import('../src/portfolio/jc.js');
const imp = await import('../src/portfolio/jcimport.js');
const cv = await import('../src/cv/model.js');

const db = openDatabase(path.join(tmp, 's.db'));
const uid = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('o@x.local', '!')").run().lastInsertRowid);
db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(uid);
const ind = (c, code) => c.kras.flatMap((k) => k.criteria.flatMap((x) => x.indicators)).find((i) => i.code === code);

test('the catalogue follows Annex A: four KRAs of 100 points, criterion maxima and indicator points', () => {
  assert.deepEqual(jc.KRAS.map((k) => [k.code, k.max]), [['I', 100], ['II', 100], ['III', 100], ['IV', 100]]);
  const max = Object.fromEntries(jc.KRAS.flatMap((k) => k.criteria.map((c) => [c.code, c.max])));
  assert.deepEqual([max['I.A'], max['I.B'], max['I.C'], max['III.A'], max['III.B'], max['III.C'], max['IV.A'], max['IV.B'], max['IV.C']], [60, 30, 10, 30, 50, 20, 20, 60, 20]);
  const p = (c) => jc.INDICATORS.get(c).points;
  assert.deepEqual([p('I.C.1.1.DD'), p('I.C.1.2.MT'), p('II.A.3'), p('II.C.2.2'), p('III.B.1.5.1'), p('IV.A.1'), p('IV.B.1.4'), p('IV.B.2.1'), p('IV.B.3.2'), p('IV.C.1.3')], [10, 2, 50, 10, 2, 5, 40, 1, 5, 4]);
  assert.ok([...jc.INDICATORS.values()].every((i) => i.evidence.length), 'every indicator lists its required documents');
});

test('records are suggested, claimed with document statuses, and capped at the criterion maximum', () => {
  for (let i = 0; i < 12; i++) repo.create(db, uid, 'trainings', { title: `Seminar ${i}`, start_date: `2025-0${(i % 9) + 1}-01`, role: 'participant' });
  const sp = repo.create(db, uid, 'trainings', { title: 'Talk on wellbeing', start_date: '2025-02-02', role: 'speaker', hours: 3 });
  let c = jc.checklist(db, uid);
  assert.equal(ind(c, 'IV.B.2.1').suggestions.length, 12, 'trainings attended are suggested as local capacity building');
  const s = ind(c, 'III.B.1.5.1').suggestions.find((x) => x.id === sp.id);
  assert.equal(s.quantity, 3, 'a resource speakership is suggested per hour');
  for (const t of ind(c, 'IV.B.2.1').suggestions) jc.addClaim(db, uid, { indicator: 'IV.B.2.1', type: 'trainings', id: t.id });
  c = jc.checklist(db, uid);
  assert.equal(ind(c, 'IV.B.2.1').estimated, 10, '12 seminars at 1 point each stop at the indicator’s 10-point cap');
  assert.equal(ind(c, 'IV.B.2.1').suggestions.length, 0, 'claimed records are no longer suggested');
  const claim = ind(c, 'IV.B.2.1').claims[0];
  assert.equal(claim.docs.length, jc.INDICATORS.get('IV.B.2.1').evidence.length);
  jc.updateClaim(db, uid, claim.claim_id, { docs: { 0: 'secured', 1: 'missing' } });
  c = jc.checklist(db, uid);
  assert.deepEqual(ind(c, 'IV.B.2.1').claims[0].docs.slice(0, 3).map((d) => d.status), ['secured', 'missing', 'unset']);
  assert.equal(c.actions[0].status, 'missing', 'missing documents come first in the action list');
  assert.throws(() => jc.updateClaim(db, uid, claim.claim_id, { docs: { 0: 'maybe' } }), /secured, missing, pending/);
  assert.throws(() => jc.addClaim(db, uid, { indicator: 'IV.B.2.1', type: 'trainings', id: claim.id }), /already claimed/);
  assert.throws(() => jc.addClaim(db, uid, { indicator: 'IX.Z', type: 'note', note: 'x' }), /indicator/);
});

test('ratings scale the indicator’s weight; planned goals are projected, not counted', () => {
  jc.addClaim(db, uid, { indicator: 'I.A.1', type: 'note', note: 'SET average AY 2023–2026', quantity: 90 });
  jc.addClaim(db, uid, { indicator: 'IV.B.1.4', type: 'note', note: 'PhD in Psychology', status: 'planned' });
  const c = jc.checklist(db, uid);
  assert.equal(ind(c, 'I.A.1').estimated, 32.4, '90% of the 36 SET points');
  assert.equal(ind(c, 'IV.B.1.4').estimated, 0);
  assert.ok(c.projected >= 40, 'the planned doctorate is projected');
  assert.throws(() => jc.addClaim(db, uid, { indicator: 'I.A.2', type: 'note', note: 'SEF', quantity: 140 }), /rating/);
});

test('the tracker exports to Word and Excel, verified by re-opening the files', async () => {
  const w = await jc.exportChecklist(db, uid, { format: 'docx' });
  assert.ok(w.validation.ok, JSON.stringify(w.validation));
  const x = await jc.exportChecklist(db, uid, { format: 'xlsx' });
  assert.ok(x.validation.ok);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(tmp, 'exports', 'reports', x.file_name));
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Summary', 'KRA I', 'KRA II', 'KRA III', 'KRA IV', 'Documents to secure', 'Planned goals']);
  await assert.rejects(() => jc.exportChecklist(db, uid, { format: 'rtf' }), /Word, PDF or Excel/);
});

test('simple checklist: tick a requirement, its documents, notes; export', async () => {
  let s = jc.simpleChecklist(db, uid);
  assert.equal(s.counts.total, jc.INDICATORS.size);
  const code = 'IV.B.2.1'; const n = jc.INDICATORS.get(code).evidence.length;
  let r = jc.setSimple(db, uid, code, { docs: { 0: true } });
  assert.equal(r.done, false); assert.equal(r.docs[0], true);
  r = jc.setSimple(db, uid, code, { docs: Object.fromEntries([...Array(n).keys()].map((i) => [i, true])) });
  assert.equal(r.done, true, 'ticking every document completes the requirement');
  r = jc.setSimple(db, uid, code, { docs: { 1: false } });
  assert.equal(r.done, false, 'unticking one reopens it');
  r = jc.setSimple(db, uid, 'IV.A.1', { done: true, note: 'PAP member' });
  assert.ok(r.done && r.docs.every(Boolean) && r.note === 'PAP member', 'ticking a requirement ticks its documents');
  s = jc.simpleChecklist(db, uid);
  assert.equal(s.counts.done, 1);
  assert.throws(() => jc.setSimple(db, uid, 'X.Y', { done: true }), /Unknown requirement/);
  assert.throws(() => jc.setSimple(db, uid, code, { docs: { 99: true } }), /Unknown document/);
  for (const format of ['xlsx', 'docx']) assert.ok((await jc.exportSimple(db, uid, { format })).validation.ok, format);
});

test('simple checklist: not applicable leaves the count, clears ticks, and can be undone', async () => {
  const before = jc.simpleChecklist(db, uid).counts;
  let r = jc.setSimple(db, uid, 'IV.A.1', { na: true });
  assert.ok(r.na && !r.done && !r.docs.some(Boolean), 'N/A clears the requirement and its documents');
  let c = jc.simpleChecklist(db, uid).counts;
  assert.equal(c.na, before.na + 1); assert.equal(c.total, before.total - 1); assert.equal(c.done, before.done - 1, 'a done requirement marked N/A leaves the done count');
  const item = jc.simpleChecklist(db, uid).kras.flatMap((k) => k.criteria.flatMap((cr) => cr.items)).find((i) => i.code === 'IV.A.1');
  assert.ok(item.na);
  r = jc.setSimple(db, uid, 'IV.A.1', { note: 'not a PAP member' });
  assert.ok(r.na, 'editing the note keeps N/A');
  for (const format of ['xlsx', 'docx']) assert.ok((await jc.exportSimple(db, uid, { format })).validation.ok, `${format} with N/A`);
  r = jc.setSimple(db, uid, 'IV.A.1', { docs: { 0: true } });
  assert.ok(!r.na && r.docs[0], 'ticking a document makes it applicable again');
  jc.setSimple(db, uid, 'IV.A.1', { na: true });
  r = jc.setSimple(db, uid, 'IV.A.1', { na: false });
  assert.ok(!r.na && !r.done, 'bringing it back starts it fresh');
  c = jc.simpleChecklist(db, uid).counts;
  assert.equal(c.na, before.na); assert.equal(c.total, before.total);
});

test('cycles: save the whole tracker, reset only what is chosen, and keep past cycles to view and export', async () => {
  const u2 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('cy@x.local', '!')").run().lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(u2);
  const rec = repo.create(db, u2, 'trainings', { title: 'Cycle seminar', start_date: '2025-03-01', role: 'participant' });
  const claim = jc.addClaim(db, u2, { indicator: 'IV.B.2.1', type: 'trainings', id: rec.id });
  jc.updateClaim(db, u2, claim.claim_id ?? claim.id, { docs: { 0: 'secured' } });
  jc.setSimple(db, u2, 'IV.A.1', { done: true, note: 'PAP member' });
  jc.setSimple(db, u2, 'II.A.3', { na: true });
  let c = jc.cycles(db, u2);
  assert.equal(c.saved.length, 0);
  assert.equal(c.current.label, 'Cycle 2023–2026', 'the circular’s first period');
  assert.equal(c.current.summary.ready, 1); assert.equal(c.current.summary.claims, 1);
  const pointsBefore = jc.checklist(db, u2).total;
  assert.ok(pointsBefore > 0);
  assert.throws(() => jc.saveCycle(db, u2, { next_label: '' }), /Give the next cycle a name/);
  assert.throws(() => jc.saveCycle(db, u2, { next_label: 'Next', reset: { everything: true } }), /Unknown reset option/);
  assert.equal(jc.cycles(db, u2).saved.length, 0, 'a refused save changes nothing');

  // Save, resetting ticks and claim documents but keeping notes, N/A and the claims.
  let r = jc.saveCycle(db, u2, { label: 'Cycle 2025–2026', next_label: 'Cycle 2026–2027', reset: { ticks: true, claim_docs: true } });
  assert.equal(r.saved.length, 1); assert.equal(r.current.label, 'Cycle 2026–2027');
  let s = jc.simpleChecklist(db, u2);
  const item = (x, code) => x.kras.flatMap((k) => k.criteria.flatMap((cr) => cr.items)).find((i) => i.code === code);
  assert.ok(!item(s, 'IV.A.1').done && !item(s, 'IV.A.1').docs.some((d) => d.done), 'ticks reset');
  assert.equal(item(s, 'IV.A.1').note, 'PAP member', 'notes kept');
  assert.ok(item(s, 'II.A.3').na, 'N/A kept');
  let full = jc.checklist(db, u2);
  assert.equal(full.counts.claims, 1, 'claims kept');
  assert.ok(ind(full, 'IV.B.2.1').claims[0].docs.every((d) => d.status === 'unset'), 'claim document statuses reset');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM training_records WHERE user_id = ? AND deleted_at IS NULL').get(u2).n, 1, 'the portfolio record is untouched');

  // The saved cycle is a faithful, read-only copy.
  const saved = jc.getCycle(db, u2, r.saved_id);
  assert.equal(saved.label, 'Cycle 2025–2026');
  assert.ok(item(saved.simple, 'IV.A.1').done, 'the saved copy keeps the ticks');
  assert.equal(ind(saved.full, 'IV.B.2.1').claims[0].docs[0].status, 'secured');
  assert.equal(saved.summary.points, pointsBefore);
  jc.setSimple(db, u2, 'IV.A.1', { done: true });
  assert.equal(item(jc.getCycle(db, u2, r.saved_id).simple, 'IV.A.1').note, 'PAP member', 'later changes do not alter it');
  for (const format of ['xlsx', 'docx']) {
    const x = await jc.exportSimple(db, u2, { format, cycle_id: r.saved_id });
    assert.ok(x.validation.ok, `${format} of a saved cycle`); assert.match(x.file_name, /Cycle_2025/);
  }
  const cur = await jc.exportSimple(db, u2, { format: 'xlsx' });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(tmp, 'exports', 'reports', cur.file_name));
  const txt = []; wb.worksheets[0].eachRow((row) => txt.push(row.values.join(' | ')));
  assert.ok(txt.some((l) => /Records claimed/.test(l)) && txt.some((l) => /IV\.B\.2\.1.*Cycle seminar/.test(l)), 'the export lists the records claimed under each requirement');
  assert.match(txt[1], /Cycle 2026–2027 · \d+ of \d+ applicable requirements ready/, 'it names the cycle');

  // A second save that clears everything chosen: claims, notes and N/A.
  r = jc.saveCycle(db, u2, { next_label: 'Cycle 2027', reset: { ticks: true, notes: true, na: true, claims: true } });
  assert.equal(r.saved.length, 2); assert.equal(r.saved[0].label, 'Cycle 2026–2027', 'the cycle keeps the name it was given, newest first');
  s = jc.simpleChecklist(db, u2);
  assert.equal(s.counts.done + s.counts.na, 0); assert.ok(!item(s, 'IV.A.1').note);
  full = jc.checklist(db, u2);
  assert.equal(full.counts.claims, 0, 'claims cleared');
  assert.equal(ind(full, 'IV.B.2.1').suggestions.length, 1, 'the record is suggested again for the new cycle');
  assert.equal(jc.renameCurrentCycle(db, u2, { label: 'AY 2027–2028' }).label, 'AY 2027–2028');
  jc.deleteCycle(db, u2, r.saved[1].id);
  assert.equal(jc.cycles(db, u2).saved.length, 1);
  assert.throws(() => jc.getCycle(db, u2, r.saved[1].id), /no longer exists/);
  assert.throws(() => jc.getCycle(db, uid, r.saved[0].id), /no longer exists/, 'another user cannot open it');
});

test('the reclassification CV follows the four KRAs and the analyzer checks them', () => {
  const r = cv.createCv(db, uid, { name: 'Reclassification CV', cv_type: 'reclassification' });
  const secs = db.prepare('SELECT section_key, heading, visible FROM cv_sections WHERE cv_profile_id = ? ORDER BY sort_order').all(r.id).filter((x) => x.visible);
  assert.equal(secs[0].section_key, 'education');
  const keys = secs.map((x) => x.section_key);
  assert.ok(keys.indexOf('teaching') < keys.indexOf('publications') && keys.indexOf('publications') < keys.indexOf('extension') && keys.indexOf('extension') < keys.indexOf('development'), 'KRA I, II, III, IV in order');
  assert.match(secs.find((x) => x.section_key === 'teaching').heading, /^KRA I · Instruction/);
});

test('a credentials tracker workbook imports as records, claims, document statuses and planned goals', async () => {
  const wb = new ExcelJS.Workbook();
  const sheet = (name, title, header, rows) => { const ws = wb.addWorksheet(name); ws.addRow([title]); ws.mergeCells('A1:F1'); ws.addRow(header); ws.addRow(['ⓘ  note row']); for (const r of rows) ws.addRow(r); };
  sheet('📋 Cover & Legend', 'COVER', ['a', 'b'], []);
  sheet('🎤 Resource Speakerships', 'RESOURCE SPEAKERSHIPS', ['Date', 'Topic', 'Audience', 'Host / Organization', 'Location / Venue', "Level\n(Local/Nat'l/Int'l)", 'Invitation\nLetter', 'Program of\nActivity', 'Certificate of\nAppreciation', 'Authorization\n(Campus Dir/VP/Dean)', 'Remarks / Action'],
    [[new Date('2024-11-21'), 'Study Habits and Wellbeing', 'Students', 'Sample College', 'Sample Campus', 'Local', '✔ YES', '✘ NO', '✔ YES', '🔄 PENDING', 'Secure the program'],
      [new Date('2025-03-02'), 'Global Classrooms', 'Teachers', 'Sample Org', 'Singapore', "Int'l", '✔ YES', '✔ YES', '✔ YES', '— N/A', '']]);
  sheet('📚 Educational Attainment', 'EDUCATION', ['Level of Education', 'Degree / Qualification', 'Field of Study', 'Institution', 'Year Completed', 'Honors / Awards', 'CAV / Diploma / Certificate\n(Secured?)', 'Remarks / Action'],
    [['Secondary', 'High School Diploma', 'Secondary', 'Sample HS', 2014, 'N/A', '— N/A', ''],
      ['Doctorate (ASPIRATIONAL)', 'Doctor of Philosophy (PhD)', 'Psychology', 'Sample University', '', '', '☐ Future', 'Aspirational']]);
  sheet('🏛️ Professional Organizations', 'ORGS', ['Organization Name', 'Type', 'Membership Type', 'Role / Position', 'Year Joined', 'Status', 'Certificate of Membership / ID Card\n(Secured?)'],
    [['Sample Association of Educators', 'National', 'Member', 'Member', 2020, 'Active', '✔ YES']]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const p = await imp.previewTracker(db, uid, buf);
  const rows = p.sheets.flatMap((s) => s.rows);
  assert.equal(rows.length, 4, 'secondary education and note rows are left out');
  const local = rows.find((r) => r.title === 'Study Habits and Wellbeing');
  assert.equal(local.indicator, 'III.B.1.5.1');
  assert.deepEqual(local.docs, { 0: 'secured', 1: 'missing', 2: 'secured', 3: 'pending' });
  assert.equal(rows.find((r) => r.title === 'Global Classrooms').indicator, 'III.B.1.5.2', 'an international engagement');
  const phd = rows.find((r) => r.type === 'education');
  assert.equal(phd.indicator, 'IV.B.1.4'); assert.equal(phd.planned, true);
  assert.ok(p.skipped.some((s) => /Cover/.test(s.sheet)));
  const res = imp.commitTracker(db, uid, { rows });
  assert.deepEqual([res.created, res.claimed, res.problems.length], [4, 4, 0]);
  const again = imp.commitTracker(db, uid, { rows: (await imp.previewTracker(db, uid, buf)).sheets.flatMap((s) => s.rows) });
  assert.deepEqual([again.created, again.reused, again.claimed], [0, 4, 0], 'importing the same workbook again duplicates nothing');
  const c = jc.checklist(db, uid);
  assert.equal(ind(c, 'III.B.1.5.1').claims.find((x) => x.title === 'Study Habits and Wellbeing').docs[3].status, 'pending');
  await assert.rejects(() => imp.previewTracker(db, uid, Buffer.from('not a workbook')), /not an Excel workbook/);
});

test('KRA I ratings per semester: averaged into points, checked, exported, kept in saved cycles and reset only if chosen', async () => {
  const u2 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('r@x.local', '!')").run().lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(u2);
  // Without the table, several claimed ratings are averaged, not added together.
  jc.addClaim(db, u2, { indicator: 'I.A.1', type: 'note', note: 'first', quantity: 80 });
  jc.addClaim(db, u2, { indicator: 'I.A.1', type: 'note', note: 'second', quantity: 100 });
  assert.equal(ind(jc.checklist(db, u2), 'I.A.1').estimated, 32.4);
  jc.saveRating(db, u2, { academic_year: '2024 – 2025', semester: 2, set_rating: '95', sef_rating: '' });
  jc.saveRating(db, u2, { academic_year: '2024-2025', semester: 1, set_rating: 85, sef_rating: 90 });
  let c = jc.checklist(db, u2);
  assert.deepEqual(c.ratings.rows.map((r) => [r.academic_year, r.semester, r.set_rating, r.sef_rating]), [['2024-2025', 1, 85, 90], ['2024-2025', 2, 95, null]]);
  assert.equal(c.ratings.set_average, 90); assert.equal(c.ratings.sef_average, 90, 'a blank rating is not a zero');
  assert.equal(ind(c, 'I.A.1').estimated, 32.4); assert.equal(ind(c, 'I.A.2').estimated, 21.6);
  // One cell at a time: the other rating stays.
  jc.saveRating(db, u2, { academic_year: '2024-2025', semester: 2, sef_rating: 100 });
  assert.deepEqual(jc.ratings(db, u2).rows[1].set_rating, 95); assert.equal(jc.ratings(db, u2).sef_average, 95);
  // Newly appointed (Section 10.1a): the divisor stays at six semesters.
  jc.setRatingDivisor(db, u2, { divide_by: 6 }); assert.equal(jc.ratings(db, u2).set_average, 30);
  assert.throws(() => jc.setRatingDivisor(db, u2, { divide_by: 5 }), { status: 422 });
  jc.setRatingDivisor(db, u2, { divide_by: null }); assert.equal(jc.ratings(db, u2).set_average, 90);
  for (const bad of [{ academic_year: '2024-2026', semester: 1, set_rating: 90 }, { academic_year: '2024', semester: 1, set_rating: 90 }, { academic_year: '2025-2026', semester: 4, set_rating: 90 },
    { academic_year: '2025-2026', semester: 1, set_rating: 101 }, { academic_year: '2025-2026', semester: 1, set_rating: 'x' }, { academic_year: '2025-2026', semester: 1 }]) assert.throws(() => jc.saveRating(db, u2, bad), { status: 422 });
  const x = await jc.exportSimple(db, u2, { format: 'xlsx' });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(tmp, 'exports', 'reports', x.file_name));
  let text = ''; wb.worksheets[0].eachRow((r) => { text += JSON.stringify(r.values); });
  assert.match(text, /Average 90 \(AY 2024-2025 1st Semester: 85, AY 2024-2025 2nd Semester: 95\)/);
  const a = jc.saveCycle(db, u2, { label: 'One', next_label: 'Two', reset: { ticks: true } });
  assert.equal(jc.ratings(db, u2).rows.length, 2, 'kept unless chosen');
  jc.saveCycle(db, u2, { label: 'Two', next_label: 'Three', reset: { ratings: true } });
  assert.equal(jc.ratings(db, u2).rows.length, 0);
  assert.equal(jc.getCycle(db, u2, a.saved_id).full.ratings.set_average, 90, 'the saved cycle keeps them');
  jc.saveRating(db, u2, { academic_year: '2025-2026', semester: 1, set_rating: 88 });
  const id = jc.ratings(db, u2).rows[0].id;
  assert.throws(() => jc.removeRating(db, uid, id), { status: 404 }, 'another user cannot remove it');
  assert.equal(jc.removeRating(db, u2, id).rows.length, 0);
});

test('ratings follow the circular’s own worked example (Section 9): 90.50 → 32.58 and 92 → 22.08', () => {
  const u4 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('w@x.local', '!')").run().lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(u4);
  [[95, 90], [89, 92], [88, 94], [92, 90], [94, 91], [85, 95]].forEach(([set, sef], n) => jc.saveRating(db, u4, { academic_year: `${2023 + (n >> 1)}-${2024 + (n >> 1)}`, semester: (n % 2) + 1, set_rating: set, sef_rating: sef }));
  const c = jc.checklist(db, u4);
  assert.deepEqual([c.ratings.set_average, ind(c, 'I.A.1').estimated, c.ratings.sef_average, ind(c, 'I.A.2').estimated], [90.5, 32.58, 92, 22.08]);
  assert.equal(c.kras[0].criteria[0].estimated, 54.66);
});

test('co-authored work earns my share only (circular’s example: 50 × 30% = 15)', async () => {
  const u5 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('s@x.local', '!')").run().lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(u5);
  const mk = (title, authors) => repo.create(db, u5, 'publications', { title, authors, status: 'published', publication_type: 'journal_article' }).id;
  const a = mk('Shared', 'Cruz, A.; Reyes, B.; Lim, C.'); const b = mk('Alone', 'Cruz, A.');
  jc.addClaim(db, u5, { indicator: 'II.A.3', type: 'publications', id: a, share: 30 }); jc.addClaim(db, u5, { indicator: 'II.A.3', type: 'publications', id: b });
  let i = ind(jc.checklist(db, u5), 'II.A.3');
  assert.equal(i.shared, true); assert.equal(i.estimated, 65);
  assert.deepEqual(i.claims.map((x) => [x.share, !!x.several_authors]), [[30, true], [100, false]]);
  jc.updateClaim(db, u5, i.claims[0].claim_id, { share: '50' }); assert.equal(ind(jc.checklist(db, u5), 'II.A.3').estimated, 75);
  for (const share of [0, -5, 101, 'x']) assert.throws(() => jc.updateClaim(db, u5, i.claims[0].claim_id, { share }), { status: 422 });
  assert.throws(() => jc.addClaim(db, u5, { indicator: 'IV.A.1', type: 'note', note: 'PAP', share: 50 }), { status: 422 }, 'memberships are not divided');
  const x = await jc.exportSimple(db, u5, { format: 'xlsx' });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(tmp, 'exports', 'reports', x.file_name));
  let text = ''; wb.worksheets[0].eachRow((r) => { text += JSON.stringify(r.values); });
  assert.match(text, /Shared \(my share 50%\)/);
});

test('two cycles open at once: separate contents, switched without loss, closed one at a time', () => {
  const u6 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('t@x.local', '!')").run().lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)').run(u6);
  jc.setSimple(db, u6, 'IV.A.1', { done: true, note: 'card' }); jc.setSimple(db, u6, 'I.B.1.1', { na: true });
  jc.addClaim(db, u6, { indicator: 'II.A.3', type: 'note', note: 'Article', share: 40, docs: { 0: 'secured' } });
  jc.saveRating(db, u6, { academic_year: '2023-2024', semester: 1, set_rating: 90 });
  const state = () => { const c = jc.checklist(db, u6); const s = jc.simpleChecklist(db, u6); const strip = JSON.parse(JSON.stringify({ k: c.kras, r: c.ratings, s: s.kras, t: c.total })); strip.k.forEach((k) => k.criteria.forEach((x) => x.indicators.forEach((i) => i.claims.forEach((q) => delete q.claim_id)))); strip.r.rows.forEach((r) => delete r.id); return strip; };
  const first = state();
  let c = jc.openCycle(db, u6, { label: 'Cycle 2026–2029' });
  assert.deepEqual(c.open.map((o) => [o.label, o.active]), [['Cycle 2023–2026', false], ['Cycle 2026–2029', true]]);
  assert.equal(jc.checklist(db, u6).total, 0); assert.equal(jc.simpleChecklist(db, u6).counts.done, 0); assert.equal(jc.ratings(db, u6).rows.length, 0);
  jc.setSimple(db, u6, 'IV.B.2.1', { done: true }); const second = state();
  assert.throws(() => jc.openCycle(db, u6, { label: 'cycle 2023–2026' }), { status: 409 });
  assert.throws(() => jc.renameCurrentCycle(db, u6, { label: 'Cycle 2023–2026' }), { status: 409 });
  const other = () => jc.cycles(db, u6).open.find((o) => !o.active).id;
  jc.switchCycle(db, u6, { id: other() }); assert.deepEqual(state(), first, 'the first cycle comes back whole');
  jc.switchCycle(db, u6, { id: other() }); assert.deepEqual(state(), second);
  jc.switchCycle(db, u6, { id: other() });
  assert.throws(() => jc.switchCycle(db, uid, { id: other() }), { status: 404 }, 'another user cannot open it');
  assert.throws(() => jc.saveCycle(db, u6, { next_label: 'Cycle 2026–2029' }), { status: 409 });
  c = jc.saveCycle(db, u6, { continue_with: other() });
  assert.equal(c.current.label, 'Cycle 2026–2029'); assert.equal(c.open.length, 1); assert.equal(c.saved[0].label, 'Cycle 2023–2026');
  assert.deepEqual(state(), second); assert.equal(jc.getCycle(db, u6, c.saved_id).full.total, first.t);
});

test('deadline alerts: once each at 7 days, 1 day and the day; a moved date starts again; done tasks stay quiet', async () => {
  const { dueAlerts } = await import('../src/calendar/service.js');
  const u3 = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES ('d@x.local', '!')").run().lastInsertRowid);
  const t = (title, due, status = 'open') => Number(db.prepare('INSERT INTO tasks (user_id, title, due_date, status) VALUES (?, ?, ?, ?)').run(u3, title, due, status).lastInsertRowid);
  const id = t('Submit report', '2027-03-10'); t('Finished', '2027-03-10', 'done'); t('Far', '2027-04-30');
  const at = (d) => dueAlerts(db, u3, d).items.map((i) => `${i.title}: ${i.when}`);
  assert.deepEqual(at('2027-03-02'), []);
  assert.deepEqual(at('2027-03-05'), ['Submit report: Due in 5 days'], 'opened late: the 7-day alert still comes');
  assert.deepEqual(at('2027-03-06'), []);
  assert.deepEqual(at('2027-03-09'), ['Submit report: Due tomorrow']);
  assert.deepEqual(at('2027-03-10'), ['Submit report: Due today']);
  assert.deepEqual(at('2027-03-10'), []); assert.deepEqual(at('2027-03-11'), []);
  db.prepare("UPDATE tasks SET due_date = '2027-03-18' WHERE id = ?").run(id);
  assert.deepEqual(at('2027-03-11'), ['Submit report: Due in 7 days']);
});
