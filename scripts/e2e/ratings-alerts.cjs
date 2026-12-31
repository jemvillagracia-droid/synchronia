// KRA I ratings per semester, and Windows deadline alerts, in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/ratings-alerts.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-ratings-')); const R = [];
const ok = (n, c, d = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : `  ${d}`}`); };
const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function start() {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' } });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  // Record the alerts the window asks Windows to show.
  await app.evaluate(({ ipcMain }) => { globalThis.shown = []; ipcMain.removeHandler('synchronia:notify'); ipcMain.handle('synchronia:notify', (_e, t, b) => { globalThis.shown.push(`${t} | ${b}`); return true; }); });
  return { app, w, shown: () => app.evaluate(() => globalThis.shown) };
}
(async () => {
  let { app, w, shown } = await start();
  const api = (m, u, x) => w.evaluate(async ([m, u, x]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: x ? JSON.stringify(x) : undefined }); return r.json().catch(() => null); }, [m, u, x]);
  const go = async (u) => { await w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u); await w.waitForTimeout(1200); };
  await go('/credentials');
  const f = w.locator('.jc-ratings');
  ok('The ratings table is under KRA I, Criterion A', await f.isVisible());
  const add = async (ay, sem, set, sef) => { if (ay) await f.getByLabel('Academic year').fill(ay); if (sem) await f.getByLabel('Semester', { exact: true }).selectOption(sem); await f.getByLabel('New student rating').fill(set); await f.getByLabel('New supervisor rating').fill(sef); await f.getByRole('button', { name: 'Add' }).click(); await w.waitForTimeout(700); };
  await add('2024-2025', '1', '90', '80');
  ok('The next semester is filled in', await f.getByLabel('Academic year').inputValue() === '2024-2025' && await f.getByLabel('Semester', { exact: true }).inputValue() === '2');
  await add(null, null, '100', '');
  const foot = async () => (await f.locator('tfoot').innerText()).replace(/\s+/g, ' ');
  ok('Averages and points show; a blank is left out', /95 = 34\.2 of 36 pts.*80 = 19\.2 of 24 pts/.test(await foot()), await foot());
  ok('The estimate on both rows and KRA I follows', (await w.locator('[id="req-I.A.1"] td.num').innerText()).trim() === '34.2' && (await w.locator('[id="req-I.A.2"] td.num').innerText()).trim() === '19.2' && /53\.4/.test(await w.locator('.jc-kra-tile').first().innerText()));
  await add('2024-2025', '1', '50', '50');
  ok('A semester cannot be entered twice by accident', await f.locator('tbody tr').count() === 3 && /95/.test(await foot()));
  await f.getByLabel(/Divide the total by/).selectOption('6'); await w.waitForTimeout(700);
  ok('Newly appointed: the divisor can stay at 6 semesters', /31\.67 = 11\.4 of 36/.test(await foot()), await foot());
  await f.getByLabel(/Divide the total by/).selectOption(''); await w.waitForTimeout(700);
  await go('/research'); await go('/credentials');
  const cell = f.getByLabel('Supervisor rating, AY 2024-2025 2nd Semester');
  await cell.fill('140'); await cell.press('Enter'); await w.waitForTimeout(500);
  ok('A rating over 100 is refused and put back', await cell.inputValue() === '');
  await cell.fill('90'); await cell.press('Enter'); await w.waitForTimeout(700);
  ok('Editing a cell saves it', /85 = 20\.4 of 24/.test(await foot()), await foot());
  await f.scrollIntoViewIfNeeded(); await w.screenshot({ path: S + '/ratings.png' });
  await w.getByRole('button', { name: /Save cycle and start/ }).click();
  ok('Clearing the ratings is an option, off by default', !(await w.getByLabel(/Clear the SET and SEF ratings/).isChecked()));
  await w.keyboard.press('Escape');
  for (const [t, d] of [['Submit chapter', 6], ['Send abstract', 1], ['Not yet', 20]]) await api('POST', '/records/tasks', { title: t, due_date: ymd(d) });
  await go('/settings'); await app.close();

  ({ app, w, shown } = await start()); await w.waitForTimeout(6000);
  const first = await shown();
  ok('Deadlines within 7 days and 1 day are announced', first.length === 2 && first.some((x) => x === 'Due tomorrow | Send abstract') && first.some((x) => x === 'Due in 6 days | Submit chapter'), JSON.stringify(first));
  await app.close();
  ({ app, w, shown } = await start()); await w.waitForTimeout(6000);
  ok('Reopening does not repeat them', (await shown()).length === 0, JSON.stringify(await shown()));
  for (let i = 0; i < 5; i++) await api('POST', '/records/tasks', { title: `Paper ${i}`, due_date: ymd(0) });
  await api('PUT', '/preferences', { notify_deadlines: false }); await app.close();
  ({ app, w, shown } = await start()); await w.waitForTimeout(6000);
  ok('Turned off in Settings: nothing is shown', (await shown()).length === 0);
  await go('/settings?tab=workspace'); const box = w.getByLabel(/Deadline alerts 7 days before/);
  if (!(await box.count())) await w.getByRole('button', { name: /Workspace/ }).or(w.getByRole('tab', { name: /Workspace/ })).first().click();
  await box.check(); await w.waitForTimeout(6000);
  const many = await shown();
  ok('Turned back on: several at once come as one alert', many.length === 1 && /^5 deadlines coming up \| Due today: Paper 0/.test(many[0]), JSON.stringify(many));
  console.log(`${R.filter(Boolean).length}/${R.length} checks passed — screenshot in ${S}`);
  await app.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
