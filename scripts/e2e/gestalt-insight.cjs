// Gestalt Insight and Capture pop-ups: every kind has a fitting example, the pop-up keeps one size, typed text is
// never thrown away by Escape or Close, "Add another" returns to the title, moodboard cards never stack on each
// other, and Capture gives focus back to SYNCHRONIA only when SYNCHRONIA had it.
//   npm run build && xvfb-run -a node scripts/e2e/gestalt-insight.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-gi-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.setViewportSize({ width: 1400, height: 900 }); await w.waitForSelector('.eva-status', { timeout: 180000 });
  const bar = w.locator('.topbar'); const dlg = () => w.getByRole('dialog', { name: 'Gestalt Insight' });
  const title = () => dlg().locator('textarea').first();

  await bar.getByRole('button', { name: 'Gestalt', exact: true }).click(); await w.waitForTimeout(300);
  ok('Opens with the title ready for typing', await title().evaluate((e) => e === document.activeElement));
  const places = new Set(); const sizes = new Set();
  for (const k of ['Task', 'Activity', 'Idea', 'Research Note', 'Accomplishment', 'Moodboard']) {
    await dlg().getByRole('button', { name: k, exact: true }).click(); await w.waitForTimeout(150);
    places.add(await title().getAttribute('placeholder'));
    const b = await dlg().locator('.modal').boundingBox(); sizes.add(`${Math.round(b.y)}:${Math.round(b.height)}`);
  }
  ok('Every kind has its own example', places.size === 6 && ![...places].includes('What happened?'), [...places].join(' | '));
  ok('The pop-up keeps one size and place for every kind', sizes.size === 1, [...sizes].join(' '));

  await dlg().getByRole('button', { name: 'Task', exact: true }).click();
  await title().fill('Half typed');
  let asked = ''; w.once('dialog', async (d) => { asked = d.message(); await d.dismiss(); });
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);
  ok('Escape with typed text asks first; Cancel keeps it', /unsaved/i.test(asked) && await dlg().count() === 1 && await title().inputValue() === 'Half typed');
  asked = ''; w.once('dialog', async (d) => { asked = d.message(); await d.dismiss(); });
  await dlg().getByRole('button', { name: 'Close' }).click(); await w.waitForTimeout(300);
  ok('Close with typed text asks first too', !!asked && await dlg().count() === 1);
  await title().fill('Check the insight pop-up'); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(800);
  ok('Ctrl+Enter saves and says so', await dlg().count() === 0 && (await w.locator('.toast').allInnerTexts()).some((t) => t.includes('Task saved')));
  await bar.getByRole('button', { name: 'Gestalt', exact: true }).click(); await w.waitForTimeout(300);
  let none = true; w.once('dialog', (d) => { none = false; void d.dismiss(); });
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);
  ok('An empty pop-up closes without asking', none && await dlg().count() === 0);

  await bar.getByRole('button', { name: 'Gestalt', exact: true }).click(); await w.waitForTimeout(300);
  await dlg().getByRole('button', { name: 'Moodboard', exact: true }).click(); await dlg().getByText('Add another').click();
  for (const t of ['Idea one', 'Idea two', 'Idea three']) { await title().fill(t); await w.keyboard.press('Control+Enter'); await w.waitForTimeout(700); }
  ok('"Add another" clears and returns to the title', await title().evaluate((e) => e === document.activeElement && e.value === ''));
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);
  const items = await w.evaluate(async () => (await (await fetch('/api/moodboards/for?type=general', { headers: { 'X-Synchronia': '1' } })).json()).items);
  const overlap = items.some((a, i) => items.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  ok('Moodboard cards land below each other, never on top', items.length === 3 && !overlap, JSON.stringify(items.map((i) => [i.x, i.y])));

  const picker = async () => { const p = app.waitForEvent('window', { timeout: 15000 }); await bar.getByRole('button', { name: 'Capture', exact: true }).click(); const pw = await p; await pw.waitForSelector('#shot'); await pw.waitForTimeout(400); return pw; };
  let pw = await picker();
  const hint = await pw.locator('#hint').innerText();
  ok('The picker explains drag, Enter and Esc', /Drag/.test(hint) && /Enter/.test(hint) && /Esc/.test(hint), hint);
  await pw.keyboard.press('Escape').catch(() => {}); await w.waitForTimeout(600);
  ok('Cancelling gives focus back to SYNCHRONIA', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.getTitle()) === 'SYNCHRONIA');
  pw = await picker();
  await pw.mouse.move(200, 200); await pw.mouse.down(); await pw.mouse.move(420, 330, { steps: 5 }); await pw.mouse.up().catch(() => {}); await w.waitForTimeout(800);
  ok('After copying, SYNCHRONIA has focus again (it had it)', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.getTitle()) === 'SYNCHRONIA');
  ok('No page errors', errors.length === 0, errors.join(' | '));
  await app.close();
  const pass = R.filter(Boolean).length; console.log(`${pass}/${R.length} checks passed`); process.exit(pass === R.length ? 0 : 1);
})().catch((e) => { console.log('ERROR', e.message); process.exit(2); });
