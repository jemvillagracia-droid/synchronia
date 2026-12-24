// Reference styles, saved references, pages of a large matrix, and copy/paste in the real app.
//   npm run build && xvfb-run -a node scripts/e2e/reference-styles.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path'); const os = require('os');
const S = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-refstyles-')); fs.mkdirSync(path.join(S, 'shots')); fs.mkdirSync(path.join(S, 'downloads')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x && !c ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: path.join(S, 'data'), SYNCHRONIA_DOWNLOAD_DIR: path.join(S, 'downloads') }, timeout: 300000 });
  const w = await app.firstWindow(); w.on('dialog', (d) => d.accept().catch(() => {}));
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await w.setViewportSize({ width: 1440, height: 950 });
  await w.waitForSelector('.eva-status', { timeout: 300000 });
  const go = (r) => w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r);
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const clip = { write: (t) => app.evaluate(({ clipboard }, t) => clipboard.writeText(t), t), text: () => app.evaluate(({ clipboard }) => clipboard.readText()), html: async () => {
    await w.evaluate(() => { const d = document.createElement('div'); d.id = 'paste-probe'; d.contentEditable = 'true'; d.style.cssText = 'position:fixed;left:0;top:0;width:10px;height:10px;opacity:0'; document.body.append(d); d.focus(); });
    await w.keyboard.press('Control+V'); await w.waitForTimeout(200);
    return w.evaluate(() => { const d = document.getElementById('paste-probe'); const h = d.innerHTML; d.remove(); return h; });
  } };
  const shot = (n) => w.screenshot({ path: path.join(S, 'shots', n) });
  await api('PUT', '/profile', { full_name: 'Maria Santos' });

  // A library of 250 sources (pages of 100) plus one well-described article.
  const A = (await api('POST', '/records/literature', { item_type: 'journal_article', title: 'Academic resilience among Filipino students', authors: 'Santos, Maria Rosa; Lim, Jose P.', year: '2099',
    source: 'Philippine Journal of Psychology', volume: '57', issue: '2', pages: '45-67', doi: '10.31710/pjp.57.2', sample: '612 students' })).body;
  await w.evaluate(async () => {
    const post = (b) => fetch('/api/records/literature', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: JSON.stringify(b) });
    for (let i = 0; i < 249; i += 25) await Promise.all(Array.from({ length: Math.min(25, 249 - i) }, (_, j) => post({ title: `Bulk study ${String(i + j).padStart(3, '0')}`, authors: 'Reyes, Ana', year: '2001', ...(j % 2 ? { sample: 'n = 100' } : {}) })));
  });
  await go('/research?tab=literature'); await w.waitForSelector('.lm-wrap');
  await w.waitForTimeout(800);

  // ── Pages ──
  ok('Counts cover every source, not just the page', /of 250 sources/.test(await w.locator('.lm-progress-text').innerText()), await w.locator('.lm-progress-text').innerText());
  ok('The first page holds 100 sources', await w.locator('.lm tbody tr').count() === 100);
  ok('Pager: page 1 of 3', (await w.locator('.lm-pager').first().innerText()).includes('of 3') && await w.locator('.lm-pagein').first().inputValue() === '1');
  await w.locator('.lm-pager').first().getByRole('button', { name: 'Next page' }).click(); await w.waitForTimeout(700);
  ok('Next page shows sources 101–200', /Showing 101–200 of 250/.test(await w.locator('.lm-wrap ~ .row').innerText()));
  await w.locator('.lm-pagein').first().fill('3'); await w.keyboard.press('Enter'); await w.waitForTimeout(700);
  ok('Typing a page number jumps to it (50 on the last page)', await w.locator('.lm tbody tr').count() === 50);
  await w.locator('.lm-status .seg button', { hasText: 'Not started' }).click(); await w.waitForTimeout(700);
  const notStarted = (await api('GET', '/research/literature?status=not_started')).body;
  ok(`Coding filter counts and pages across the whole library (${notStarted.counts.not_started} not started)`, new RegExp(`Not started ${notStarted.counts.not_started}`, 'i').test(await w.locator('.lm-status .seg').innerText()) && notStarted.counts.not_started > 100 && notStarted.shown === notStarted.counts.not_started && await w.locator('.lm tbody tr').count() === 100 && await w.locator('.lm-pagein').first().inputValue() === '1', await w.locator('.lm-status .seg').innerText());
  await w.locator('.lm-status .seg button', { hasText: /^All/ }).click(); await w.waitForTimeout(700);

  // ── Reference column and style ──
  await w.getByRole('button', { name: 'Manage fields' }).click(); await w.waitForSelector('.lm-manage');
  await w.locator('.lm-fields li', { has: w.locator('input[value="Reference"]') }).locator('input[type=checkbox]').check();
  await w.getByRole('button', { name: 'Save fields' }).click(); await w.waitForTimeout(900);
  const rowA = w.locator('tr', { hasText: 'Academic resilience among Filipino' });
  ok('Reference column shows APA 7th with the journal in italics', /Santos, M\. R\., & Lim, J\. P\. \(2099\)/.test(await rowA.locator('.lm-refcell').innerText()) && await rowA.locator('.lm-refcell i', { hasText: 'Philippine Journal of Psychology' }).count() === 1);
  ok('Reference column does not count towards coding', /In progress/i.test(await rowA.locator('.lm-coding').innerText()));
  const styleOpts = await w.locator('select[aria-label="Reference style"] option').count();
  ok(`Reference style list offers ${styleOpts} styles`, styleOpts >= 14);
  await w.selectOption('select[aria-label="Reference style"]', 'mla9'); await w.waitForTimeout(900);
  ok('Choosing MLA 9th changes the column', /Santos, Maria Rosa, and Jose P\. Lim\. “Academic Resilience among Filipino Students\.”/.test(await rowA.locator('.lm-refcell').innerText()), await rowA.locator('.lm-refcell').innerText());
  ok('…and is remembered', (await api('GET', '/research/literature/styles')).body.style === 'mla9');
  await rowA.locator('.lm-refcell .lm-view').click();
  await w.locator('.lm-input').fill('Santos, María Rosa, and José P. Lim. “Academic Resilience.” PJP, vol. 57, 2099.'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(900);
  ok('Editing the reference saves it for MLA, marked “Saved by you”', /Saved by you/i.test(await rowA.locator('.lm-refcell').innerText()) && (await api('GET', `/records/literature/${A.id}`)).body.saved_refs_json?.mla9?.startsWith('Santos, María Rosa'));
  await shot('matrix-reference-column.png');

  // ── Copy this page's references (rich text and plain text) ──
  await w.locator('.lm-pagein').first().fill('1'); await w.keyboard.press('Enter'); await w.waitForTimeout(600);
  await w.getByRole('button', { name: /Copy this page's references/ }).click(); await w.waitForTimeout(500);
  const t = await clip.text(); const h = await clip.html();
  ok('Copied 100 references, one per paragraph with a blank line between', t.split('\n\n').length === 100, String(t.split('\n\n').length));
  ok('Rich copy: 100 paragraphs with a hanging indent for Word', (h.match(/<p [^>]*text-indent:\s*-0\.5in/g) || []).length === 100, h.slice(0, 400));

  // ── Source drawer: every style, copy, save, go back ──
  await rowA.locator('.lm-title').click(); await w.waitForSelector('.refpanel');
  ok('Drawer shows the reference in your style and the saved one', /MLA 9th/i.test(await w.locator('.refpanel').innerText()) && /Saved by you/i.test(await w.locator('.refpanel').innerText()));
  await w.locator('.refpanel').getByRole('button', { name: /All \d+ styles/ }).click();
  const n = await w.locator('.refpanel-list > li').count();
  ok(`Drawer lists all ${n} styles`, n >= 14);
  const ieeeRow = w.locator('.refpanel-list > li', { hasText: 'IEEE' });
  await ieeeRow.getByRole('button', { name: /Copy the IEEE reference/ }).click(); await w.waitForTimeout(400);
  ok('Copy one style: IEEE text with italics in the rich copy', /^\[1\] M\. R\. Santos and J\. P\. Lim, “Academic resilience among Filipino students,”/.test(await clip.text()) && /<i>Philippine Journal of Psychology<\/i>/.test(await clip.html()), await clip.text());
  const vanRow = w.locator('.refpanel-list > li', { hasText: 'Vancouver' });
  await vanRow.getByRole('button', { name: /Edit the Vancouver/ }).click();
  await vanRow.locator('textarea').fill('1. Santos MR, Lim JP. Academic resilience. Philipp J Psychol. 2099;57(2):45-67.');
  await vanRow.getByRole('button', { name: 'Save reference' }).click(); await w.waitForTimeout(800);
  ok('Saving a corrected Vancouver reference', (await api('GET', `/records/literature/${A.id}`)).body.saved_refs_json?.vancouver?.includes('Philipp J Psychol'));
  await w.locator('.refpanel-list > li', { hasText: 'Vancouver' }).getByRole('button', { name: /Edit the Vancouver/ }).click();
  await w.locator('.refpanel-list > li', { hasText: 'Vancouver' }).getByRole('button', { name: 'Use the generated one' }).click(); await w.waitForTimeout(800);
  ok('…and going back to the generated one', !(await api('GET', `/records/literature/${A.id}`)).body.saved_refs_json?.vancouver);
  await shot('drawer-reference-panel.png');

  // ── Pasting text copied from a PDF ──
  await w.getByRole('button', { name: /^Edit$/ }).first().click(); await w.waitForSelector('#record-form');
  await clip.write('Santos, Maria Rosa;\nLim, Jose P.');
  await w.locator('#f-authors').fill(''); await w.locator('#f-authors').focus(); await w.keyboard.press('Control+V');
  ok('Authors pasted across two lines become one line', await w.locator('#f-authors').inputValue() === 'Santos, Maria Rosa; Lim, Jose P.', JSON.stringify(await w.locator('#f-authors').inputValue()));
  await clip.write('Students with higher resil-\nience reported better\ngrades and self-\nefficacy.\u00ad The eﬀect was ﬁrm.\n\nA second paragraph\nstays separate.');
  await w.locator('#f-findings').fill(''); await w.locator('#f-findings').focus(); await w.keyboard.press('Control+V');
  ok('PDF line breaks are joined, split words mended, ligatures fixed, paragraphs kept', await w.locator('#f-findings').inputValue() === 'Students with higher resilience reported better grades and self-efficacy. The effect was firm.\n\nA second paragraph stays separate.', JSON.stringify(await w.locator('#f-findings').inputValue()));
  await clip.write('• First point\nwraps here\n• Second point');
  await w.locator('#f-notes').fill(''); await w.locator('#f-notes').focus(); await w.keyboard.press('Control+V');
  ok('Bulleted lines stay on their own lines', await w.locator('#f-notes').inputValue() === '• First point wraps here\n• Second point', JSON.stringify(await w.locator('#f-notes').inputValue()));
  await w.keyboard.press('Control+Z');
  ok('Undo removes the paste (Ctrl+Z still works)', await w.locator('#f-notes').inputValue() === '');
  await w.getByRole('button', { name: /^Cancel$/ }).first().click().catch(() => {});
  await w.keyboard.press('Escape'); await w.waitForTimeout(400);
  // In a matrix cell
  const cell = rowA.locator('.lm-cell').nth(1); // Design
  await cell.locator('.lm-view').click();
  await clip.write('Prospective longi-\ntudinal design with\nthree waves');
  await w.keyboard.press('Control+V'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(800);
  ok('Pasting into a matrix cell joins the lines too', (await api('GET', `/records/literature/${A.id}`)).body.design === 'Prospective longitudinal design with three waves', (await api('GET', `/records/literature/${A.id}`)).body.design);

  // ── No length limit in literature; pasting keeps text only; cells wrap ──
  const longText = 'Students who reported stronger school belonging also reported higher academic resilience. '.repeat(400).trim(); // ~36,000 characters
  await cell.locator('.lm-view').click();
  await w.locator('.lm-input').fill(''); await clip.write(longText);
  await w.keyboard.press('Control+V'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(1200);
  const savedDesign = (await api('GET', `/records/literature/${A.id}`)).body.design;
  ok(`A ${longText.length.toLocaleString('en-US')}-character paste into a cell is saved whole, nothing cut`, savedDesign === longText, String(savedDesign?.length));
  const box = await cell.boundingBox();
  ok('The long cell wraps and keeps its column width (shows 4 lines, then More)', box && box.width < 340 && box.height < 260, JSON.stringify(box));
  const boxes = await w.evaluate(() => { const v = [...document.querySelectorAll('.lm-cell:not(.lm-refcell) .lm-view')].map((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)]); return { n: v.length, sizes: [...new Set(v.map((x) => x.join('x')))] }; });
  ok('Every matrix box has the same size, empty or full (the reference column is wider)', boxes.n > 6 && boxes.sizes.length === 1, JSON.stringify(boxes));
  const moreTxt = await w.locator('.lm-view.has-more .lm-more').first().textContent().catch(() => '');
  ok('A box with long text says there is more and how many words', /^More · [\d,]+ words$/.test(moreTxt || ''), moreTxt);
  await cell.locator('.lm-view').click();
  const ed = await w.locator('.lm-input').evaluate((t) => ({ h: t.clientHeight, sh: t.scrollHeight, vh: innerHeight }));
  ok('While editing, the long text scrolls inside the box instead of stretching the page', ed.h <= ed.vh * 0.6 + 2 && ed.sh > ed.h, JSON.stringify(ed));
  await w.keyboard.press('Escape');
  // A paste from Word or a web page (formatted, with a link and a picture) keeps only the text.
  await w.evaluate(() => navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob(['Bold finding with a link\nsplit across lines'], { type: 'text/plain' }), 'text/html': new Blob(['<p><b style="color:red">Bold finding</b> with <a href="https://example.org">a link</a><img src="x.png"></p><p>split across lines</p>'], { type: 'text/html' }) })]));
  const lim = rowA.locator('.lm-cell').nth(3);
  await lim.locator('.lm-view').click(); await w.locator('.lm-input').fill('');
  await w.keyboard.press('Control+V'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(900);
  const pasted = (await api('GET', `/records/literature/${A.id}`)).body;
  const pastedField = Object.entries(pasted).find(([, v]) => typeof v === 'string' && v.startsWith('Bold finding'));
  ok('Pasting formatted text keeps the text only (no formatting, link or picture)', pastedField && pastedField[1] === 'Bold finding with a link split across lines' && !/[<>]/.test(pastedField[1]), JSON.stringify(pastedField));
  // A long link without spaces wraps inside its cell.
  await api('PATCH', `/records/literature/${A.id}`, { relevance: 'https://example.org/' + 'very-long-path-segment-'.repeat(30) });
  await go('/research?tab=literature'); await w.waitForSelector('.lm-wrap'); await w.waitForTimeout(900);
  const over = await w.locator('tr', { hasText: 'Academic resilience among Filipino' }).locator('.lm-view').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
  ok('A long link with no spaces wraps inside its cell (nothing spills over)', over === 0, String(over));
  // Elsewhere, fields that keep a limit show a counter and never cut text off.
  const before = (await api('GET', '/records/awards')).body.items?.length ?? 0;
  await go('/calendar?new=awards'); await w.waitForSelector('#record-form');
  await clip.write('x'.repeat(520)); await w.locator('#f-title').focus(); await w.keyboard.press('Control+V'); await w.waitForTimeout(300);
  ok('A 520-character paste into a 500-character field is kept whole (not cut off)', (await w.locator('#f-title').inputValue()).length === 520, String((await w.locator('#f-title').inputValue()).length));
  ok('…and says how much is over the limit', /20 characters over the limit of 500/.test(await w.locator('#record-form').innerText()));
  await w.locator('.overlay button[type=submit], .overlay button[form="record-form"]').first().click(); await w.waitForTimeout(900);
  ok('…and saving is refused with the reason, the text still there to shorten', ((await api('GET', '/records/awards')).body.items?.length ?? 0) === before && (await w.locator('#f-title').inputValue()).length === 520 && /At most 500 characters \(this has 520\)/.test(await w.locator('#record-form').innerText()), (await w.locator('#record-form').innerText()).slice(0, 200));
  await w.keyboard.press('Escape'); await w.waitForTimeout(400);
  if (await w.locator('.overlay').count()) { await w.keyboard.press('Escape'); await w.waitForTimeout(400); }
  await go('/research?tab=literature'); await w.waitForSelector('.lm-wrap'); await w.waitForTimeout(900);

  // ── Reference list dialog: any style to Word, reference-manager files listed ──
  await w.getByRole('button', { name: /Reference list…/ }).click(); await w.waitForSelector('.lm-refs');
  const dlg = await w.locator('.lm-refs').innerText();
  ok('Reference list offers reference-manager formats', ['RIS', 'BibTeX', 'BibLaTeX', 'CSL-JSON', 'EndNote', 'RefWorks'].every((x) => dlg.toLowerCase().includes(x.toLowerCase())), dlg.replace(/\s+/g, ' '));
  await w.locator('.lm-refs select').selectOption('chicago_nb');
  await w.locator('.lm-refs').getByRole('button', { name: /Word document/ }).click();
  let word = null; for (let i = 0; i < 40 && !word; i++) { await w.waitForTimeout(250); word = fs.readdirSync(path.join(S, 'downloads')).find((f) => /References.*Chicago.*\.docx$/i.test(f)); }
  ok('A Chicago reference list downloads as a Word document', !!word, fs.readdirSync(path.join(S, 'downloads')).join(', '));
  await shot('reference-list-dialog.png');
  await w.locator('.lm-refs').getByRole('button', { name: 'Close' }).last().click();

  // Light theme renders the new parts too
  await w.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await w.waitForTimeout(300);
  await shot('matrix-light.png');
  ok('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshots in ${path.join(S, 'shots')}`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
