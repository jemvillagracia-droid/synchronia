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
    // Which piece each playing loop is (by length in seconds) and where in it it started.
    window.__pieces = () => [...live].map((n) => ({ len: Math.round(n.buffer.duration * 10) / 10, from: n.__from || 0 }));
    const T = AudioParam.prototype.setTargetAtTime; window.__targets = [];
    AudioParam.prototype.setTargetAtTime = function (v, ...a) { window.__targets.push(v); return T.call(this, v, ...a); };
    const start = P.start; const stop = P.stop;
    P.start = function (...a) { if (this.loop) { this.__from = a[1] || 0; live.add(this); this.addEventListener('ended', () => live.delete(this)); } return start.apply(this, a); };
    P.stop = function (...a) { const r = stop.apply(this, a); const me = this; setTimeout(() => live.delete(me), ((a[0] || 0) - this.context.currentTime) * 1000 + 50); return r; };
  });
  const loops = () => w.evaluate(() => window.__loops());
  const pieces = () => w.evaluate(() => window.__pieces());
  await w.evaluate(() => { history.pushState({}, '', '/timer'); dispatchEvent(new PopStateEvent('popstate')); }); await w.waitForSelector('.tmr-controls');
  await w.locator('[aria-label="Custom minutes"]').fill('0.6'); await w.getByRole('button', { name: 'Set', exact: true }).click();
  ok('Music is on by default', await w.getByRole('button', { name: 'Music on' }).count() === 1);
  await w.getByRole('button', { name: 'Start' }).click(); await w.waitForTimeout(1500);
  ok('The music plays while the timer runs', await loops() === 1, String(await loops()));
  let pc = await pieces();
  ok('It is the calmer countdown piece (about 71 s), not the 14-second alarm march', pc.length === 1 && pc[0].len > 60, JSON.stringify(pc));
  ok('The Music button shows it is playing', await w.locator('.tmr-music .tmr-eq').count() === 1);
  await w.evaluate(() => { const k = 'synchronia-notify'; const p = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...p, volume: 30 })); window.__targets = []; });
  await w.waitForTimeout(1600);
  ok('Moving the volume in Settings changes the music at once', (await w.evaluate(() => window.__targets)).some((v) => Math.abs(v - 0.09) < 0.005), JSON.stringify(await w.evaluate(() => window.__targets)));
  await w.evaluate(() => { const k = 'synchronia-notify'; const p = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...p, volume: 70 })); });
  await w.getByRole('button', { name: 'Music on' }).click(); await w.waitForTimeout(1200);
  ok('Music off stops it during the countdown', await loops() === 0 && await w.getByRole('button', { name: 'Music off' }).count() === 1 && await w.locator('.tmr-music .tmr-eq').count() === 0);
  await w.locator('.tmr-face, main').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await w.keyboard.press('m'); await w.waitForTimeout(1200);
  ok('M turns it back on, still during the countdown', await loops() === 1 && await w.getByRole('button', { name: 'Music on' }).count() === 1);
  await w.getByRole('button', { name: 'Pause' }).click(); await w.waitForTimeout(1200);
  ok('Pause stops the music', await loops() === 0);
  await w.getByRole('button', { name: 'Resume' }).click(); await w.waitForTimeout(1200);
  pc = await pieces();
  ok('Resume carries on where the music was, not from the top', await loops() === 1 && pc[0].from > 1, JSON.stringify(pc));
  await w.getByRole('button', { name: 'Sound on' }).click(); await w.waitForTimeout(1200);
  ok('Sound off silences the music too', await loops() === 0 && await w.getByRole('button', { name: 'Music on' }).isDisabled());
  await w.getByRole('button', { name: 'Sound off' }).click(); await w.waitForTimeout(1500);
  ok('Sound on brings it back', await loops() === 1);
  // Time runs out: the music hands over to the alarm (one loop, not two)
  await w.waitForSelector('text=Silence alarm', { timeout: 45000 }); await w.waitForTimeout(800);
  pc = await pieces();
  ok('At time-up the march takes over from the music (one sound, and a different one)', pc.length === 1 && pc[0].len < 20, JSON.stringify(pc));
  await w.getByRole('button', { name: 'Silence alarm' }).click(); await w.waitForTimeout(1000);
  ok('Silence alarm stops all sound', await loops() === 0);
  await w.locator('.tmr-down').getByRole('button', { name: 'Restart' }).click(); await w.waitForTimeout(1500);
  pc = await pieces();
  ok('A new countdown starts the music from the beginning', pc.length === 1 && pc[0].len > 60 && pc[0].from === 0, JSON.stringify(pc));
  await w.locator('.tmr-controls').getByRole('button', { name: 'Reset' }).click(); await w.waitForTimeout(1000);
  ok('Reset stops it', await loops() === 0);
  // Sounds off in Settings: the Music button says why it cannot play
  await w.evaluate(() => { const k = 'synchronia-notify'; const p = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...p, sound: false })); });
  await w.locator('.tmr-controls').getByRole('button', { name: 'Start' }).click(); await w.waitForTimeout(1500);
  const mb = w.locator('.tmr-music');
  ok('With sounds off in Settings, no music plays and the button says why', await loops() === 0 && await mb.isDisabled() && /Settings/.test(await mb.getAttribute('title')));
  ok('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed`);
  await app.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
