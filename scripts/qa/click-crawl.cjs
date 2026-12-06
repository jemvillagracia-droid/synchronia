// UHD QA: open every page, tab and detail page with realistic data and click every visible control.
// Reports console errors, page errors, failed requests (5xx / network) and dead controls (a click that changes nothing).
//   npm run build && xvfb-run -a node scripts/qa/click-crawl.cjs
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-crawl-'));
const SKIP = /^(delete|remove|discard|sign out|quit|exit|restore|reset everything|erase|uninstall)\b|delete|permanently/i;
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S, SYNCHRONIA_DOWNLOAD_DIR: S }, timeout: 180000 });
  const w = await app.firstWindow(); await w.setViewportSize({ width: 1440, height: 900 }); await w.waitForSelector('.eva-status', { timeout: 60000 });
  const issues = []; let where = 'start'; let net = 0;
  w.on('pageerror', (e) => issues.push(['Page error', where, e.message.slice(0, 200)]));
  w.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_ABORTED|net::ERR_FILE_NOT_FOUND/.test(m.text())) issues.push(['Console error', where, m.text().slice(0, 200)]); });
  w.on('request', () => net++);
  w.on('response', (r) => { if (r.status() >= 400) issues.push([r.status() >= 500 ? 'Server error' : 'Client error', where, `${r.status()} ${r.request().method()} ${r.url().replace(/^.*\/api/, '/api')}`]); });
  w.on('requestfailed', (r) => { const f = r.failure()?.errorText || ''; if (!/ERR_ABORTED/.test(f)) issues.push(['Request failed', where, `${r.url().replace(/^.*\/api/, '/api')} ${f}`]); });
  w.on('dialog', (d) => d.dismiss().catch(() => {}));
  w.on('filechooser', () => {});
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }, [m, u, b]);
  // ---- seed: one of every record type, a CV, a moodboard
  await api('PUT', '/profile', { full_name: 'Maria Santos' });
  const schema = (await api('GET', '/schema')).body; const made = {};
  const sample = (n, f) => f.type === 'enum' ? f.values[0] : f.type === 'date' ? '2026-03-15' : f.type === 'int' || f.type === 'real' ? Math.max(1, f.min ?? 1) : f.type === 'bool' ? false : f.format === 'time' ? '09:00' : /url|link/.test(n) ? 'https://example.org' : `Sample ${n.replace(/_/g, ' ')}`;
  async function make(t) {
    if (made[t]) return made[t];
    const body = {}; for (const [n, f] of Object.entries(schema[t].fields)) if (f.required && !f.hidden) body[n] = f.type === 'ref' ? await make(f.resource) : sample(n, f);
    if (t === 'research_projects') delete body.stage;
    const r = await api('POST', `/records/${t}`, body);
    if (r.status >= 400) { const l = (await api('GET', `/records/${t}?limit=1`)).body; return (made[t] = (l?.items || l || [])[0]?.id); }
    return (made[t] = r.body.id);
  }
  for (const t of Object.keys(schema)) await make(t);
  const cv = (await api('POST', '/cv', { name: 'Academic CV', cv_type: 'academic' })).body;
  const mb = (await api('GET', '/moodboards/for?type=general')).body;
  // ---- pages to crawl
  const pages = ['/', '/calendar', '/timer', '/moodboard', '/system-check', '/academic', `/academic/courses/${made.courses}`, `/academic/syllabi/${made.syllabi}`, '/research', `/research/projects/${made.research_projects}`, `/research/instruments/${made.research_instruments}`,
    '/portfolio', '/portfolio/profile', '/portfolio/timeline', '/portfolio/education', '/portfolio/publications', '/credentials', '/cv', cv?.id ? `/cv/${cv.id}` : null, mb?.id ? `/moodboard/${mb.id}` : null, '/intelligence', '/knowledge', '/settings'].filter(Boolean);
  const go = async (r) => { await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(700); };
  const calm = async () => { for (let i = 0; i < 3; i++) { if (!(await w.locator('.overlay, .modal, .palette, .context-pop, [role=menu]').count())) break; await w.keyboard.press('Escape'); await w.waitForTimeout(150); } };
  let clicked = 0; const dead = [];
  for (const p of pages) {
    where = p; await go(p); await calm();
    const tabs = await w.getByRole('tab').all(); const tabNames = []; for (const t of tabs) if (await t.isVisible()) tabNames.push((await t.textContent()).trim());
    for (const tab of [null, ...tabNames.slice(1)]) {
      where = p + (tab ? ` › ${tab}` : '');
      if (tab) { await go(p); await w.getByRole('tab', { name: tab, exact: true }).first().click().catch(() => {}); await w.waitForTimeout(400); }
      const keys = await w.evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[aria-hidden=true]'); };
        const seen = new Set(); const out = [];
        for (const e of document.querySelectorAll('main button, main [role=button], main a[href], main select, main summary, .topbar button')) {
          if (!vis(e) || e.disabled || e.closest('[role=tablist], .sc-table tbody tr:nth-child(n+3), .cal-cell, .theme-card:nth-child(n+3)')) continue;
          const label = (e.getAttribute('aria-label') || e.textContent || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 50);
          const k = e.tagName + '|' + label + '|' + (e.className || '').toString().split(' ')[0];
          if (seen.has(k) || !label) continue; seen.add(k); e.setAttribute('data-crawl', out.length); out.push({ i: out.length, label, tag: e.tagName, href: e.getAttribute('href') });
        }
        return out.slice(0, 70);
      });
      for (const k of keys) {
        if (SKIP.test(k.label)) continue;
        const el = w.locator(`[data-crawl="${k.i}"]`);
        if (!(await el.count()) || !(await el.isVisible().catch(() => false))) continue;
        const url0 = w.url(); const n0 = net;
        await w.evaluate(() => { window.__mut = 0; window.__mo?.disconnect(); window.__mo = new MutationObserver((m) => { window.__mut += m.length; }); window.__mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
        const dl = w.waitForEvent('download', { timeout: 1200 }).then(() => true).catch(() => false);
        if (k.tag === 'SELECT') { const opts = await el.locator('option').allTextContents(); if (opts.length > 1) await el.selectOption({ index: 1 }).catch(() => {}); }
        else await el.click({ timeout: 2000 }).catch((e) => issues.push(['Not clickable', where, `${k.label}: ${e.message.split('\n')[0].slice(0, 100)}`]));
        clicked++;
        await w.waitForTimeout(350);
        const changed = (await w.evaluate(() => window.__mut)) > 0 || w.url() !== url0 || net > n0 || (await dl) || (await w.evaluate(() => !!document.activeElement && document.activeElement !== document.body && document.activeElement.tagName === 'INPUT'));
        if (!changed && !/^https?:/.test(k.href || '')) dead.push([where, k.label]);
        await calm();
        if (w.url() !== url0) { await go(p); if (tab) { await w.getByRole('tab', { name: tab, exact: true }).first().click().catch(() => {}); await w.waitForTimeout(300); } }
        // re-tag after DOM changes
        await w.evaluate((keys) => { document.querySelectorAll('[data-crawl]').forEach((e) => e.removeAttribute('data-crawl')); }, null);
        const again = await w.evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[aria-hidden=true]'); };
          const seen = new Set(); let i = 0;
          for (const e of document.querySelectorAll('main button, main [role=button], main a[href], main select, main summary, .topbar button')) {
            if (!vis(e) || e.disabled || e.closest('[role=tablist], .sc-table tbody tr:nth-child(n+3), .cal-cell, .theme-card:nth-child(n+3)')) continue;
            const label = (e.getAttribute('aria-label') || e.textContent || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 50);
            const k = e.tagName + '|' + label + '|' + (e.className || '').toString().split(' ')[0];
            if (seen.has(k) || !label) continue; seen.add(k); e.setAttribute('data-crawl', i++);
          }
          return i;
        });
      }
    }
  }
  const ic = await api('POST', '/system/integrity').catch(() => null);
  fs.writeFileSync(path.join(__dirname, '..', '..', '.qa-crawl.json'), JSON.stringify({ clicked, pages: pages.length, issues, dead }, null, 1));
  console.log(`pages ${pages.length} · controls clicked ${clicked} · issues ${issues.length} · dead ${dead.length}`);
  const uniq = [...new Map(issues.map((x) => [x.join('|'), x])).values()];
  for (const x of uniq.slice(0, 60)) console.log('ISSUE', x.join(' | '));
  for (const d of dead.slice(0, 60)) console.log('DEAD ', d.join(' | '));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
