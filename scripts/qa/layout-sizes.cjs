// UHD QA: every page at desktop sizes from 1024×768 to 3840×2160 (UHD), and at 2× (high-DPI) scaling.
// Flags horizontal page scroll and visible elements that spill past the window's right edge.
//   npm run build && xvfb-run -a -s "-screen 0 3900x2250x24" node scripts/qa/layout-sizes.cjs <shots-dir> [scale]
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const OUT = path.resolve(process.argv[2] || 'layout-shots'); fs.mkdirSync(OUT, { recursive: true }); const SCALE = process.argv[3] || '1';
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-layout-'));
const PAGES = ['/', '/calendar', '/academic', '/research', '/research?tab=projects', '/research?tab=literature', '/portfolio', '/portfolio/profile', '/portfolio/timeline', '/portfolio/education', '/credentials', '/cv', '/intelligence', '/knowledge', '/settings', '/timer', '/moodboard', '/system-check'];
const SIZES = [[1024, 768], [1280, 720], [1366, 768], [1536, 864], [1920, 1080], [2560, 1440], [3840, 2160]];
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', `--force-device-scale-factor=${SCALE}`, path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S, SYNCHRONIA_DOWNLOAD_DIR: S }, timeout: 180000 });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 90000 });
  // Long, unbroken text in a few records so wrapping is exercised.
  await w.evaluate(async () => { const h = { 'Content-Type': 'application/json', 'X-Synchronia': '1' }; const p = (t, b) => fetch(`/api/records/${t}`, { method: 'POST', headers: h, body: JSON.stringify(b) });
    await p('education', { degree: 'Doctor of Philosophy in Educational Leadership and Management with Specialization in Curriculum'.repeat(2), institution: 'Universidad-de-Señora-del-Rosario-de-Manila-Campus-Principal-'.repeat(3) });
    await p('research_projects', { title: 'A-very-long-unbroken-research-title-that-has-no-spaces-at-all-'.repeat(3), stage: 'idea' });
    await p('literature', { title: 'Supercalifragilistic-reference-title-'.repeat(6), authors: 'Santos, M.' }); });
  const findings = [];
  for (const [W, H] of SIZES) {
    await app.evaluate(({ BrowserWindow }, [W, H]) => { const b = BrowserWindow.getAllWindows()[0]; b.unmaximize(); b.setContentSize(W, H); }, [W, H]);
    await w.waitForTimeout(300);
    for (const r of PAGES) {
      await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(650);
      const res = await w.evaluate(() => {
        const vw = document.documentElement.clientWidth; const out = [];
        const pageScroll = document.documentElement.scrollWidth - vw;
        for (const el of document.querySelectorAll('main *, .page *')) {
          const b = el.getBoundingClientRect(); if (!b.width || !b.height) continue;
          if (b.right > vw + 2) { let p = el.parentElement, clipped = false; while (p) { const cs = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(cs.overflowX)) { if (p.getBoundingClientRect().right <= vw + 2) { clipped = true; break; } } p = p.parentElement; }
            if (!clipped) out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : ''} right=${Math.round(b.right)} "${(el.textContent || '').trim().slice(0, 40)}"`); }
        }
        return { pageScroll, out: [...new Set(out)].slice(0, 4) };
      });
      if (res.pageScroll > 2 || res.out.length) findings.push(`${W}×${H}@${SCALE}x ${r}: ${res.pageScroll > 2 ? `page scrolls sideways by ${res.pageScroll}px; ` : ''}${res.out.join(' | ')}`);
      if ([1024, 1920, 2560, 3840].includes(W) && ['/', '/research', '/credentials', '/cv', '/settings'].includes(r)) await w.screenshot({ path: path.join(OUT, `${W}x${H}@${SCALE}x${r.replace(/[/?=&]+/g, '_') || '_home'}.png`) });
    }
  }
  console.log(findings.length ? findings.join('\n') : `layout: ${SIZES.length} sizes × ${PAGES.length} pages at ${SCALE}x — no sideways scroll, nothing past the window edge`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); fs.rmSync(S, { recursive: true, force: true });
  process.exit(findings.length ? 1 : 0);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
