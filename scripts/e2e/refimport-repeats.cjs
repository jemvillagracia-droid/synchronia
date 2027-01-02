// Importing RIS and BibTeX references, and repeating tasks, in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/refimport-repeats.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-refimp-')); const R = [];
const ok = (n, c, d = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : `  ${d}`}`); };
const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' } });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  w.setDefaultTimeout(8000); const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  const api = (m, u, x) => w.evaluate(async ([m, u, x]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: x ? JSON.stringify(x) : undefined }); return r.json(); }, [m, u, x]);
  const go = async (u) => { await w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u); await w.waitForTimeout(1200); };
  const shot = (n) => w.screenshot({ path: `${S}/${n}.png` });
  const ris = S + '/zotero.ris'; const bib = S + '/scholar.bib'; const bad = S + '/notes.txt';
  fs.writeFileSync(ris, ['TY  - JOUR', 'AU  - Reyes, Ana C.', 'TI  - Burnout among Filipino teachers', 'T2  - Philippine Journal of Psychology', 'PY  - 2021', 'DO  - 10.1000/pjp.2021.3', 'ER  - ', 'TY  - BOOK', 'AU  - Peña, José', 'TI  - Psychometrics for practice', 'PY  - 2019', 'PB  - UP Press', 'ER  - ', 'TY  - JOUR', 'AU  - Lim, Carla', 'TI  - Resilience in state university students', 'JO  - Asian Journal of Education', 'PY  - 2023', 'ER  - ', ''].join('\r\n'));
  fs.writeFileSync(bib, '@article{a, title={Burnout among Filipino Teachers}, author={Reyes, Ana C.}, year={2021}}\n@inproceedings{b, title={Online assessment in {ASEAN}}, author={Mu{\\~n}oz, Carlo and Tan, Lea}, booktitle={Proc. of ICE}, year={2022}}');
  fs.writeFileSync(bad, 'just notes');
  await api('POST', '/records/literature', { item_type: 'journal_article', title: 'Burnout among Filipino teachers', year: '2021', findings: 'My own notes' });

  await go('/research?tab=literature');
  const top = async (n) => (await w.getByRole('button', { name: n, exact: true }).boundingBox()).y;
  ok('The tools stay on one line', Math.abs(await top('Import') - await top('Export to Word')) < 12);
  const input = w.locator('input[type=file][aria-label="Reference file"]');
  await input.setInputFiles(ris);
  const m = w.getByRole('dialog', { name: 'Import references' }); await m.waitFor();
  ok('The preview says what is new and what is already here', /2 new, 1 already/.test((await m.innerText()).replace(/\s+/g, ' ')) && await m.getByText('Already here').count() === 1, await m.innerText());
  ok('Nothing is saved by the preview', (await api('GET', '/research/literature')).total === 1);
  await w.waitForTimeout(700); await shot('import');
  await m.getByRole('button', { name: 'Add 2 references' }).click(); await m.waitFor({ state: 'detached' }); await w.waitForTimeout(600);
  const list = await api('GET', '/research/literature');
  ok('The new ones are added; your own entry is unchanged', list.total === 3 && list.items.find((l) => /Burnout/.test(l.title)).findings === 'My own notes');
  ok('They appear in the matrix, accents intact', await w.getByText('Psychometrics for practice').count() > 0 && (await w.locator('.lm').innerText()).includes('Peña, José'));
  await input.setInputFiles(bad); await w.waitForTimeout(600);
  ok('A file without references is refused plainly', await w.getByText(/No references were found/).count() > 0 && await m.count() === 0);
  await input.setInputFiles(ris); await m.waitFor();
  ok('Importing the same file again adds nothing', await m.getByRole('button', { name: 'Nothing new to add' }).isDisabled());
  await w.keyboard.press('Escape');
  const p = await api('POST', '/records/research_projects', { title: 'Burnout study' });
  await go(`/research/projects/${p.id}?tab=literature`);
  await input.setInputFiles(bib); await m.waitFor(); await m.getByRole('button', { name: 'Add 1 reference' }).click(); await m.waitFor({ state: 'detached' }); await w.waitForTimeout(800);
  const ws = await api('GET', `/research/projects/${p.id}`);
  ok('BibTeX into a project: the new one and the one you had are both linked', ws.literature.length === 2 && ws.literature.some((l) => l.authors === 'Muñoz, Carlo; Tan, Lea'), JSON.stringify(ws.literature?.map((l) => l.authors)));
  await shot('project');

  // Repeating tasks
  await go('/');
  await w.getByText('Gestalt', { exact: true }).first().click();
  const g = w.locator('form.gi'); await g.waitFor();
  const box = () => g.boundingBox(); await w.waitForTimeout(400); const b1 = await box();
  await g.getByLabel('Title').fill('Submit accomplishment report'); await g.getByLabel('Due date').fill(ymd(1)); await g.getByLabel('Repeats').selectOption('weekly');
  await shot('gestalt');
  await g.getByRole('button', { name: 'Accomplishment' }).click(); await w.waitForTimeout(300); const b2 = await box();
  ok('The Gestalt pop-up keeps one size', Math.abs(b1.height - b2.height) < 1, `${b1.height} ${b2.height}`);
  await g.getByRole('button', { name: 'Task', exact: true }).click(); await w.waitForTimeout(200);
  await g.locator('button[type=submit]').click(); await g.waitFor({ state: 'detached' }); await w.waitForTimeout(800);
  await w.getByRole('button', { name: /Deadlines/ }).first().click(); await w.waitForTimeout(700);
  ok('The dashboard says it repeats', await w.getByText(/repeats weekly/).count() > 0);
  await w.getByLabel(/Mark “Submit accomplishment report” done/).click(); await w.waitForTimeout(900);
  ok('Marking it done says when the next one is due', await w.getByText(/The next one is due/).count() > 0);
  const tasks = (await api('GET', '/records/tasks?limit=50')).items;
  ok('The next one is a week later', tasks.some((t) => t.status === 'open' && t.due_date === ymd(8)) && tasks.filter((t) => t.title === 'Submit accomplishment report').length === 2, JSON.stringify(tasks));
  await shot('nexus');
  ok('…and the deadlines panel shows it', await w.getByLabel(/Mark “Submit accomplishment report” done/).count() === 1);
  ok('No errors on the page', errors.length === 0, errors.join(' | '));
  await app.close(); console.log(`${R.filter(Boolean).length}/${R.length} passed  ${S}`); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL  crashed', e.message); process.exit(1); });
