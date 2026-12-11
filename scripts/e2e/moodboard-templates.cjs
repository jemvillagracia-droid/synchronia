// Moodboard templates, quality check: every template opens with all its cards in view, no two cards cover each other
// (apart from cards placed inside a column or a frame on purpose), no card's words are cut off, and each board has a
// picture saved for review (contact sheet in the temp folder).
//   npm run build && xvfb-run -a node scripts/e2e/moodboard-templates.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-mbt-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 300000 });
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.setViewportSize({ width: 1600, height: 1000 }); await w.waitForSelector('.unit-monitor', { timeout: 300000 });
  const go = async (r) => { await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(500); };
  const api = (m, u) => w.evaluate(async ([m, u]) => { const r = await fetch('/api' + u, { method: m, headers: { 'X-Synchronia': '1' } }); return r.json().catch(() => null); }, [m, u]);
  await go('/moodboard'); await w.getByRole('button', { name: 'From a template' }).click(); await w.waitForSelector('.mb-tpl-card');
  const nT = await w.locator('.mb-tpl-card').count(); await w.keyboard.press('Escape');
  const overlap = [], clipped = [], outside = [], errs = [];
  for (let t = 0; t < nT; t++) {
    await go('/moodboard'); await w.getByRole('button', { name: 'From a template' }).click(); await w.waitForSelector('.mb-tpl-card');
    const name = await w.locator('.mb-tpl-card .t').nth(t).innerText();
    await w.locator('.mb-tpl-card').nth(t).click(); await w.waitForSelector('.overlay input'); await w.keyboard.press('Enter');
    await w.waitForURL(/\/moodboard\/\d+/, { timeout: 10000 }); await w.waitForSelector('.mb-card'); await w.waitForTimeout(900);
    const id = Number(w.url().match(/moodboard\/(\d+)/)[1]);
    const its = (await api('GET', `/moodboards/${id}`)).items;
    // Overlap: top-level cards other than lines, frames and stickers; a frame may hold cards.
    const top = its.filter((i) => !i.parent_id && !['line', 'frame', 'sticker'].includes(i.kind));
    for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
      const A = top[a], B = top[b];
      const ix = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x), iy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (ix > 4 && iy > 4) overlap.push(`${name}: ${A.kind} “${(A.text || '').slice(0, 18)}” × ${B.kind} “${(B.text || '').slice(0, 18)}”`);
    }
    const dom = await w.evaluate(() => {
      const st = document.querySelector('.mb-stage').getBoundingClientRect(); const cut = []; const out = [];
      for (const c of document.querySelectorAll('.mb-card')) {
        const r = c.getBoundingClientRect();
        if (r.left < st.left - 2 || r.top < st.top - 2 || r.right > st.right + 2 || r.bottom > st.bottom + 2) out.push(c.className);
        for (const e of c.querySelectorAll('*')) {
          if (e.children.length || !e.textContent.trim()) continue;
          const s = getComputedStyle(e);
          if ((e.scrollHeight > e.clientHeight + 3 && s.overflowY !== 'visible' && s.overflowY !== 'auto' && s.overflowY !== 'scroll') || (e.scrollWidth > e.clientWidth + 3 && s.textOverflow !== 'ellipsis' && s.overflowX === 'hidden')) { cut.push(`${c.dataset.kind || c.className.split(' ')[1]} “${e.textContent.trim().slice(0, 24)}”`); break; }
        }
      }
      return { cut, out };
    });
    dom.cut.forEach((x) => clipped.push(`${name}: ${x}`)); if (dom.out.length) outside.push(`${name}: ${dom.out.length}`);
    await w.screenshot({ path: path.join(S, `tpl-${String(t).padStart(2, '0')}.png`), clip: await w.locator('.mb-stage').boundingBox() });
    await api('DELETE', `/moodboards/${id}`);
  }
  ok(`All ${nT} templates open with every card in view`, outside.length === 0, outside.join('; '));
  ok('No two cards cover each other', overlap.length === 0, '\n   ' + overlap.join('\n   '));
  ok('No card cuts its words off', clipped.length === 0, '\n   ' + clipped.join('\n   '));
  ok('No page errors', errors.length === 0, errors.join(' | '));
  await app.close();
  console.log(`pictures: ${S}`);
  const pass = R.filter(Boolean).length; console.log(`${pass}/${R.length} checks passed`); process.exit(pass === R.length ? 0 : 1);
})().catch((e) => { console.log('ERROR', e.message); process.exit(2); });
