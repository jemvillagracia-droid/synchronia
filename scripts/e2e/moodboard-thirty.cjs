// Moodboard: the thirty tools and the starter templates, driven as a person would. Every tool is on the rail and has
// a key; each of the sixteen newer cards is made, edited and saved (quote, callout, code, date, progress, rating,
// shape, sticker, section, timeline, number, reference, divider, 2 × 2 matrix, palette, pros and cons); a section
// carries the cards inside it; and every template makes a board with all its cards.
//   npm run build && xvfb-run -a node scripts/e2e/moodboard-thirty.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-mb30-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await w.setViewportSize({ width: 1600, height: 1000 });
  await w.waitForSelector('.eva-status', { timeout: 60000 });
  const go = async (r) => { await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(500); };
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const key = async (keyCode, modifiers = []) => {
    await app.evaluate(({ BrowserWindow }, [keyCode, modifiers]) => {
      const wc = BrowserWindow.getAllWindows().find((b) => b.isVisible()).webContents;
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (!modifiers.some((m) => m === 'control' || m === 'meta' || m === 'alt') && keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode, modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    }, [keyCode, modifiers]);
    await w.waitForTimeout(220);
  };
  const items = async (b) => (await api('GET', `/moodboards/${b}`)).body.items.map((i) => ({ ...i, data: i.data ? JSON.parse(i.data) : {} }));
  const card = (id) => w.locator(`[data-card="${id}"]`);
  const clear = async () => { await key('Escape'); await key('Escape'); await w.locator('.mb-stage').click({ position: { x: 8, y: 500 } }); await w.waitForTimeout(150); };
  const reopen = async (b, view = { x: 40, y: 40, s: 1 }) => { await w.evaluate(([b, v]) => localStorage.setItem(`moodboard-view-${b}`, JSON.stringify(v)), [b, view]); await go('/calendar'); await go(`/moodboard/${b}`); await w.waitForSelector('.mb-stage'); await w.waitForTimeout(400); };

  const B = (await api('POST', '/moodboards', { title: 'Thirty tools' })).body.id;
  await reopen(B);
  const tools = await w.locator('.mb-rail .mb-tool').count();
  ok('The rail has thirty tools in four groups', tools === 30 && await w.locator('.mb-rail .mb-rail-sep').count() === 3, String(tools));
  const titles = await w.locator('.mb-rail .mb-tool').evaluateAll((l) => l.map((b) => b.getAttribute('title')));
  ok('Every tool names its key', titles.every((t) => /\((Shift\+)?[A-Z]\)/.test(t)));

  // The sixteen newer cards, each from its key, on an empty spot
  const keys = [['q', 'quote'], ['N', 'callout', ['shift']], ['x', 'code'], ['L', 'cite', ['shift']], ['j', 'date'], ['v', 'timeline'], ['K', 'progress', ['shift']], ['y', 'stat'], ['r', 'rating'],
    ['E', 'matrix', ['shift']], ['U', 'proscons', ['shift']], ['W', 'palette', ['shift']], ['o', 'sticker'], ['z', 'frame'], ['s', 'shape'], ['H', 'divider', ['shift']]];
  const made = {};
  for (const [k, kind, mod] of keys) {
    await clear(); const before = new Set((await items(B)).map((i) => i.id));
    await w.mouse.move(900, 600); await key(k.toUpperCase(), mod || []); await w.waitForTimeout(500);
    const n = (await items(B)).find((i) => !before.has(i.id));
    made[kind] = n;
    if (!n || n.kind !== kind) ok(`Key ${mod ? 'Shift+' : ''}${k.toUpperCase()} adds a ${kind}`, false, n?.kind);
  }
  ok('Each of the sixteen newer tools is added from its key', keys.every(([, kind]) => made[kind]?.kind === kind), Object.entries(made).map(([k, v]) => `${k}:${v?.kind}`).join(' '));
  await clear();
  // Spread them out so each can be used
  let i = 0; for (const it of Object.values(made)) { if (it.kind === 'frame') continue; await api('PATCH', `/moodboards/items/${it.id}`, { x: (i % 5) * 480, y: Math.floor(i / 5) * 400 }); i++; }
  await api('PATCH', `/moodboards/items/${made.frame.id}`, { x: -40, y: 1700, w: 700, h: 360 });
  await reopen(B, { x: 40, y: 40, s: 0.55 });

  // Quote
  await card(made.quote.id).locator('textarea').fill('Learning is a treasure'); await card(made.quote.id).locator('.mb-q-by').fill('Proverb'); await w.waitForTimeout(900);
  let x = (await items(B)).find((i) => i.id === made.quote.id);
  ok('Quote: the words and who said it are saved', x.text === 'Learning is a treasure' && x.data.by === 'Proverb');
  // Callout symbol
  await card(made.callout.id).locator('.mb-co-icon').click(); await w.waitForTimeout(500);
  ok('Callout: clicking the symbol changes it', (await items(B)).find((i) => i.id === made.callout.id).data.icon === '⚠️');
  // Code: Tab indents, not leaves
  const code = card(made.code.id).locator('textarea'); await code.click(); await w.keyboard.type('if x:'); await w.keyboard.press('Enter'); await key('Tab'); await w.keyboard.type('y'); await w.waitForTimeout(900);
  const ct = (await items(B)).find((i) => i.id === made.code.id).text; ok('Code: Tab indents inside the code', ct === 'if x:\n  y', JSON.stringify(ct));
  await clear();
  // Date
  const d = new Date(Date.now() + 3 * 86400000); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await card(made.date.id).locator('input[type=date]').fill(iso); await w.waitForTimeout(600);
  ok('Date: shows the days left', (await card(made.date.id).locator('.mb-date-left').innerText()) === 'In 3 days' && (await items(B)).find((i) => i.id === made.date.id).data.date === iso);
  // Progress
  await card(made.progress.id).click({ position: { x: 20, y: 6 } }); await card(made.progress.id).locator('input[type=range]').fill('70'); await w.waitForTimeout(900);
  ok('Progress: the slider sets the per cent', (await items(B)).find((i) => i.id === made.progress.id).data.value === 70 && (await card(made.progress.id).locator('.mb-p-head .num').innerText()) === '70%');
  await clear();
  // Rating
  await card(made.stat.id).locator('.mb-stat-v').fill('87%'); await w.waitForTimeout(100);
  await card(made.rating.id).getByRole('radio', { name: '4 stars' }).click(); await w.waitForTimeout(500);
  await card(made.rating.id).getByRole('radio', { name: '4 stars' }).click(); await w.waitForTimeout(600);
  ok('Rating: four stars, then a half less on a second click', (await items(B)).find((i) => i.id === made.rating.id).data.value === 3.5);
  ok('Number: the figure is saved', (await items(B)).find((i) => i.id === made.stat.id).data.value === '87%');
  // Shape and sticker from the toolbar
  await card(made.shape.id).click({ position: { x: 20, y: 6 } }); await w.locator('.mb-selbar .mb-shape-pick').selectOption('star'); await w.waitForTimeout(600);
  ok('Shape: the toolbar changes the shape', (await items(B)).find((i) => i.id === made.shape.id).data.shape === 'star');
  await clear();
  await card(made.sticker.id).click(); await w.locator('.mb-stickers').getByRole('radio', { name: '🚀' }).click(); await w.waitForTimeout(600);
  ok('Sticker: the toolbar changes the symbol', (await items(B)).find((i) => i.id === made.sticker.id).text === '🚀');
  await clear();
  // Timeline: Enter adds the next event
  await card(made.timeline.id).locator('.mb-tl-d').first().fill('Jan 2027'); await card(made.timeline.id).locator('.mb-tl-t').first().fill('Ethics approval');
  await card(made.timeline.id).locator('.mb-tl-t').first().press('Enter'); await w.keyboard.type('Pilot survey'); await w.waitForTimeout(900);
  x = (await items(B)).find((i) => i.id === made.timeline.id);
  ok('Timeline: events are saved, Enter adds the next', x.data.events.length === 2 && x.data.events[0].t === 'Ethics approval' && x.data.events[1].t === 'Pilot survey', JSON.stringify(x.data.events));
  // Reference: written in APA and changed to MLA
  const cf = card(made.cite.id).locator('.mb-cite-f input');
  await cf.nth(0).fill('Santos, M. R.'); await cf.nth(1).fill('2023'); await cf.nth(2).fill('Asia Pacific Journal of Education'); await cf.nth(3).fill('Bandwidth and teaching'); await w.waitForTimeout(900);
  ok('Reference: written as an APA reference', (await card(made.cite.id).locator('.mb-cite-out p').innerText()) === 'Santos, M. R. (2023). Bandwidth and teaching. Asia Pacific Journal of Education.');
  await card(made.cite.id).getByRole('button', { name: 'MLA 9' }).click(); await w.waitForTimeout(500);
  ok('Reference: MLA style', (await card(made.cite.id).locator('.mb-cite-out p').innerText()).startsWith('Santos, M. R. “Bandwidth and teaching.” Asia Pacific'));
  // Matrix, palette, pros and cons
  await card(made.matrix.id).locator('.mb-mx-q textarea').first().fill('Strong local support'); await w.waitForTimeout(900);
  ok('Matrix: four quarters, SWOT by default, text saved', (await items(B)).find((i) => i.id === made.matrix.id).data.q[0] === 'Strong local support' && (await card(made.matrix.id).locator('.mb-mx-l').first().inputValue()) === 'Strengths');
  await card(made.palette.id).getByRole('button', { name: 'Add a colour' }).click(); await w.waitForTimeout(500);
  ok('Palette: + adds a colour that goes with the last', (await items(B)).find((i) => i.id === made.palette.id).data.colors.length === 6);
  await card(made.proscons.id).locator('.mb-pc-t').first().fill('Cheap'); await card(made.proscons.id).locator('.mb-pc-t').first().press('Enter'); await w.keyboard.type('Fast');
  await card(made.proscons.id).locator('.mb-pc-side.cons .mb-pc-t').first().fill('Weak signal'); await w.waitForTimeout(900);
  x = (await items(B)).find((i) => i.id === made.proscons.id);
  ok('Pros and cons: both lists are saved, Enter adds a line', JSON.stringify(x.data.pros) === '["Cheap","Fast"]' && JSON.stringify(x.data.cons) === '["Weak signal"]', JSON.stringify(x.data));
  await clear();
  // Section: behind cards, and moving it moves the cards inside
  const inside = (await api('POST', `/moodboards/${B}/items`, { kind: 'note', text: 'Inside the section', x: 60, y: 1780, w: 200, h: 120, color: 'yellow' })).body;
  await reopen(B, { x: 80, y: -700, s: 0.55 });
  const f0 = (await items(B)).find((i) => i.id === made.frame.id);
  ok('Section: placed behind the other cards', (await items(B)).every((i) => i.id === f0.id || i.z > f0.z));
  const fb = await card(made.frame.id).boundingBox();
  await w.mouse.move(fb.x + fb.width - 40, fb.y + fb.height - 40); await w.mouse.down(); await w.mouse.move(fb.x + fb.width + 60, fb.y + fb.height - 40, { steps: 6 }); await w.mouse.up(); await w.waitForTimeout(900);
  const f1 = (await items(B)).find((i) => i.id === made.frame.id); const n1 = (await items(B)).find((i) => i.id === inside.id);
  ok('Section: moving it carries the cards inside', Math.round(f1.x - f0.x) > 100 && Math.round(n1.x - 60) === Math.round(f1.x - f0.x), `${f1.x - f0.x} ${n1.x - 60}`);
  await clear();
  // Copy as text
  await reopen(B, { x: 40, y: 40, s: 0.55 });
  await card(made.cite.id).click({ position: { x: 40, y: 6 } }); await key('c', ['control']); await w.waitForTimeout(300);
  const clip = await app.evaluate(({ clipboard }) => clipboard.readText()); ok('Copying a reference card gives the reference as text', clip.startsWith('Santos, M. R. “Bandwidth'), JSON.stringify(clip.slice(0, 80)) + ' ' + await w.evaluate(() => document.activeElement?.className + '/' + document.querySelectorAll('.mb-card.sel').length));
  await clear();
  await w.screenshot({ path: S + '/thirty-tools.png' });

  // Templates: every one makes a board with all its cards
  await go('/moodboard'); await w.waitForSelector('text=From a template');
  await w.getByRole('button', { name: 'From a template' }).click(); await w.waitForSelector('.mb-tpl-card');
  const nT = await w.locator('.mb-tpl-card').count();
  ok('About thirty templates to start from', nT >= 30, String(nT));
  await w.locator('.mb-tpl-head input').fill('swot'); await w.waitForTimeout(200);
  ok('Templates can be searched', await w.locator('.mb-tpl-card').count() === 1);
  await w.locator('.mb-tpl-head input').fill('');
  await w.getByRole('tab', { name: 'Teaching' }).click();
  ok('Templates are grouped', (await w.locator('.mb-tpl-card .g').allInnerTexts()).every((g) => g.startsWith('Teaching')));
  await key('Escape');
  const bad = [];
  for (let t = 0; t < nT; t++) {
    await go('/moodboard'); await w.getByRole('button', { name: 'From a template' }).click(); await w.waitForSelector('.mb-tpl-card');
    const name = await w.locator('.mb-tpl-card .t').nth(t).innerText(); const want = Number((await w.locator('.mb-tpl-card .g').nth(t).innerText()).match(/(\d+) cards/)[1]);
    await w.locator('.mb-tpl-card').nth(t).click(); await w.waitForSelector('.overlay input'); await w.keyboard.press('Enter');
    await w.waitForURL(/\/moodboard\/\d+/, { timeout: 10000 }); await w.waitForSelector('.mb-card'); await w.waitForTimeout(700);
    const id = Number(w.url().match(/moodboard\/(\d+)/)[1]); const its = await items(id);
    const lines = its.filter((l) => l.kind === 'line');
    if (its.length - lines.length !== want || !lines.every((l) => l.data.from && l.data.to)) bad.push(`${name} ${its.length - lines.length}/${want}`);
    if (t === 3) {
      const r = await w.locator('.mb-stage').boundingBox(); const boxes = await w.locator('.mb-card').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((b) => [b.left, b.top, b.right, b.bottom]));
      ok('A board made from a template opens showing all its cards', boxes.every(([a, b2, c, d2]) => a >= r.x - 2 && b2 >= r.y - 2 && c <= r.x + r.width + 2 && d2 <= r.y + r.height + 2));
    }
    await api('DELETE', `/moodboards/${id}`);
  }
  ok('Every template makes its cards, with every line joined', bad.length === 0, bad.join('; '));

  const real = errors.filter((e) => !/favicon|ResizeObserver|status of 422/.test(e));
  ok('No page errors', real.length === 0, real.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshot in ${S}`);
  await app.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
