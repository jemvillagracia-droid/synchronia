// System Check: in the System part of the sidebar; runs every check, shows the overall state, offers repairs that
// work (Back up now), finds unsaved moodboard changes kept on this computer, and opens from the status bar and G then H.
//   npm run build && xvfb-run -a node scripts/e2e/system-check.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-syscheck-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await w.setViewportSize({ width: 1500, height: 960 });
  await w.waitForSelector('.eva-status', { timeout: 60000 });
  const nav = w.locator('.nav-group[aria-label="System"]');
  ok('System Check is in the System part of the sidebar', await nav.getByText('System Check').count() === 1);
  await nav.getByText('System Check').click(); await w.waitForSelector('.sc-summary', { timeout: 20000 });
  const rows = await w.locator('.sc-row').count();
  ok('Every check is shown', rows >= 18, String(rows));
  const summary = await w.locator('.sc-summary strong').innerText();
  ok('The overall state is shown', /ALL SYSTEMS NOMINAL|TO LOOK AT|PROBLEM/i.test(summary), summary);
  ok('No check fails on a fresh install', await w.locator('.sc-row.s-fail').count() === 0, (await w.locator('.sc-row.s-fail').allInnerTexts()).join(' | '));
  for (const a of ['Database', 'Storage', 'Backups', 'Records', 'App', 'This window']) ok(`Area: ${a}`, await w.locator('.panel-head h2', { hasText: new RegExp(`^${a}$`, 'i') }).count() === 1);
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const again = async () => { await w.getByRole('button', { name: 'Check again' }).click(); await w.waitForTimeout(1200); };
  const row = (t) => w.locator('.sc-row', { hasText: t });
  // A new installation: nothing to keep yet, so no backup is not a problem
  const bk = row('Automatic backups');
  ok('A new installation is not told off for having no backup', (await bk.locator('.sc-tag').innerText()) !== 'PROBLEM' && /nothing to keep|newest/i.test(await bk.innerText()), await bk.innerText());
  { const t = await w.locator('.sc-areas').innerText(); ok('Nothing reads "(s)" and uptime is not a row of its own', !/\(s\)/.test(t) && await w.locator('.sc-row strong', { hasText: /^Running for$/ }).count() === 0, (t.match(/.{0,60}\(s\).{0,20}/) || [''])[0] + ''); }
  // Once there is something to keep: back up now
  await api('POST', '/records/courses', { code: 'EDUC 101', title: 'Foundations of Education', units: 3 });
  await again();
  if (await bk.getByRole('button').count()) {
    await bk.getByRole('button').click(); await w.waitForTimeout(1500);
    ok('Back up now works and the check turns fine', /Backup written/.test((await w.locator('.toast').allInnerTexts()).join(' ')) && await bk.locator('.sc-tag').innerText() === 'OK');
  } else ok('Backups are fine already', (await bk.locator('.sc-tag').innerText()) === 'OK');
  await w.screenshot({ path: S + '/system-check.png' });
  // A missing picture that no backup has: told plainly, and the repair is not offered again after it found nothing
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await w.evaluate(async (b64) => { const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); await fetch('/api/doc-images', { method: 'POST', headers: { 'X-Synchronia': '1', 'X-Filename': 'a.png', 'Content-Type': 'image/png' }, body: b }); }, b64);
  for (const f of fs.readdirSync(S + '/data/doc-images')) fs.unlinkSync(path.join(S, 'data', 'doc-images', f));
  await again();
  const picRow = w.locator('.sc-row').filter({ has: w.locator('strong', { hasText: /^Pictures$/ }) });
  ok('A missing picture is found, with a way to bring it back', /1 of 1 picture is missing/.test(await picRow.innerText()) && await picRow.getByRole('button', { name: 'Bring them back' }).count() === 1, await picRow.innerText());
  await picRow.getByRole('button', { name: 'Bring them back' }).click(); await w.waitForTimeout(1500);
  const tmsg = (await w.locator('.toast').allInnerTexts()).join(' / ');
  ok('When no backup has it, the message says so (not a green "0 brought back")', /No picture could be brought back/.test(tmsg) && !(await w.locator('.toast.ok, .toast-ok', { hasText: 'No picture' }).count()), tmsg);
  ok('…and the useless repair is not offered again', await picRow.getByRole('button').count() === 0 && /not in any backup/.test(await picRow.innerText()), await picRow.innerText());
  ok('The repair is not mistaken for a problem at start', await row('Pictures at start').count() === 0);
  // Unsaved moodboard changes kept on this computer
  const board = (await api('POST', '/moodboards', { title: 'Check' })).body.id;
  await w.evaluate((b) => localStorage.setItem('synchronia-moodboard-unsaved', JSON.stringify({ 5: { board: b, v: { text: 'x' } } })), board);
  await again();
  const un = await row('Unsaved moodboard changes').innerText(); ok('Unsaved moodboard changes are found, with a way to save them', /Open the board/i.test(un) && /1 change on 1 board is/.test(un), JSON.stringify(un));
  await w.evaluate(() => localStorage.setItem('synchronia-moodboard-unsaved', JSON.stringify({ 5: { board: 999, v: { text: 'x' } } })));
  await again();
  const gone = row('Unsaved moodboard changes');
  ok('Changes for a deleted board are explained and can be let go', /deleted/.test(await gone.innerText()) && await gone.getByRole('button', { name: 'Let them go' }).count() === 1, await gone.innerText());
  await gone.getByRole('button', { name: 'Let them go' }).click(); await w.waitForTimeout(1200);
  ok('…which clears them', (await w.evaluate(() => localStorage.getItem('synchronia-moodboard-unsaved'))) === null && /None/.test(await row('Unsaved moodboard changes').innerText()));
  // Light themes keep the CHECK / PROBLEM tags readable
  await w.evaluate(() => document.documentElement.setAttribute('data-tone', 'light'));
  const lum = await w.evaluate(() => { const e = document.createElement('span'); e.className = 'sc-tag s-warn'; document.querySelector('.sc-list').appendChild(e); const [r, g, b] = getComputedStyle(e).color.match(/\d+/g).map(Number); e.remove(); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; });
  ok('On light themes the CHECK colour is dark enough to read', lum < 0.45, lum.toFixed(2));
  await w.evaluate(() => document.documentElement.removeAttribute('data-tone'));
  // Status bar and keys
  await w.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); }); await w.waitForTimeout(500);
  await w.locator('.sb-check').click(); await w.waitForTimeout(600);
  ok('The status bar opens System Check', new URL(w.url()).pathname === '/system-check');
  await w.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); }); await w.waitForTimeout(500);
  await w.locator('body').click({ position: { x: 700, y: 500 } }).catch(() => {});
  await w.keyboard.press('g'); await w.keyboard.press('h'); await w.waitForTimeout(600);
  ok('G then H opens System Check', new URL(w.url()).pathname === '/system-check');
  const real = errors.filter((e) => !/favicon|ResizeObserver/.test(e));
  ok('No page errors', real.length === 0, real.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshot in ${S}`);
  await app.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
