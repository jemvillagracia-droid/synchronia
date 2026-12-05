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
  // Repairs: back up now (offered when no backup is recent)
  const bk = w.locator('.sc-row', { hasText: 'Automatic backups' });
  if (await bk.getByRole('button').count()) {
    await bk.getByRole('button').click(); await w.waitForTimeout(1500);
    ok('Back up now works and the check turns fine', /Backup written/.test((await w.locator('.toast').allInnerTexts()).join(' ')) && await bk.locator('.sc-tag').innerText() === 'OK');
  } else ok('Backups are fine already', (await bk.locator('.sc-tag').innerText()) === 'OK');
  await w.screenshot({ path: S + '/system-check.png' });
  // Unsaved moodboard changes kept on this computer are found
  await w.evaluate(() => localStorage.setItem('synchronia-moodboard-unsaved', JSON.stringify({ 5: { board: 2, v: { text: 'x' } } })));
  await w.getByRole('button', { name: 'Check again' }).click(); await w.waitForTimeout(1500);
  const un = await w.locator('.sc-row', { hasText: 'Unsaved moodboard changes' }).innerText(); ok('Unsaved moodboard changes are found, with a way to save them', /Open the board/i.test(un), JSON.stringify(un));
  await w.evaluate(() => localStorage.removeItem('synchronia-moodboard-unsaved'));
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
