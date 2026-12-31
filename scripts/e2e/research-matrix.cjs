// Literature matrix and instrument validation register in the real app, plus the separate Research sidebar group.
//   npm run build && xvfb-run -a node scripts/e2e/research-matrix.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path'); const os = require('os');
const S = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-matrix-')); fs.mkdirSync(path.join(S, 'shots')); fs.mkdirSync(path.join(S, 'downloads')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x && !c ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: path.join(S, 'data'), SYNCHRONIA_DOWNLOAD_DIR: path.join(S, 'downloads') }, timeout: 300000 });
  const w = await app.firstWindow(); w.on('dialog', (d) => d.accept().catch(() => {}));
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await w.setViewportSize({ width: 1440, height: 950 });
  await w.waitForSelector('.eva-status', { timeout: 300000 });
  const go = (r) => w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r);
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const shot = (n) => w.screenshot({ path: path.join(S, 'shots', n) });
  const thisYear = new Date().getFullYear();
  await api('PUT', '/profile', { full_name: 'Maria Santos' });

  // Sidebar: Research has its own group
  const groups = await w.locator('.nav-group').evaluateAll((gs) => gs.map((g) => [g.getAttribute('aria-label'), [...g.querySelectorAll('a.nav-item')].map((a) => a.textContent.replace(/^\d+/, '').trim())]));
  const g = Object.fromEntries(groups);
  ok('Sidebar: no Teaching group or Academic Workspace', !g.Teaching && !JSON.stringify(groups).includes('Academic Workspace'), JSON.stringify(groups));
  ok('Sidebar: Research and Extension holds Research Development and Extension', JSON.stringify(g['Research and Extension']) === JSON.stringify(['Research Development', 'Extension and Engagement']), JSON.stringify(groups));
  ok('Sidebar numbering still runs in order', (await w.locator('.nav-group a.nav-item').allInnerTexts()).map((t) => t.match(/^\s*(\d+)/)?.[1]).filter(Boolean).join(',').startsWith('00,01,02,03,04,05,06'));

  // ── Literature matrix ──
  const A = (await api('POST', '/records/literature', { title: 'Procedural justice versus risk factors for offending', authors: 'Penner, Erika; Viljoen, Jodi', year: '2014', sample: '92 youth on probation (67 male, 25 female)',
    design: 'Prospective longitudinal study', measures: 'Perceptions of procedural justice; Perceptions of legitimacy; Self-reported offending', findings: 'Procedural justice predicted offending at 3 months but not 6 months', limitations: 'Small sample', relevance: 'Source of legitimacy items' })).body;
  const B = (await api('POST', '/records/literature', { title: 'Adolescent contact, lasting impact?', authors: 'Cauffman, Elizabeth', year: '2023', sample: 'Two multisite longitudinal studies' })).body;
  await api('POST', '/records/literature', { title: 'Psychometric properties of a resilience scale', year: '2023' });
  await w.getByRole('link', { name: /Research Development/ }).click();
  // Research Development's sections are sub-items under it in the sidebar
  const subs = (await w.locator('.nav-subs .nav-sub').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  ok('Sidebar lists every Research Development section under it', subs.join('|') === '04.1 Dashboard|04.2 Projects|04.3 Literature review|04.4 Instruments and validation|04.5 Manuscripts|04.6 Publications|04.7 Stages', subs.join('|'));
  ok('On Research Development, Dashboard is the current section', /Dashboard/.test(await w.locator('.nav-sub.active').innerText()));
  ok('With the sidebar showing the sections, the page does not repeat them', !(await w.locator('.res-page > .tabs').isVisible()));
  // Research statistics on the dashboard
  await w.waitForSelector('.rs-kpis');
  const kpis = (await w.locator('.rs-kpis .stat .k').allInnerTexts()).map((t) => t.trim().toLowerCase());
  ok('Dashboard: research statistics tiles', kpis.join('|') === 'active projects|publications|presentations|instruments validated|sources reviewed|submissions in review', kpis.join('|'));
  ok('Sources reviewed counts the literature (3, 1 fully coded)', /^3$/.test((await w.locator('.rs-kpis .stat', { hasText: 'Sources reviewed' }).locator('.v').innerText()).trim()) && /1 fully coded/.test(await w.locator('.rs-kpis .stat', { hasText: 'Sources reviewed' }).innerText()));
  ok('Output per year lists six years, this year first', (await w.locator('.rs-years tbody th').allInnerTexts()).join(',') === Array.from({ length: 6 }, (_, i) => String(thisYear - i)).join(','));
  ok('Literature panel shows the coding split', /Fully coded\s*1[\s\S]*In progress\s*1[\s\S]*Not started\s*1/.test(await w.locator('.panel', { hasText: 'Literature review' }).last().innerText()));
  await shot('dashboard-stats.png');
  await w.locator('.nav-sub', { hasText: 'Literature review' }).click(); await w.waitForSelector('.lm');
  ok('Clicking a section in the sidebar opens it and marks it current', /Literature review/.test(await w.locator('.nav-sub.active').innerText()) && /tab=literature/.test(w.url()));
  const heads = await w.locator('.lm thead th').allInnerTexts();
  ok('Matrix columns: Source, Sample, Design, Measures, Key findings, Limitations, Relevance', heads.slice(0, 7).map((h) => h.trim().toUpperCase()).join('|') === 'SOURCE|SAMPLE|DESIGN|MEASURES|KEY FINDINGS|LIMITATIONS|RELEVANCE TO MY RESEARCH', heads.join('|'));
  const rowA = w.locator('.lm tbody tr', { hasText: 'Procedural justice' });
  ok('Measures show one tag each', await rowA.locator('.lm-chip').count() === 3);
  ok('Coding status is shown per source', /Fully coded/i.test(await rowA.locator('.lm-coding').innerText()));
  ok('Progress: 1 of 3 sources with every field filled', /1 of 3 sources with every field filled/.test(await w.locator('.lm-progress-text').innerText()));
  ok('Filters: All 3 / In progress 1 / Not started 1 / Fully coded 1', (await w.locator('.lm-status .seg button').allInnerTexts()).join('|').toLowerCase() === 'all 3|in progress 1|not started 1|fully coded 1', (await w.locator('.lm-status .seg button').allInnerTexts()).join('|'));
  await shot('matrix.png');

  // Edit a cell in place
  const rowB = w.locator('.lm tbody tr', { hasText: 'Adolescent contact' });
  await rowB.locator('.lm-cell').nth(1).locator('.lm-view').click();
  await w.locator('.lm-input').fill('Narrative review of two longitudinal studies');
  await w.locator('.lm-progress-text').click(); await w.waitForTimeout(700);
  ok('Click a cell, type, click away: saved', (await api('GET', `/records/literature/${B.id}`)).body.design === 'Narrative review of two longitudinal studies');
  ok('…and the cell shows it', /Narrative review/.test(await rowB.locator('.lm-cell').nth(1).innerText()));
  await rowB.locator('.lm-cell').nth(2).locator('.lm-view').click();
  await w.locator('.lm-input').fill('Offending\nPsychosocial maturity'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(700);
  ok('Ctrl+Enter saves; a list field shows tags', await rowB.locator('.lm-chip').count() === 2 && (await api('GET', `/records/literature/${B.id}`)).body.measures === 'Offending\nPsychosocial maturity');
  await rowB.locator('.lm-cell').nth(3).locator('.lm-view').click();
  await w.locator('.lm-input').fill('should not be kept'); await w.keyboard.press('Escape'); await w.waitForTimeout(500);
  ok('Escape cancels the edit', !(await api('GET', `/records/literature/${B.id}`)).body.findings && await w.locator('.drawer').count() === 0);
  await w.locator('.lm-status .seg button', { hasText: 'Not started' }).click();
  await w.waitForFunction(() => document.querySelectorAll('.lm tbody tr').length === 1, null, { timeout: 5000 }).catch(() => {}); // the filter is applied by the database
  ok('Filter: Not started lists only unread sources', (await w.locator('.lm tbody tr').count()) === 1 && /resilience scale/.test(await w.locator('.lm tbody').innerText()));
  await w.locator('.lm-status .seg button', { hasText: /^All/ }).click(); await w.waitForTimeout(600);

  // Manage fields: add one of your own, hide one
  await w.getByRole('button', { name: 'Manage fields' }).click(); await w.waitForSelector('.lm-manage');
  await w.getByLabel('New field name').fill('Reliability reported'); await w.getByRole('button', { name: 'Add field' }).click();
  await w.getByLabel('Show Limitations').uncheck();
  await shot('manage-fields.png');
  await w.getByRole('button', { name: 'Save fields' }).click(); await w.waitForTimeout(800);
  const heads2 = (await w.locator('.lm thead th').allInnerTexts()).map((h) => h.trim().toUpperCase());
  ok('Your own field becomes a column', heads2.includes('RELIABILITY REPORTED'), heads2.join('|'));
  ok('A hidden field is no longer a column', !heads2.includes('LIMITATIONS'));
  ok('The fully coded source is now in progress (new field empty)', /In progress/i.test(await rowA.locator('.lm-coding').innerText()));
  const relCol = heads2.indexOf('RELIABILITY REPORTED') - 1;
  await rowA.locator('.lm-cell').nth(relCol).locator('.lm-view').click();
  await w.locator('.lm-input').fill('α = .89'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(800);
  ok('Filling it codes the source fully again', /Fully coded/i.test(await rowA.locator('.lm-coding').innerText()) && (await api('GET', `/records/literature/${A.id}`)).body.custom_json?.c_reliability_reported === 'α = .89');
  await w.getByLabel('Year published').selectOption('2014'); await w.waitForTimeout(600);
  ok('Year filter', (await w.locator('.lm tbody tr').count()) === 1);
  await w.getByLabel('Year published').selectOption(''); await w.waitForTimeout(500);
  await w.getByRole('button', { name: 'Export to Excel' }).click(); await w.waitForTimeout(1500);
  await w.getByRole('button', { name: 'Export to Word' }).click();
  for (let i = 0; i < 40 && !fs.readdirSync(path.join(S, 'downloads')).some((f) => f.endsWith('.docx')); i++) await w.waitForTimeout(250);
  const toasts = (await w.locator('.toast').allInnerTexts()).join(' | ');
  const files = fs.readdirSync(path.join(S, 'downloads'));
  ok('Exports to Excel and Word', /Saved .*Literature_Review_Matrix/.test(toasts) && files.some((f) => f.endsWith('.xlsx')) && files.some((f) => f.endsWith('.docx')), toasts + ' · ' + files.join(','));
  ok('The matrix scrolls inside its frame; the page does not scroll sideways', await w.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth + 1));

  // ── Instrument validation register ──
  await w.locator('.nav-sub', { hasText: 'Instruments and validation' }).click(); await w.waitForSelector('.vr-years');
  ok('Instruments open on the validation register, on this year', await w.locator('.vr-years [aria-selected=true]').innerText().then((t) => t.startsWith(String(thisYear))));
  await w.getByRole('button', { name: 'Record a validation' }).click(); await w.waitForSelector('.drawer form');
  ok('A new validation is filed under the year shown', await w.locator('.drawer').getByLabel(/^Year/).inputValue() === String(thisYear));
  await w.locator('.drawer').getByLabel(/^Instrument name/).fill('Academic Resilience Scale');
  await w.locator('.drawer').getByLabel(/^Acronym/).fill('ARS-30');
  await w.locator('.drawer').getByLabel(/^Validation done/).fill('Translation; Content validity; CFA; Internal consistency');
  await w.locator('.drawer').getByLabel(/^My role/).selectOption('lead_psychometrician');
  await w.locator('.drawer').getByLabel(/^Sample size/).fill('412');
  await w.locator('.drawer').getByLabel(/^Reliability/).fill('α = .91; ω = .92');
  await w.locator('.drawer').getByRole('button', { name: /^Save/ }).first().click(); await w.waitForTimeout(1200);
  if (await w.locator('.drawer').count()) { await w.keyboard.press('Escape'); await w.waitForTimeout(300); }
  ok('It appears in this year’s table', /Academic Resilience Scale \(ARS-30\)/.test(await w.locator('.vr-table').innerText()) && /N = 412/.test(await w.locator('.vr-table').innerText()));
  ok('Validation types show as tags', await w.locator('.vr-table .vr-tags .tag').count() === 4);
  await api('POST', '/records/instrument_validations', { year: 2024, instrument: 'Teacher Burnout Inventory', validation_types: 'Content validity', role: 'expert_validator', status: 'completed', end_date: '2024-10-04' });
  await api('POST', '/records/instrument_validations', { year: 2024, instrument: 'Career Adaptability Scale', role: 'co_validator', status: 'ongoing' });
  await api('POST', '/records/instrument_validations', { year: 2025, instrument: 'Filipino Wellbeing Index', role: 'statistician', status: 'completed', sample_size: 300 });
  await w.reload(); await w.waitForSelector('.vr-years'); await w.waitForTimeout(500);
  const tabs = (await w.locator('.vr-years [role=tab]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  ok('A tab per year, newest first, each with its count, then All years', tabs.join('|').toLowerCase() === `${thisYear} 1|2025 1|2024 2|all years 4`, tabs.join('|'));
  await w.locator('.vr-years [role=tab]', { hasText: '2024' }).click(); await w.waitForTimeout(600);
  ok('2024 shows only 2024', (await w.locator('.vr-table tbody tr').count()) === 2 && /year=2024/.test(w.url()));
  ok('Summary of the year', /2 validations in 2024/.test(await w.locator('.vr-summary').innerText()) && /1 completed/.test(await w.locator('.vr-summary').innerText()));
  await shot('register-2024.png');
  await w.reload(); await w.waitForSelector('.vr-years');
  ok('The year tab survives a reload', await w.locator('.vr-years [aria-selected=true]').innerText().then((t) => t.startsWith('2024')));
  await w.getByRole('button', { name: 'Export 2024 to Excel' }).click();
  for (let i = 0; i < 40 && !fs.readdirSync(path.join(S, 'downloads')).some((f) => /Register_2024/.test(f)); i++) await w.waitForTimeout(250);
  ok('Exports one year', fs.readdirSync(path.join(S, 'downloads')).some((f) => /Register_2024.*\.xlsx$/.test(f)), (await w.locator('.toast').allInnerTexts()).join(' | '));
  await w.locator('.vr-years [role=tab]', { hasText: 'All years' }).click(); await w.waitForTimeout(600);
  ok('All years lists every validation with its year', (await w.locator('.vr-table tbody tr').count()) === 4 && (await w.locator('.vr-table thead th').allInnerTexts()).some((h) => /year/i.test(h)));
  await w.locator('.vr-table tbody tr', { hasText: 'Teacher Burnout' }).getByRole('button').first().click(); await w.waitForSelector('.drawer');
  ok('A row opens its record', /Teacher Burnout Inventory/.test(await w.locator('.drawer').innerText()));
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);
  await w.getByRole('radio', { name: 'Development lab' }).click(); await w.waitForTimeout(500);
  ok('The development lab is still there', await w.getByRole('button', { name: 'New instrument' }).count() === 1);

  await w.locator('.nav-sub', { hasText: 'Dashboard' }).click(); await w.waitForSelector('.rs-kpis'); await w.waitForTimeout(500);
  const val = await w.locator('.rs-kpis .stat', { hasText: 'Instruments validated' }).innerText();
  ok('Dashboard counts the validations (4, by year)', /^\s*4\b/.test(val) && new RegExp(`1 in ${thisYear}`).test(val), val);
  ok('Validation work by role', /Lead psychometrician\s*1/.test(await w.locator('.panel', { hasText: 'Validation work' }).innerText()));
  await shot('dashboard-stats-2.png');
  // Collapsed sidebar: the page shows its own section tabs again
  await w.getByRole('button', { name: 'Collapse navigation' }).click(); await w.waitForTimeout(400);
  ok('Sidebar collapsed: the page shows its section tabs', await w.locator('.res-page > .tabs').isVisible() && !(await w.locator('.nav-subs').isVisible()));
  await w.getByRole('button', { name: 'Expand navigation' }).click(); await w.waitForTimeout(300);
  // Light theme and a narrow window
  await w.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.dataset.tone = 'light'; });
  await go('/research?tab=literature'); await w.waitForSelector('.lm'); await shot('matrix-light.png');
  await w.setViewportSize({ width: 900, height: 800 }); await w.waitForTimeout(400);
  ok('Narrow window: the page shows its section tabs', await w.locator('.res-page > .tabs').isVisible());
  ok('Narrow window: no sideways page scroll', await w.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  ok('No page errors', !errors.length, errors.slice(0, 3).join(' | '));
  const pass = R.filter(Boolean).length; console.log(`\n${pass}/${R.length} checks passed — screenshots in ${path.join(S, 'shots')}`);
  await app.close(); process.exit(pass === R.length ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message.split('\n').slice(0, 6).join('\n')); process.exit(2); });
