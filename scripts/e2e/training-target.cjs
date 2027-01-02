// Your own training-hours target and year, in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/training-target.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-target-')); const R = [];
const ok = (n, c, d = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : `  ${d}`}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' } });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 }); w.setDefaultTimeout(8000);
  const api = (m, u, x) => w.evaluate(async ([m, u, x]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: x ? JSON.stringify(x) : undefined }); return r.json(); }, [m, u, x]);
  const cpd = async () => (await api('GET', '/nexus')).command.sync.areas.find((a) => a.key === 'cpd');
  const d = new Date(); const last = new Date(d.getFullYear(), d.getMonth() - 1, 15); const day = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  await api('POST', '/records/trainings', { title: 'Seminar', start_date: day(last), hours: 20 });
  await w.evaluate(() => { history.pushState({}, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); }); await w.waitForTimeout(1000);
  const t = w.getByLabel('Target hours each year'); ok('The target starts at 40', await t.inputValue() === '40');
  await t.fill('0'); await t.press('Enter'); await w.waitForTimeout(300); ok('Zero is refused and put back', await t.inputValue() === '40');
  await t.fill('80'); await t.press('Enter'); await w.getByLabel('The year starts in').selectOption(String(last.getMonth() + 1)); await w.waitForTimeout(700);
  const c = await cpd(); ok('The score uses your target and year', c.value === 25, JSON.stringify(c));
  await w.getByLabel('The year starts in').scrollIntoViewIfNeeded(); await w.waitForTimeout(3500); await w.screenshot({ path: S + '/target.png' });
  await w.reload(); await t.waitFor(); await w.waitForTimeout(800);
  ok('Both are kept after a reload', await t.inputValue() === '80' && await w.getByLabel('The year starts in').inputValue() === String(last.getMonth() + 1));
  await app.close(); console.log(`${R.filter(Boolean).length}/${R.length} passed  ${S}`); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL  crashed', e.message); process.exit(1); });
