// Evangelion Christmas and Evangelion February themes in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/seasonal-themes.cjs   (Linux; on Windows omit xvfb-run)
//   SHOTS_4K=1 xvfb-run -a -s "-screen 0 3900x2250x24" node scripts/e2e/seasonal-themes.cjs   also saves 4K screenshots
// Each theme is chosen in Settings and remembered; text on every page reaches 4.5:1 contrast; the snowfall / hearts
// layer moves, never blocks a click, and stops when the system asks for reduced motion.
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-seasonal-')); fs.mkdirSync(S + '/shots'); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const UHD = !!process.env.SHOTS_4K;
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S }, timeout: 180000 });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  if (UHD) { await app.evaluate(({ BrowserWindow }) => { const b = BrowserWindow.getAllWindows().find((x) => x.isVisible()); b.unmaximize(); b.setContentSize(3840, 2160); }); await w.waitForTimeout(800); }
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }, [m, u, b]);
  await api('PUT', '/profile', { full_name: 'Maria Santos', academic_designation: 'Assistant Professor II', current_institution: 'University of Rizal System', email: 'maria.santos@example.edu' });
  await api('POST', '/records/awards', { title: 'Outstanding Faculty Award', issuer: 'URS', date_received: '2026-12-01' });
  await api('POST', '/records/trainings', { title: 'Workshop on Outcomes-Based Education', organizer: 'CHED', start_date: '2026-12-02', hours: 24 });
  await api('POST', '/research/literature', { title: 'Belonging and resilience', authors: 'Santos, M. R.', year: '2026', findings: 'School belonging predicted resilience. '.repeat(30) });
  const cv = (await api('POST', '/cv', { name: 'Academic CV', cv_type: 'academic' })).body?.id;
  const go = (u) => w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u);
  const shot = async (f) => fs.writeFileSync(path.join(S, 'shots', f), Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  const lowContrast = () => w.evaluate(() => {
    const rgb = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c.a > 0.9) return c; } return rgb(getComputedStyle(document.body).backgroundColor) || { r: 0, g: 0, b: 0 }; };
    const bad = new Map();
    for (const el of document.querySelectorAll('body *')) {
      const rect = el.getBoundingClientRect(); if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity < 0.5) continue;
      if (el.closest('img, video, canvas, .cv-page, .pdf-pages, .theme-card, [disabled], [aria-disabled="true"]')) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const fg = rgb(cs.color); if (!fg || fg.a < 0.5) continue; const bg = bgOf(el);
      const a = lum(fg), b = lum(bg); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5) { const k = `${cs.color} on rgb(${bg.r},${bg.g},${bg.b})`; if (!bad.has(k)) bad.set(k, `${ratio.toFixed(2)} ${String(el.className).slice(0, 30) || el.tagName} "${el.textContent.trim().slice(0, 24)}"`); }
    }
    return [...bad].map(([k, v]) => `${v} (${k})`).slice(0, 6);
  });
  const pages = [['nexus', '/'], ['literature', '/research?tab=literature'], ['calendar', '/calendar'], ['timer', '/timer'], ['credentials', '/credentials'], ['portfolio', '/portfolio'], ['cv-editor', `/cv/${cv}`], ['reports', '/intelligence'], ['settings', '/settings?tab=appearance']];

  for (const [key, label] of [['christmas', 'Evangelion Christmas'], ['february', 'Evangelion February']]) {
    await go('/settings?tab=appearance'); await w.getByRole('radio', { name: new RegExp(label) }).click(); await w.waitForTimeout(600);
    ok(`${label}: applied when chosen`, await w.evaluate((k) => document.documentElement.dataset.theme === k, key));
    ok(`${label}: saved`, JSON.stringify((await api('GET', '/preferences')).body || {}).includes(`"${key}"`));
    await go('/'); await w.waitForTimeout(300); await w.evaluate(() => location.reload()); await w.waitForTimeout(1500); await w.waitForSelector('.eva-status', { timeout: 60000 });
    ok(`${label}: still chosen after reopening the window`, await w.evaluate((k) => document.documentElement.dataset.theme === k, key));
    for (const [name, u] of pages) {
      await go(u); await w.waitForTimeout(1500); const bad = await lowContrast();
      ok(`${label} · ${name}: all text at least 4.5:1`, !bad.length, bad.join(' | '));
      if (UHD) await shot(`${key}-${name}.png`);
    }
    await go('/');
    const layer = await w.evaluate(() => { const cs = getComputedStyle(document.body, '::after'); return { pe: cs.pointerEvents, anim: cs.animationName, img: cs.backgroundImage !== 'none', pos1: cs.backgroundPosition }; });
    await w.waitForTimeout(1500); const pos2 = await w.evaluate(() => getComputedStyle(document.body, '::after').backgroundPosition);
    ok(`${label}: the ${key === 'christmas' ? 'snowfall' : 'hearts'} layer is drawn and drifts`, layer.img && layer.anim !== 'none' && layer.pos1 !== pos2, `${layer.pos1} → ${pos2}`);
    ok(`${label}: the layer never blocks a click`, layer.pe === 'none');
    await w.getByRole('link', { name: /Academic Calendar/ }).first().click(); await w.waitForTimeout(800);
    ok(`${label}: sidebar links still work under the layer`, await w.evaluate(() => location.pathname === '/calendar'));
    await w.emulateMedia({ reducedMotion: 'reduce' });
    ok(`${label}: still when reduced motion is asked for`, await w.evaluate(() => getComputedStyle(document.body, '::after').animationName === 'none'));
    await w.emulateMedia({ reducedMotion: 'no-preference' });
  }
  await go('/settings?tab=appearance'); await w.getByRole('radio', { name: /Violet \(default\)/ }).click(); await w.waitForTimeout(400);
  ok('Switching back to Violet removes the seasonal layer', await w.evaluate(() => getComputedStyle(document.body, '::after').backgroundImage === 'none'));
  console.log(`${R.filter(Boolean).length}/${R.length} checks passed — ${UHD ? 'screenshots in ' + S + '/shots' : 'set SHOTS_4K=1 for screenshots'}`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
