// Central Nexus unit monitor: one screen with no page scroll on desktop sizes (and scrolling on small windows),
// nothing spilling out of its box, MAGI = Research · Professional · Teaching, synchronization from real records,
// every dock button and body part opens its pop-up, and the colours follow the chosen theme.
//   npm run build && xvfb-run -a node scripts/e2e/unit-monitor.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-um-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 300000 });
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.setViewportSize({ width: 1600, height: 1000 }); await w.waitForSelector('.unit-monitor', { timeout: 300000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const go = async (r) => { await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(900); };
  const d = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };

  // Empty install
  let n = (await api('GET', '/nexus')).body.command;
  ok('MAGI is Research, Professional and Extension', n.magi.map((m) => m.key).join() === 'research,professional,extension', n.magi.map((m) => m.key).join());
  ok('An empty install has no synchronization data', n.sync.overall === 0 && n.sync.areas.every((a) => a.value == null));

  // Records
  await api('PUT', '/profile', { full_name: 'Maria Santos', current_position: 'Assistant Professor III' });
  await api('POST', '/records/research_projects', { title: 'Readiness study', status: 'writing' });
  await api('POST', '/records/research_projects', { title: 'Wellbeing survey', status: 'proposal' });
  await api('POST', '/records/trainings', { title: 'OBE Workshop', start_date: d(-20), hours: 20 });
  await api('POST', '/records/extension_projects', { title: 'Science camp', status: 'completed', start_date: d(-30) });
  await api('POST', '/records/tasks', { title: 'Submit grades', due_date: d(-1), module: 'teaching' });
  n = (await api('GET', '/nexus')).body.command;
  const v = Object.fromEntries(n.sync.areas.map((a) => [a.key, a.value]));
  ok('Research sync is the average project stage', v.research === 55, JSON.stringify(v));
  ok('Training sync counts hours against 40', v.cpd === 50);
  ok('A completed extension activity counts fully', v.extension === 100);
  const have = Object.values(v).filter((x) => x != null);
  ok('Teaching is no longer an area', !('teaching' in v) && !n.workload.areas.some((a) => a.key === 'teaching'), JSON.stringify(v));
  ok('Areas with records make up the average', n.sync.overall === Math.round(have.reduce((a, x) => a + x, 0) / have.length), `${n.sync.overall} ${JSON.stringify(v)}`);
  ok('MELCHIOR · 1 reads the research projects', n.magi[0].name === 'MELCHIOR · 1' && n.magi[0].status === 'ready' && /2 active/.test(n.magi[0].detail), n.magi[0].detail);

  await go('/settings'); await go('/');
  await w.waitForSelector('.um-pilot-card'); await w.waitForTimeout(1600);
  ok('The pilot card shows the profile name', /MARIA SANTOS/.test(await w.locator('.um-pilot-card').innerText()));
  ok('The overdue task raises the pattern banner', /DEADLINE PASSED/.test(await w.locator('.um-pattern').innerText()));
  ok('The ratio counts up to the overall value', (await w.locator('.um-ratio .live').innerText()).startsWith(String(n.sync.overall).padStart(3, '0')), await w.locator('.um-ratio .live').innerText());
  ok('The calendar sits on the page (no MAGI picture)', await w.locator('.um-cal .eva-cal-grid').count() === 1 && await w.locator('.unit-monitor .um-magi').count() === 0);

  const fit = () => w.evaluate(() => {
    const m = document.querySelector('.main');
    const spill = [...document.querySelectorAll('.unit-monitor .eva-tile, .um-dock-btn, .um-neuron')].filter((t) => t.scrollHeight > t.clientHeight + 2 || t.scrollWidth > t.clientWidth + 2).map((t) => t.className);
    return { scroll: m.scrollHeight > m.clientHeight + 1, side: m.scrollWidth > m.clientWidth + 1, spill };
  });
  for (const [W, H] of [[3840, 2160], [2560, 1440], [1920, 1080], [1600, 1000], [1366, 768], [1280, 720]]) {
    await w.setViewportSize({ width: W, height: H }); await w.waitForTimeout(500);
    const f = await fit(); ok(`${W}×${H}: one screen, nothing spills out of its box`, !f.scroll && !f.side && !f.spill.length, JSON.stringify(f));
  }
  for (const [W, H] of [[1100, 700], [800, 900]]) {
    await w.setViewportSize({ width: W, height: H }); await w.waitForTimeout(500);
    const f = await fit(); ok(`${W}×${H}: the page scrolls instead of squeezing`, f.scroll && !f.side && !f.spill.length, JSON.stringify(f));
  }
  await w.setViewportSize({ width: 1600, height: 1000 }); await w.waitForTimeout(400);

  // Dock pop-ups
  const keys = await w.locator('.um-dock-btn').evaluateAll((b) => b.map((x) => x.dataset.dock));
  let opened = 0;
  for (const k of keys) {
    await w.locator(`.um-dock-btn[data-dock="${k}"]`).click(); await w.waitForTimeout(250);
    const pop = w.locator(`.um-pop[data-pop="${k}"]`);
    if (await pop.count() && (await pop.innerText()).trim().length > 10) opened += 1; else console.log('   no pop-up for', k);
    await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  }
  ok(`Every dock button opens its pop-up (${keys.length})`, opened === keys.length && keys.length >= 12, `${opened}/${keys.length}`);
  ok('Escape closes the pop-up', await w.locator('.um-pop').count() === 0);
  await w.locator('.um-dock-btn[data-dock="magi"]').click(); await w.waitForTimeout(250);
  const mt = await w.locator('.um-pop').innerText();
  ok('The MAGI pop-up names all three systems', ['MELCHIOR', 'Research Development', 'BALTHASAR', 'Professional Portfolio', 'CASPER', 'Extension and Engagement'].every((x) => mt.includes(x)), mt.slice(0, 120));
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);

  // Body parts and callouts
  const alertOf = async (hasText) => { await w.locator('.um-call').filter({ hasText }).locator('rect').click(); await w.waitForTimeout(400); const t = await w.locator('.um-pop .um-alert').innerText().catch(() => ''); return t; };
  let al = await alertOf('RESEARCH');
  ok('Research at 55% warns of psychological contamination', /PATTERN: ORANGE[\s\S]*CONTAMINATION[\s\S]*PSYCHOLOGICAL/.test(al) && /Average stage of 2 projects/.test(al), al.slice(0, 200).replace(/[01 ]{20,}/g, '…'));
  const rows = await w.locator('.um-prog-row').allInnerTexts();
  ok('Under the warning, progress so far: projects by stage and papers', rows.length === 8 && /Writing/.test(rows[5]) && /Proposal/.test(rows[1]) && /Papers published/.test(rows[7]), JSON.stringify(rows.slice(0, 3)));
  ok('The progress chart sums it up', /2 projects · 0 completed · 0 published/.test(await w.locator('.um-prog-sum').innerText()));
  await w.waitForTimeout(2600); await w.screenshot({ path: path.join(S, 'alert-mid.png') });
  await w.locator('.um-pop').getByRole('button', { name: 'Show the records' }).click(); await w.waitForTimeout(300);
  ok('“Show the records” opens the research records', await w.locator('.um-pop[data-pop="research"]').count() === 1);
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  al = await alertOf('PROFESSIONAL');
  ok('Professional at 0% identifies an angel (pattern blue)', /PATTERN: BLUE[\s\S]*ANGEL[\s\S]*IDENTIFIED/.test(al) && await w.locator('.um-alert.low').count() === 1);
  await w.waitForTimeout(2600); await w.screenshot({ path: path.join(S, 'alert-low.png') });
  ok('Professional progress lists each portfolio area', await w.locator('.um-prog-row').count() >= 8 && /Professional Development[\s\S]*0 of 1/.test(await w.locator('.um-prog').innerText()));
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  al = await alertOf('EXTENSION');
  ok('Extension at 100% is stable (pattern green)', /PATTERN: GREEN[\s\S]*STABLE[\s\S]*SYNCHRONIZED/.test(al) && await w.locator('.um-alert.high').count() === 1);
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  await w.locator('.um-part.mech').nth(2).focus(); await w.keyboard.press('Enter'); await w.waitForTimeout(250);
  ok('A body part opens its alert from the keyboard (left arm: extension)', await w.locator('.um-pop[data-pop="link-extension"]').count() === 1 && /STABLE/.test(await w.locator('.um-alert').innerText()));
  ok('No teaching dock button or callout is left', await w.locator('.um-dock-btn[data-dock="teaching"]').count() === 0 && !/TEACHING/.test(await w.locator('.um-call').allInnerTexts().then((t) => t.join(' '))));
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  await w.locator('.um-ratio').click(); await w.waitForTimeout(250);
  ok('The ratio opens the synchronization report with each area explained', /Average stage of 2 projects/.test(await w.locator('.um-pop').innerText()));
  await w.keyboard.press('Escape'); await w.waitForTimeout(200);
  ok('Sensory neuron lists recent records as whole lines', await w.locator('.um-neuron').first().locator('li').count() > 0);

  // Theme colours
  const tone = () => w.evaluate(() => getComputedStyle(document.querySelector('.um-neuron-h')).color);
  const c1 = await tone();
  await w.evaluate(() => document.documentElement.setAttribute('data-theme', 'magi-eva02')); await w.waitForTimeout(300);
  const c2 = await tone();
  ok('The monitor follows the theme colours', c1 !== c2, `${c1} → ${c2}`);
  await w.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Labels: every callout's name stays clear of its rate, every text sits inside its box, and the same rate is shown
  // everywhere it appears (figure callouts, psychographic links, status strip, ratio), in light and MAGI themes too.
  for (const th of [null, 'light', 'magi', 'magi-eva02']) {
    await w.evaluate((th) => { if (th) document.documentElement.setAttribute('data-theme', th); else document.documentElement.removeAttribute('data-theme'); document.documentElement.dataset.tone = th === 'light' ? 'light' : ''; }, th); await w.waitForTimeout(500);
    const L = await w.evaluate(() => {
      const bad = [];
      for (const g of document.querySelectorAll('.um-call')) {
        const box = g.querySelector('rect').getBoundingClientRect(); const [code, lab, val] = [...g.querySelectorAll('text')].map((t) => t.getBoundingClientRect());
        if (lab.right > val.left - 3) bad.push(`${g.getAttribute('aria-label')}: name runs into the rate`);
        if (code.right > lab.left) bad.push(`${g.getAttribute('aria-label')}: code runs into the name`);
        for (const t of [code, lab, val]) if (t.left < box.left - 0.5 || t.right > box.right + 0.5) bad.push(`${g.getAttribute('aria-label')}: text outside its box`);
      }
      for (const g of document.querySelectorAll('.um-psy-link')) { const [n, v] = [...g.querySelectorAll('text')].map((t) => t.getBoundingClientRect()); if (v.width && n.right > v.left - 2) bad.push(`psychographic ${g.textContent}: value overlaps its name`); }
      const pick = (sel) => Object.fromEntries([...document.querySelectorAll(sel)].map((g) => { const ts = [...g.querySelectorAll('text')].map((t) => t.textContent); const m = ts.join(' ').match(/A\d/); const v = ts.map((t) => t.match(/^(\d+)%$/)).find(Boolean); return [m && m[0], v ? +v[1] : null]; }).sort());
      return { bad, calls: pick('.um-call'), psy: pick('.um-psy-link'), strip: (document.querySelector('.unit-strip')?.textContent.match(/SYNC\s*([\d.]+)%/) || [])[1] };
    });
    ok(`${th || 'violet'}: every label fits its box, none runs into its rate`, !L.bad.length, L.bad.join(' | '));
    const same = Object.keys(L.calls).every((k) => L.calls[k] === (L.psy[k] ?? null));
    ok(`${th || 'violet'}: the callouts and psychographic links show the same rates`, same && Object.keys(L.calls).length === 4, JSON.stringify(L));
  }
  await w.evaluate(() => { document.documentElement.removeAttribute('data-theme'); delete document.documentElement.dataset.tone; });
  const api2 = (await w.evaluate(async () => (await (await fetch('/api/nexus', { headers: { 'X-Synchronia': '1' } })).json()).command?.sync).catch(() => null));
  if (api2) {
    const shown = await w.evaluate(() => Object.fromEntries([...document.querySelectorAll('.um-call')].map((g) => [g.textContent.match(/A\d/)[0], (g.textContent.match(/(\d+)%/) || [])[1] ?? null]).sort()));
    const want = Object.fromEntries(api2.areas.map((a) => [a.link, a.value == null ? null : String(Math.round(a.value)).padStart(3, '0')]).sort());
    ok('Callout rates match the sync data', JSON.stringify(shown) === JSON.stringify(want), `${JSON.stringify(shown)} vs ${JSON.stringify(want)}`);
    const strip = await w.evaluate(() => (document.querySelector('.unit-strip')?.textContent.match(/SYNC\s*([\d.]+)%/) || [])[1]);
    ok('Status strip SYNC matches the overall ratio', Math.round(+strip) === Math.round(api2.overall ?? 0), `${strip} vs ${api2.overall}`);
  }

  ok('No page errors', errors.length === 0, errors.join(' | '));
  console.log('pictures:', S);
  await app.close();
  const pass = R.filter(Boolean).length; console.log(`${pass}/${R.length} checks passed`); process.exit(pass === R.length ? 0 : 1);
})().catch((e) => { console.log('ERROR', e.message); process.exit(2); });
