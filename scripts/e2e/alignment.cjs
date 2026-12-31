// Lined up, in the real app: on every page, boxes side by side are the same height, controls in a row are one
// height, and the parts inside a row of boxes (bars, big numbers, labels) sit on one line (within 2 px).
//   npm run build && xvfb-run -a node scripts/e2e/alignment.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright'); const fs = require('fs');
(async () => {
  const D = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'synchronia-align-'));
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', require('path').join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: D } });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  const b = await app.browserWindow(w); await b.evaluate((b) => { b.unmaximize(); b.setContentSize(1920, 1080); });
  const api = (m, u, x) => w.evaluate(async ([m, u, x]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: x ? JSON.stringify(x) : undefined }); return r.json().catch(() => null); }, [m, u, x]);
  await api('PUT', '/profile', { full_name: 'Maria Santos', current_position: 'Assistant Professor III' });
  const p = await api('POST', '/records/research_projects', { title: 'School belonging among first-year students', status: 'data_collection', start_date: '2026-07-01' });
  await api('POST', '/records/research_projects', { title: 'Wellbeing survey', status: 'proposal' });
  await api('POST', '/records/publications', { title: 'Belonging and grit', authors: 'Santos, M.', status: 'published', publication_date: '2026-03-01', publication_type: 'journal_article' });
  await api('POST', '/records/literature', { title: 'Sense of belonging in college', authors: 'Lim, J.', year: 2021 });
  await api('POST', '/records/extension_projects', { title: 'Mental health first aid for barangay workers', project_type: 'training_conducted', partner: 'Barangay San Isidro', start_date: '2026-11-10', status: 'completed', participants_count: 32, training_hours: 8 });
  const t = await api('POST', '/records/trainings', { title: 'Talk on adolescent wellbeing', role: 'speaker', start_date: '2025-02-02', hours: 3 });
  await api('POST', '/records/awards', { title: 'Best Paper Award', date_received: '2026-03-20', level: 'national' });
  await api('POST', '/records/education', { degree: 'Master of Arts in Psychology', institution: 'State University', graduation_date: '2020-04-01' });
  await api('POST', '/portfolio/jc/claims', { indicator: 'III.B.1.5.1', type: 'trainings', id: t.id, quantity: 3 });
  await api('POST', '/records/tasks', { title: 'Submit report', due_date: '2027-01-05' });
  const cv = await api('POST', '/cv', { name: 'Academic CV', cv_type: 'academic' });
  const go = async (u) => { await w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u); await w.waitForTimeout(1800); };
  const pages = ['/', '/calendar', '/timer', '/moodboard', '/research', '/research?tab=projects', '/research?tab=literature', '/research?tab=instruments', '/research?tab=manuscripts', '/research?tab=publications', `/research/projects/${p.id}`,
    '/extension', '/portfolio', '/portfolio/profile', '/portfolio/timeline', '/portfolio/education', '/portfolio/development', '/credentials', '/cv', '/intelligence', '/knowledge', '/settings', '/system-check'];
  const out = [];
  for (const u of pages) {
    await go(u);
    const r = await w.evaluate(() => {
      const isBox = (e) => { const s = getComputedStyle(e); if (s.display === 'none' || s.display === 'contents' || s.position === 'absolute' || s.position === 'fixed') return false; const r = e.getBoundingClientRect(); if (r.width < 60 || r.height < 30) return false;
        const bw = ['Top', 'Right', 'Bottom', 'Left'].filter((k) => parseFloat(s[`border${k}Width`]) > 0).length; return bw >= 3 || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && !/^(TR|TD|TH|TBODY|THEAD|TABLE)$/.test(e.tagName)); };
      const label = (e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
      const issues = [];
      for (const par of document.querySelectorAll('main *')) {
        if (par.closest('.modal, .um-stage, svg, table, .ProseMirror, .mb-stage')) continue;
        const kids = [...par.children].filter(isBox);
        if (kids.length < 2) continue;
        // group into rows by top
        const rows = [];
        for (const k of kids) { const r = k.getBoundingClientRect(); const row = rows.find((x) => Math.abs(x.top - r.top) < 3); if (row) row.items.push(k); else rows.push({ top: r.top, items: [k] }); }
        for (const row of rows) {
          if (row.items.length < 2) continue;
          const hs = row.items.map((k) => Math.round(k.getBoundingClientRect().height));
          if (Math.max(...hs) - Math.min(...hs) > 2) issues.push({ kind: 'height', where: label(par), items: row.items.map(label).slice(0, 6), hs });
          // inner parts on one line
          for (const sel of ['.meter, .jc-docbar, [class*="bar"]:not(.bar)', 'b, .v, .n, .num-big, strong', '.label, .k, .code, h2, h3']) {
            const tops = row.items.map((k) => { const e = k.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().top) : null; });
            const have = tops.filter((x) => x != null);
            if (have.length === row.items.length && Math.max(...have) - Math.min(...have) > 2) issues.push({ kind: `inner ${sel.split(',')[0]}`, where: label(par), items: row.items.map(label).slice(0, 6), tops });
          }
        }
      }
      return issues;
    });
    out.push({ u, r });
  }
  for (const { u, r } of out) console.log(`${r.length ? 'FAIL' : 'PASS'}  ${u}: lined up${r.length ? '  ' + r.slice(0, 3).map((i) => JSON.stringify(i)).join(' | ') : ''}`);
  const good = out.filter((x) => !x.r.length).length;
  console.log(`${good}/${out.length} checks passed`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); process.exit(good === out.length ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
