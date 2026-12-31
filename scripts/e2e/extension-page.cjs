// Research and Extension in the real app (the Academic Workspace hidden, its records kept):
//   npm run build && xvfb-run -a node scripts/e2e/extension-page.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-extension-')); fs.mkdirSync(S + '/shots'); fs.mkdirSync(S + '/dl'); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S, SYNCHRONIA_DOWNLOAD_DIR: S + '/dl' }, timeout: 180000 });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }, [m, u, b]);
  const go = (u) => w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u);
  // Teaching records made before the change stay and keep feeding the CV.
  await api('PUT', '/profile', { full_name: 'Maria Santos' });
  const course = (await api('POST', '/records/courses', { code: 'PSYCH 101', title: 'Introduction to Psychology', units: 3 })).body;
  await api('POST', '/records/teaching_assignments', { course_id: course.id, academic_year: '2026-2027', semester: 'first', section: 'BS Psych 1-A' });
  await api('POST', '/records/extension_projects', { title: 'Mental health first aid for barangay workers', project_type: 'training_conducted', partner: 'Barangay San Isidro', start_date: '2026-11-10', status: 'completed', participants_count: 40, training_hours: 16 });

  const side = await w.evaluate(() => ({ groups: [...document.querySelectorAll('.sidebar .nav-group-label, .sidebar [class*="group"] > .label, .sidebar .label')].map((e) => e.textContent.trim()), links: [...document.querySelectorAll('.sidebar a')].map((a) => a.textContent.replace(/\s+/g, ' ').trim()) }));
  ok('The sidebar no longer lists the Academic Workspace or a Teaching group', !side.links.some((l) => /Academic Workspace/i.test(l)) && !side.groups.some((g) => /^Teaching$/i.test(g)), side.groups.join(' | '));
  ok('Research and Extension are listed together', side.groups.some((g) => /Research and Extension/i.test(g)) && side.links.some((l) => /Extension and Engagement/.test(l)));
  const order = side.links.map((l) => l.replace(/^\d+\s*/, ''));
  ok('Extension comes right after Research Development and its sections', order.findIndex((l) => /Extension and Engagement/.test(l)) > order.findIndex((l) => /^Stages/.test(l)));

  await w.getByRole('link', { name: /Extension and Engagement/ }).first().click(); await w.waitForTimeout(1200);
  ok('Clicking it opens the Extension page', await w.evaluate(() => location.pathname === '/extension' && /Extension and Engagement/i.test(document.querySelector('main h1').textContent)));
  ok('It lists the extension project with its totals', await w.getByText('Mental health first aid for barangay workers').isVisible() && await w.locator('.stat .v').first().textContent() === '1');
  ok('The Extension sidebar item is the active one', await w.evaluate(() => /Extension and Engagement/.test(document.querySelector('.sidebar a[aria-current="page"], .sidebar a.active')?.textContent || '')));
  await w.screenshot({ path: `${S}/shots/extension.png` });

  await w.getByRole('button', { name: 'Add extension project' }).click(); await w.waitForTimeout(800);
  ok('Add extension project opens the record form', await w.locator('.modal, [role="dialog"]').first().isVisible());
  await w.keyboard.press('Escape'); await w.waitForTimeout(400);
  await w.getByRole('button', { name: 'Narrative report' }).first().click();
  let saved = []; for (let i = 0; i < 40 && !saved.length; i++) { await w.waitForTimeout(250); saved = fs.readdirSync(S + '/dl').filter((f) => !f.endsWith('.crdownload')); }
  ok('The narrative report still downloads', saved.length === 1 && fs.statSync(path.join(S, 'dl', saved[0])).size > 2000, saved.join());

  await go('/academic'); await w.waitForTimeout(800);
  ok('Old links to the Academic Workspace open Extension instead', await w.evaluate(() => location.pathname === '/extension'));
  await go('/academic?tab=research'); await w.waitForTimeout(800);
  ok('…and the old Research tab link opens Research', await w.evaluate(() => location.pathname === '/research'));
  await go('/'); await w.waitForTimeout(600); await w.locator('body').click({ position: { x: 900, y: 600 } }).catch(() => {});
  await w.keyboard.press('g'); await w.keyboard.press('e'); await w.waitForTimeout(800);
  ok('The G E shortcut opens Extension', await w.evaluate(() => location.pathname === '/extension'));

  const courses = (await api('GET', '/records/courses')).body; const n = (courses.items || courses).length;
  ok('Teaching records are kept', n === 1);
  const cv = (await api('POST', '/cv', { name: 'Academic CV', cv_type: 'academic' })).body.id;
  await go(`/cv/${cv}`); await w.waitForTimeout(2500);
  ok('The CV still shows teaching experience from those records', await w.getByText('Teaching Experience').first().isVisible().catch(() => false));
  await go(`/academic/courses/${course.id}`); await w.waitForTimeout(1200);
  ok('A course can still be opened (from search or a CV link)', await w.evaluate(() => /Introduction to Psychology/.test(document.querySelector('main').textContent)));
  // Headers stay still: nothing on the title row animates when a page opens, and it sits in the same place on every page.
  const heads = [];
  for (const u of ['/calendar', '/research', '/extension', '/portfolio', '/portfolio/education', '/credentials', '/cv', '/intelligence', '/knowledge', '/settings']) {
    await go(u); await w.waitForTimeout(60);
    heads.push(await w.evaluate((u) => { const h = document.querySelector('main .page-head h1'); const head = h?.closest('.page-head'); const r = h?.getBoundingClientRect();
      const anims = head ? [head, ...head.querySelectorAll('*')].flatMap((e) => e.getAnimations().filter((a) => a instanceof CSSAnimation).map((a) => e.className + ':' + a.animationName)) : ['no head']; const moving = anims.length;
      return { u, x: Math.round(r?.left ?? -1), y: Math.round(r?.top ?? -1), moving, anims, decoding: !!document.querySelector('.decode-overlay, h1.decoding') }; }, u));
  }
  ok('Page titles do not move or decode when a page opens', heads.every((h) => h.moving === 0 && !h.decoding), JSON.stringify(heads.filter((h) => h.moving || h.decoding)));
  ok('Every page title sits in the same place', new Set(heads.map((h) => `${h.x},${h.y}`)).size === 1, JSON.stringify(heads.map((h) => [h.u, h.x, h.y])));
  ok('No errors on screen', !errors.length, errors.slice(0, 2).join(' | '));
  console.log(`${R.filter(Boolean).length}/${R.length} checks passed — screenshots in ${S}/shots`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
