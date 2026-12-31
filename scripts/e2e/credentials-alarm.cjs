// 1.5.0 in the real app: DBM-CHED credentials checklist (import a tracker workbook, claim, set document statuses,
// export), the alarm sound (files served, settings saved, preview plays and stops), the animated System Timer, and
// the sidebar (main compartments only, no Administrative Operations, no mode switcher).
//   npm run build && xvfb-run -a node scripts/e2e/credentials-alarm.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-jc-')); fs.mkdirSync(S + '/shots'); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const sheet = (name, title, header, rows) => { const ws = wb.addWorksheet(name); ws.addRow([title]); ws.mergeCells('A1:F1'); ws.addRow(header); for (const r of rows) ws.addRow(r); };
  sheet('🎤 Resource Speakerships', 'RESOURCE SPEAKERSHIPS', ['Date', 'Topic', 'Audience', 'Host / Organization', 'Location / Venue', 'Level', 'Invitation Letter', 'Program of Activity', 'Certificate of Appreciation', 'Authorization', 'Remarks / Action'],
    [[new Date('2024-11-21'), 'Study Habits and Wellbeing', 'Students', 'Sample College', 'Sample Campus', 'Local', '✔ YES', '✘ NO', '✔ YES', '🔄 PENDING', 'Secure the program']]);
  sheet('🏛️ Professional Organizations', 'ORGS', ['Organization Name', 'Type', 'Membership Type', 'Role / Position', 'Year Joined', 'Status', 'Certificate of Membership / ID Card (Secured?)'],
    [['Sample Association of Educators', 'National', 'Member', 'Member', 2020, 'Active', '✔ YES']]);
  sheet('📚 Educational Attainment', 'EDUCATION', ['Level of Education', 'Degree / Qualification', 'Field of Study', 'Institution', 'Year Completed', 'Honors', 'CAV / Diploma (Secured?)'],
    [['Doctorate (ASPIRATIONAL)', 'Doctor of Philosophy (PhD)', 'Psychology', 'Sample University', '', '', '☐ Future']]);
  const xlsx = S + '/tracker.xlsx'; await wb.xlsx.writeFile(xlsx);

  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data', SYNCHRONIA_DOWNLOAD_DIR: S + '/downloads' }, timeout: 90000 });
  const w = await app.firstWindow(); w.on('dialog', (d) => d.accept().catch(() => {}));
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await w.setViewportSize({ width: 1440, height: 950 });
  await w.waitForSelector('.eva-status', { timeout: 30000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  await api('PUT', '/profile', { full_name: 'Maria Santos' });

  // Sidebar: main compartments only
  const nav = await w.locator('.nav .nav-item').allInnerTexts();
  const names = nav.map((t) => t.replace(/^\d+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase());
  ok('The sidebar lists only main compartments', !names.some((n) => /LITERATURE|FACULTY DEVELOPMENT|PROFESSIONAL TIMELINE|BACKUP|QUICK CAPTURE|CORRESPONDENCE|MEETINGS|SECRETARIAT|ADMINISTRATIVE/.test(n)) && !names.includes('ACADEMIC WORKSPACE') && names.includes('EXTENSION AND ENGAGEMENT'), names.join(' · '));
  ok('No academic-mode switcher in the top bar', await w.locator('.mode-chip').count() === 0);
  await w.goto(w.url().replace(/\/[^/]*$/, '/admin')); await w.waitForTimeout(600);
  ok('Administrative Operations no longer exists', /not found/i.test(await w.locator('main').innerText()));

  // Credentials checklist: import, claim, document status, export
  await w.getByRole('link', { name: 'DBM-CHED Joint Circular (JC) No. 03, s. 2022' }).click(); await w.waitForSelector('.jc-one');
  const total = (await api('GET', '/portfolio/jc/simple')).body.counts.total;
  const reqRows = () => w.locator('.jc-one tr[id^="req-"]');
  const req = (code) => w.locator(`.jc-one tr[id="req-${code}"]`);
  ok('One full tracker: every requirement in one table, no tabs', await reqRows().count() === total && total > 80 && await w.locator('main [role="tablist"]').count() === 0, `${await reqRows().count()} of ${total}`);
  ok('Credentials Tracker is its own compartment under Professional Development, with the four KRAs', /\/credentials(\?|$)/.test(w.url()) && await w.locator('.jc-kra-tile').count() === 4);
  ok('It is not repeated inside the Portfolio', !(await w.evaluate(async () => (await (await fetch('/')).text()).includes('portfolio/credentials'))));
  ok('The source is stated once, not repeated', (await w.locator('main').innerText()).split('Source: DBM-CHED').length === 2);
  ok('The page is named for JC No. 3', /DBM-CHED Joint Circular \(JC\) No\. 03, s\. 2022/i.test(await w.locator('main .crumb').innerText()));
  await reqRows().nth(1).locator('.sc-na').click(); await w.waitForTimeout(700);
  ok('N/A greys a requirement out and leaves it out of the count', await w.locator('.jc-one tr.na').count() === 1 && new RegExp(`of ${total - 1} applicable · 1 N/A`).test(await w.locator('.jc-ready').innerText()), await w.locator('.jc-ready').innerText());
  await w.locator('.seg button', { hasText: /^N\/A$/ }).click(); await w.waitForTimeout(300);
  ok('The N/A filter lists it', await reqRows().count() === 1);
  await w.locator('.jc-one tr.na .sc-na').click(); await w.waitForTimeout(700);
  await w.locator('.seg button', { hasText: /^All$/ }).click(); await w.waitForTimeout(300);
  ok('Applies brings it back', await w.locator('.jc-one tr.na').count() === 0 && new RegExp(`of ${total} applicable`).test(await w.locator('.jc-ready').innerText()));
  await w.locator('input[type=file][accept=".xlsx"]').setInputFiles(xlsx);
  await w.waitForSelector('.jc-import', { timeout: 30000 });
  ok('The tracker is read and its rows listed for review', (await w.locator('.jc-imp-list li').count()) === 3);
  await w.screenshot({ path: S + '/shots/1-import.png' });
  await w.getByRole('button', { name: 'Import 3' }).click(); await w.waitForTimeout(1500);
  const c = (await api('GET', '/portfolio/jc')).body;
  const indOf = (code) => c.kras.flatMap((k) => k.criteria.flatMap((x) => x.indicators)).find((i) => i.code === code);
  const talk = indOf('III.B.1.5.1').claims[0];
  ok('Imported records are claimed with their document statuses', talk && talk.docs.map((d) => d.status).slice(0, 4).join(',') === 'secured,missing,secured,pending');
  ok('An aspirational degree becomes a planned goal with projected points', indOf('IV.B.1.4').claims[0]?.status === 'planned' && c.projected >= 40, `projected ${c.projected}`);
  ok('Estimated points and the document summary appear', /\d/.test(await w.locator('.jc-total b').innerText()) && c.counts.docs_missing >= 1);
  ok('The row shows its records and estimate', /1 record/.test(await req('III.B.1.5.1').locator('.jc-recs').innerText()) && /\d/.test(await req('III.B.1.5.1').locator('td.num').innerText()));
  await req('III.B.1.5.1').locator('.jc-recs').click(); await w.waitForTimeout(300);
  const grid = w.locator('.jc-one .jc-detail table.jc-matrix').first();
  const cols = await grid.locator('thead th.doc').allInnerTexts();
  ok('Records opens a records × documents grid under the requirement', cols.length === 4 && /invitation/i.test(cols[0]), cols.join(' | '));
  await grid.locator('tbody tr').first().locator('td.doc').nth(1).getByRole('checkbox').click(); await w.waitForTimeout(800);
  const c2 = (await api('GET', '/portfolio/jc')).body;
  ok('A missing document is ticked Secured in one click', c2.kras[2].criteria[1].indicators.find((i) => i.code === 'III.B.1.5.1').claims[0].docs[1].status === 'secured');
  const box = w.locator('.jc-one .jc-detail table.jc-matrix').first().locator('tbody tr').first().locator('td.doc').nth(3).getByRole('checkbox');
  await box.click({ button: 'right' }); await w.getByRole('menuitemradio', { name: 'Not applicable' }).click(); await w.waitForTimeout(700);
  const c3 = (await api('GET', '/portfolio/jc')).body;
  ok('Right-click marks a document Not applicable', c3.kras[2].criteria[1].indicators.find((i) => i.code === 'III.B.1.5.1').claims[0].docs[3].status === 'na');
  await box.focus(); await w.keyboard.press('p'); await w.waitForTimeout(700);
  const c4 = (await api('GET', '/portfolio/jc')).body;
  ok('The P key marks it Pending', c4.kras[2].criteria[1].indicators.find((i) => i.code === 'III.B.1.5.1').claims[0].docs[3].status === 'pending');
  await w.screenshot({ path: S + '/shots/3-requirements.png' });
  await w.locator('.seg button', { hasText: /^Planned goals$/ }).click(); await w.waitForTimeout(300);
  ok('The Planned goals filter shows the doctorate', await reqRows().count() === 1 && await req('IV.B.1.4').count() === 1);
  await req('IV.B.1.4').locator('.jc-recs').click(); await w.waitForTimeout(300);
  ok('…with the points it will add', /Doctor of Philosophy[\s\S]*\+40/i.test(await w.locator('.jc-one .jc-detail').last().innerText()));
  await w.locator('.seg button', { hasText: /^All$/ }).click(); await w.waitForTimeout(300);
  ok('Documents to secure next is part of the same page', await w.locator('details.jc-actions').count() === 1);
  await w.getByRole('button', { name: 'Word', exact: true }).click();
  await w.waitForFunction(() => /Exported/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  // The download finishes writing just after the message appears: wait for the file itself (busy machines are slower).
  let files = [];
  for (let t = 0; t < 30 && !files.some((f) => /Credentials_Tracker.*\.docx$/.test(f)); t++) { files = fs.existsSync(S + '/downloads') ? fs.readdirSync(S + '/downloads') : []; await w.waitForTimeout(500); }
  ok('The tracker exports to Word', files.some((f) => /Credentials_Tracker.*\.docx$/.test(f)), files.join(', '));
  await w.getByRole('button', { name: 'Excel', exact: true }).click();
  let files2 = [];
  for (let t = 0; t < 40 && !files2.some((f) => /Credentials_Tracker.*\.xlsx$/.test(f)); t++) { await w.waitForTimeout(500); files2 = fs.existsSync(S + '/downloads') ? fs.readdirSync(S + '/downloads') : []; }
  ok('…and to Excel', files2.some((f) => /Credentials_Tracker.*\.xlsx$/.test(f)), files2.join(', '));


  // Cycles: tick, save the cycle with the chosen resets, open and export the past cycle, then reset the claims too.
  await w.evaluate(() => window.scrollTo(0, 0));
  await req('IV.A.1').locator('input.sc-main').check(); await w.waitForTimeout(700);
  ok('A requirement is ticked before saving', await req('IV.A.1').evaluate((e) => e.classList.contains('done')));
  const cy0 = (await api('GET', '/portfolio/jc/cycles')).body;
  await w.getByRole('button', { name: /Save cycle and start the next/ }).click(); await w.waitForSelector('.jc-cycle-dlg');
  const dlg = w.locator('.jc-cycle-dlg');
  ok('The save dialog names this cycle and suggests the next', (await dlg.getByLabel('Save this cycle as').inputValue()) === cy0.current.label && /\d{4}/.test(await dlg.getByLabel('Name of the next cycle').inputValue()));
  ok('Untick and clear document statuses are chosen by default; removing claims, notes and N/A are not', await dlg.getByLabel(/Untick every requirement/).isChecked() && await dlg.getByLabel(/Clear the document statuses/).isChecked() && !(await dlg.getByLabel(/Remove the claimed records/).isChecked()) && !(await dlg.getByLabel(/Clear the notes/).isChecked()));
  await dlg.getByLabel('Save this cycle as').fill('Cycle 2025–2026'); await dlg.getByLabel('Name of the next cycle').fill('Cycle 2026–2027');
  await w.screenshot({ path: S + '/shots/4-save-cycle.png' });
  await dlg.getByRole('button', { name: 'Save cycle and start the next' }).click(); await w.waitForTimeout(1500);
  const cy1 = (await api('GET', '/portfolio/jc/cycles')).body; const j1 = (await api('GET', '/portfolio/jc')).body;
  ok('The cycle is saved and the next one starts', cy1.saved.length === 1 && cy1.saved[0].label === 'Cycle 2025–2026' && cy1.current.label === 'Cycle 2026–2027' && /Cycle 2026–2027/.test(await w.locator('.jc-cycle').innerText()));
  ok('Ticks are reset, claims are kept with their documents unchecked', await w.locator('.jc-one tr.done').count() === 0 && j1.counts.claims >= 2 && j1.counts.docs_secured === 0);
  await w.getByRole('button', { name: /Past cycles \(1\)/ }).click(); await w.waitForSelector('.jc-past');
  ok('Past cycles lists it with its figures', /Cycle 2025–2026[\s\S]*\d+ \/ \d+/.test(await w.locator('.jc-past').innerText()));
  await w.locator('.jc-past').getByRole('button', { name: 'Open' }).click(); await w.waitForSelector('.jc-snap');
  const snap = await w.locator('.jc-snap').innerText();
  ok('The saved cycle opens as it stood, read-only', /☑/.test(snap) && /Doctor of Philosophy/.test(snap) && await w.locator('.jc-snap input').count() === 0);
  await w.screenshot({ path: S + '/shots/5-past-cycle.png' });
  await w.locator('.jc-past').getByRole('button', { name: 'Excel' }).click();
  let files3 = [];
  for (let t = 0; t < 40 && !files3.some((f) => /Credentials_Tracker_JC3_Cycle_2025.*\.xlsx$/.test(f)); t++) { await w.waitForTimeout(500); files3 = fs.existsSync(S + '/downloads') ? fs.readdirSync(S + '/downloads') : []; }
  ok('A saved cycle exports to Excel', files3.some((f) => /Credentials_Tracker_JC3_Cycle_2025.*\.xlsx$/.test(f)), files3.join(', '));
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);
  await w.getByRole('button', { name: /Save cycle and start the next/ }).click(); await w.waitForSelector('.jc-cycle-dlg');
  await w.locator('.jc-cycle-dlg').getByLabel(/Remove the claimed records/).check();
  await w.locator('.jc-cycle-dlg').getByRole('button', { name: 'Save cycle and start the next' }).click(); await w.waitForTimeout(1500);
  const j2 = (await api('GET', '/portfolio/jc')).body; const cy2 = (await api('GET', '/portfolio/jc/cycles')).body;
  ok('Removing claims starts the next cycle clean; the records are suggested again', cy2.saved.length === 2 && j2.counts.claims === 0 && j2.counts.suggestions >= 1 && cy2.current.label === 'Cycle 2027–2028', `${j2.counts.claims} claims, ${j2.counts.suggestions} suggestions, ${cy2.current.label}`);
  ok('The portfolio records themselves are kept', (await api('GET', '/records/trainings')).body.items?.length >= 1 || (await api('GET', '/records/trainings')).body.length >= 1);
  ok('Earlier cycles keep their claims', (await api('GET', `/portfolio/jc/cycles/${cy1.saved[0].id}`)).body.summary.claims >= 2);

  // CV: the reclassification type is the default for a new CV
  const cv = await api('POST', '/cv', { name: 'Reclassification CV', cv_type: 'reclassification' });
  ok('A DBM-CHED reclassification CV can be created', cv.status === 201);

  // Alarm sound
  const sounds = await w.evaluate(async () => Promise.all(['battle-loop', 'warning', 'restored'].map(async (n) => { const r = await fetch(`/sounds/${n}.flac`); const b = await r.arrayBuffer(); return [n, r.status, b.byteLength]; })));
  ok('The alarm sounds are served', sounds.every(([, s, n]) => s === 200 && n > 100000), JSON.stringify(sounds));
  const decoded = await w.evaluate(async () => { const ctx = new AudioContext(); const b = await ctx.decodeAudioData(await (await fetch('/sounds/battle-loop.flac')).arrayBuffer()); return [b.duration, b.numberOfChannels, b.sampleRate]; });
  ok('The battle march decodes to its exact loop length', Math.abs(decoded[0] - 13.913) < 0.01 && decoded[1] === 2, decoded.join(' · '));
  await w.getByRole('link', { name: 'Settings' }).click(); await w.waitForSelector('.alarm-set');
  await w.getByRole('radio', { name: 'Simple beeps' }).click(); await w.waitForTimeout(600);
  ok('Choosing simple beeps is saved', (await api('GET', '/preferences')).body.alarm_style === 'beep');
  await w.getByRole('radio', { name: 'Battle march' }).click(); await w.waitForTimeout(600);
  ok('Choosing the battle march is saved', (await api('GET', '/preferences')).body.alarm_style === 'battle');
  ok('No academic-mode panel in Settings', !/Academic mode/i.test(await w.locator('main').innerText()));
  await w.getByRole('button', { name: 'Preview' }).click(); await w.waitForTimeout(1500);
  ok('Preview plays the march and offers Stop', await w.getByRole('button', { name: 'Stop' }).count() === 1);
  await w.getByRole('button', { name: 'Stop' }).click(); await w.waitForTimeout(800);
  ok('Stop ends the preview', await w.getByRole('button', { name: 'Preview' }).count() === 1);
  await w.screenshot({ path: S + '/shots/3-alarm.png' });

  // Animated timer and system down
  await w.getByRole('link', { name: 'System Timer' }).click(); await w.waitForSelector('.tmr');
  await w.getByRole('button', { name: 'Start' }).click(); await w.waitForTimeout(1200);
  ok('The running timer shows its animated system backdrop', await w.locator('.tmr.running .tmr-bg .tmr-rings').count() === 1 && await w.locator('.tmr-segs i.on').count() > 40 && await w.locator('canvas.tmr-wave').count() === 1);
  await w.evaluate(() => { const s = JSON.parse(localStorage.getItem('synchronia-timer')); s.endsAt = Date.now() + 1200; s.warned = [300000, 60000]; localStorage.setItem('synchronia-timer', JSON.stringify(s)); });
  await w.reload(); await w.waitForSelector('.tmr'); await w.waitForSelector('.tmr-down', { timeout: 8000 });
  ok('When time runs out, the system-down pop-up appears', await w.locator('.tmr-down').count() === 1);
  await w.screenshot({ path: S + '/shots/4-down.png' });
  await w.getByRole('button', { name: 'Dismiss' }).click(); await w.waitForTimeout(500);
  ok('Dismiss closes it', await w.locator('.tmr-down').count() === 0);

  ok('No errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshots in ${S}/shots`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
