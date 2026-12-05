// System Timer music: the march plays during the countdown (not only at the end), and can be switched off and on at any
// moment (button and M key); pause and Sound off stop it; at time-up it hands over to the alarm.
//   npm run build && xvfb-run -a node scripts/e2e/timer-music.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-music-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.setViewportSize({ width: 1400, height: 900 });
  await w.waitForSelector('.eva-status', { timeout: 60000 });
  // Count the looping sound sources that are playing (the music and the alarm are looping; the short calls are not).
  await w.evaluate(() => {
    const P = AudioBufferSourceNode.prototype; const live = new Set(); window.__loops = () => [...live].length;
    const start = P.start; const stop = P.stop;
    P.start = function (...a) { if (this.loop) { live.add(this); this.addEventListener('ended', () => live.delete(this)); } return start.apply(this, a); };
    P.stop = function (...a) { const r = stop.apply(this, a); const me = this; setTimeout(() => live.delete(me), ((a[0] || 0) - this.context.currentTime) * 1000 + 50); return r; };
  });
  const loops = () => w.evaluate(() => window.__loops());
  await w.evaluate(() => { history.pushState({}, '', '/timer'); dispatchEvent(new PopStateEvent('popstate')); }); await w.waitForSelector('.tmr-controls');
  await w.locator('[aria-label="Custom minutes"]').fill('0.2'); await w.getByRole('button', { name: 'Set', exact: true }).click();
  ok('Music is on by default', await w.getByRole('button', { name: 'Music on' }).count() === 1);
  await w.getByRole('button', { name: 'Start' }).click(); await w.waitForTimeout(1500);
  ok('The music plays while the timer runs', await loops() === 1, String(await loops()));
  await w.getByRole('button', { name: 'Music on' }).click(); await w.waitForTimeout(1200);
  ok('Music off stops it during the countdown', await loops() === 0 && await w.getByRole('button', { name: 'Music off' }).count() === 1);
  await w.locator('.tmr-face, main').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await w.keyboard.press('m'); await w.waitForTimeout(1200);
  ok('M turns it back on, still during the countdown', await loops() === 1 && await w.getByRole('button', { name: 'Music on' }).count() === 1);
  await w.getByRole('button', { name: 'Pause' }).click(); await w.waitForTimeout(1200);
  ok('Pause stops the music', await loops() === 0);
  await w.getByRole('button', { name: 'Resume' }).click(); await w.waitForTimeout(1200);
  ok('Resume starts it again', await loops() === 1);
  await w.getByRole('button', { name: 'Sound on' }).click(); await w.waitForTimeout(1200);
  ok('Sound off silences the music too', await loops() === 0 && await w.getByRole('button', { name: 'Music on' }).isDisabled());
  await w.getByRole('button', { name: 'Sound off' }).click(); await w.waitForTimeout(1500);
  ok('Sound on brings it back', await loops() === 1);
  // Time runs out: the music hands over to the alarm (one loop, not two)
  await w.waitForSelector('text=Silence alarm', { timeout: 20000 }); await w.waitForTimeout(800);
  ok('At time-up the alarm plays instead of the music (no double sound)', await loops() === 1, String(await loops()));
  await w.getByRole('button', { name: 'Silence alarm' }).click(); await w.waitForTimeout(1000);
  ok('Silence alarm stops all sound', await loops() === 0);
  ok('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed`);
  await app.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
