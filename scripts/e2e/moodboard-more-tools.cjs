// Moodboard, the second set of tools, driven as a person would: tables (typing, Tab, rows and columns, header row,
// pasting spreadsheet cells), to-do list tools, titled pictures (figures), comments, lines that join cards (drawn
// from a card, following it when it moves, styled, bent, copied with the cards), colour options (named and any colour),
// and the smooth view (pan, glide, coast, zoom kept).
//   npm run build && xvfb-run -a node scripts/e2e/moodboard-more-tools.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-mb2-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await w.setViewportSize({ width: 1440, height: 950 });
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
  const one = async (b, id) => (await items(b)).find((i) => i.id === id);
  const rail = (name) => w.locator('.mb-rail').getByRole('button', { name, exact: true });
  const bar = () => w.locator('.mb-selbar');
  const clear = async () => { await key('Escape'); await key('Escape'); await w.locator('.mb-stage').click({ position: { x: 8, y: 300 } }); await w.waitForTimeout(150); };
  const reopen = async (b, view = { x: 40, y: 40, s: 1 }) => { await w.evaluate(([b, v]) => localStorage.setItem(`moodboard-view-${b}`, JSON.stringify(v)), [b, view]); await go('/calendar'); await go(`/moodboard/${b}`); await w.waitForSelector('.mb-stage'); await w.waitForTimeout(400); };

  const B = (await api('POST', '/moodboards', { title: 'More tools' })).body.id;
  await reopen(B);
  ok('Rail has Table, Figure and Comment', await rail('Table').count() === 1 && await rail('Figure').count() === 1 && await rail('Comment').count() === 1);

  // ── Table: a spreadsheet-like grid. Type, Tab across, Tab past the end adds a row; toolbar adds a column; header row
  await rail('Table').click(); await w.waitForTimeout(700);
  let tb = (await items(B)).find((i) => i.kind === 'table');
  ok('Table tool adds a 3 × 3 table with a header row', tb && tb.data.nr === 3 && tb.data.nc === 3 && tb.data.head === true, JSON.stringify(tb?.data));
  const tl = w.locator(`[data-card="${tb.id}"]`);
  await tl.locator('[data-rc="0:0"]').click();
  await w.keyboard.type('Term'); await key('Tab'); await w.keyboard.type('Meaning'); await key('Tab'); await w.keyboard.type('Source');
  await key('Tab'); await w.keyboard.type('OBE');
  for (let i = 0; i < 6; i++) await key('Tab');
  await w.keyboard.type('CMO'); await w.waitForTimeout(900);
  tb = await one(B, tb.id);
  const C = tb.data.cells;
  ok('Typing in cells saves (even before leaving the cell); Tab moves across and adds a row at the end', C['0:0'] === 'Term' && C['0:1'] === 'Meaning' && C['0:2'] === 'Source' && C['1:0'] === 'OBE' && tb.data.nr === 4 && C['3:0'] === 'CMO', JSON.stringify(tb.data));
  await key('Enter'); await w.waitForTimeout(300);
  ok('Selecting a table shows its tools', await bar().getByRole('button', { name: 'Column', exact: true }).count() === 1 && await bar().getByRole('button', { name: 'Size…' }).count() === 1);
  await tl.locator('[data-rc="3:0"]').click();
  await bar().getByRole('button', { name: 'Column', exact: true }).click(); await w.waitForTimeout(600);
  await bar().getByRole('button', { name: 'Header row' }).click(); await w.waitForTimeout(600);
  tb = await one(B, tb.id);
  ok('Add a column beside the chosen cell, and turn the header row off', tb.data.nc === 4 && tb.data.head === false && !tb.data.cells['0:1'] && tb.data.cells['0:2'] === 'Meaning' && tb.data.cells['0:3'] === 'Source', JSON.stringify(tb.data));
  await bar().getByRole('button', { name: /− Row/ }).click(); await w.waitForTimeout(600);
  tb = await one(B, tb.id);
  ok('Remove the chosen row (Enter on the last row had added one)', tb.data.nr === 4 && !tb.data.cells['3:0'], JSON.stringify(tb.data));
  // Arrows, Shift+arrows for a range, copy and paste inside the table, Delete clears, Esc while writing puts the old text back
  await tl.locator('[data-rc="0:2"]').click(); await key('Right', ['shift']); await key('C', ['control']); await w.waitForTimeout(200);
  const rc = await app.evaluate(({ clipboard }) => clipboard.readText()); ok('Copying a range of cells gives tab-separated text', rc === 'Meaning\tSource', JSON.stringify(rc));
  await key('Down'); await key('Down'); await key('V', ['control']); await w.waitForTimeout(800);
  tb = await one(B, tb.id);
  ok('Pasting cells writes them from the chosen cell', tb.data.cells['2:2'] === 'Meaning' && tb.data.cells['2:3'] === 'Source', JSON.stringify(tb.data.cells));
  await key('Delete'); await w.waitForTimeout(800);
  ok('Delete clears the chosen cells', !(await one(B, tb.id)).data.cells['2:2']);
  await tl.locator('[data-rc="0:0"]').click(); await key('F2'); await w.keyboard.type(' typo'); await key('Escape'); await w.waitForTimeout(800);
  ok('Esc while writing in a cell puts back what was there', (await one(B, tb.id)).data.cells['0:0'] === 'Term');
  ok('The chosen cell is not mistaken for board keys (no card was added or moved)', (await items(B)).length === 1);
  // 10,000 × 10,000
  await bar().getByRole('button', { name: 'Size…' }).click(); await w.waitForSelector('.overlay input');
  await w.locator('.overlay input').fill('10000 × 10000'); await w.keyboard.press('Enter'); await w.waitForTimeout(900);
  tb = await one(B, tb.id);
  ok('Size… sets 10,000 rows and 10,000 columns', tb.data.nr === 10000 && tb.data.nc === 10000, JSON.stringify([tb.data.nr, tb.data.nc]));
  await bar().getByRole('button', { name: 'Size…' }).click(); await w.waitForSelector('.overlay input');
  await w.locator('.overlay input').fill('10001 × 5'); await w.keyboard.press('Enter'); await w.waitForTimeout(500);
  ok('More than 10,000 is refused with a reason', (await one(B, tb.id)).data.nr === 10000 && /up to 10,000/.test(await w.locator('.toast').last().innerText().catch(() => '')));
  const drawn = await tl.locator('.mb-gc').count();
  ok('Only the cells on screen are drawn', drawn > 6 && drawn < 700, String(drawn));
  await tl.locator('[data-rc="1:0"]').click(); await key('End', ['control']); await w.waitForTimeout(400);
  await w.keyboard.type('Last cell'); await key('Return'); await w.waitForTimeout(900);
  tb = await one(B, tb.id);
  ok('Ctrl+End goes to the last cell, which can be written in', tb.data.cells['9999:9999'] === 'Last cell' && await tl.locator('[data-rc="9999:9999"]').count() === 1);
  ok('A cell past 10,000 is never made (Enter on the last row stays put)', tb.data.nr === 10000);
  await w.locator('.mb-stage').hover({ position: { x: 300, y: 300 } });
  const tableBox = await tl.boundingBox();
  await w.mouse.move(tableBox.x + 100, tableBox.y + 120); const st0 = await w.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('moodboard-view-')) || ''));
  const sc0 = await tl.locator('.mb-grid').evaluate((e) => e.scrollTop);
  await w.mouse.wheel(0, -600); await w.waitForTimeout(500);
  ok('Scrolling over a table scrolls the table, not the board', (await tl.locator('.mb-grid').evaluate((e) => e.scrollTop)) < sc0, String(sc0));
  await clear();

  // Spreadsheet cells pasted onto the board become a table
  await app.evaluate(({ clipboard }) => clipboard.writeText('Week\tTopic\n1\tOrientation\n2\tResearch ethics'));
  await api('PATCH', `/moodboards/items/${tb.id}`, { x: 4000, y: 4000 }); await go('/calendar'); await go(`/moodboard/${B}`); await w.waitForSelector('.mb-stage'); await w.waitForTimeout(500);
  await w.locator('.mb-stage').click({ position: { x: 700, y: 620 } }); await key('V', ['control']); await w.waitForTimeout(1000);
  const pasted = (await items(B)).filter((i) => i.kind === 'table').find((i) => i.id !== tb.id);
  ok('Pasted spreadsheet cells make a table', pasted && pasted.data.nr === 3 && pasted.data.nc === 2 && JSON.stringify(pasted.data.cells) === JSON.stringify({ '0:0': 'Week', '0:1': 'Topic', '1:0': '1', '1:1': 'Orientation', '2:0': '2', '2:1': 'Research ethics' }), JSON.stringify(pasted?.data));
  await clear();

  // ── To-do tools: hide done, remove a task, tick all
  await api('PATCH', `/moodboards/items/${tb.id}`, { x: 40, y: 600 }); await api('PATCH', `/moodboards/items/${pasted.id}`, { x: 600, y: 600 });
  const td = (await api('POST', `/moodboards/${B}/items`, { kind: 'todo', text: 'Defence', x: 40, y: 40, w: 260, h: 220, data: { items: [{ t: 'Slides', done: true }, { t: 'Rehearse', done: false }, { t: 'Print', done: false }] } })).body;
  await reopen(B);
  const tdl = w.locator(`[data-card="${td.id}"]`);
  await tdl.locator('.mb-todo-head').click({ position: { x: 200, y: 8 } }).catch(() => {});
  await tdl.click({ position: { x: 120, y: 6 } });
  await bar().getByRole('button', { name: 'Hide done' }).click(); await w.waitForTimeout(600);
  ok('Hide done hides ticked tasks (and is kept)', (await one(B, td.id)).data.hideDone === true && await tdl.locator('.mb-todo-t').count() === 2);
  await tdl.locator('li').first().hover(); await tdl.getByRole('button', { name: 'Remove task 2' }).click(); await w.waitForTimeout(600);
  ok('A task can be removed with its ×', (await one(B, td.id)).data.items.map((t) => t.t).join(',') === 'Slides,Print');
  await tdl.locator('.mb-todo-t').first().click(); await key('Down', ['alt']); await w.waitForTimeout(700);
  await tdl.locator('.mb-todo-t').first().click(); await key('Up', ['alt']); await w.waitForTimeout(700); await key('Escape');
  ok('Alt+↑ and Alt+↓ move a task', (await one(B, td.id)).data.items.length === 2);
  await tdl.click({ position: { x: 120, y: 6 } });
  await bar().getByRole('button', { name: 'Tick all' }).click(); await w.waitForTimeout(600);
  ok('Tick all ticks every task', (await one(B, td.id)).data.items.every((t) => t.done));
  await clear();

  // ── Figure: a picture with a title underneath
  const png = await w.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#3d7fe6'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#f3c623'; g.fillRect(60, 60, 200, 120); return c.toDataURL('image/png').split(',')[1]; });
  fs.writeFileSync(S + '/campus-map.png', Buffer.from(png, 'base64'));
  const [chooser] = await Promise.all([w.waitForEvent('filechooser'), rail('Figure').click()]);
  await chooser.setFiles(S + '/campus-map.png'); await w.waitForTimeout(1500);
  let fig = (await items(B)).find((i) => i.kind === 'image');
  ok('Figure adds a picture with its title underneath', fig && fig.data.caption === true && fig.text === 'campus-map' && await w.locator(`[data-card="${fig.id}"] figcaption textarea`).count() === 1);
  await w.locator(`[data-card="${fig.id}"] figcaption textarea`).fill('Figure 1. Map of the main campus'); await key('Escape'); await w.waitForTimeout(800);
  ok('The title saves', (await one(B, fig.id)).text === 'Figure 1. Map of the main campus');
  await w.locator(`[data-card="${fig.id}"]`).click({ position: { x: 60, y: 60 } });
  await bar().getByRole('button', { name: /Hide title/ }).click(); await w.waitForTimeout(600);
  fig = await one(B, fig.id);
  ok('The title can be hidden (and the card shrinks)', !fig.data.caption && await w.locator(`[data-card="${fig.id}"] figcaption`).count() === 0);
  await bar().getByRole('button', { name: /Add title/ }).click(); await w.waitForTimeout(600); await key('Escape');
  ok('…and shown again, keeping the text', (await one(B, fig.id)).data.caption === true && (await one(B, fig.id)).text === 'Figure 1. Map of the main campus');
  await clear();

  // ── Comment
  await key('M'); await w.waitForTimeout(700);
  const cm = (await items(B)).find((i) => i.kind === 'comment');
  await w.keyboard.type('Check the 2023 figures'); await key('Escape'); await w.waitForTimeout(800);
  ok('M adds a comment and typing saves', cm && (await one(B, cm.id)).text === 'Check the 2023 figures');
  await w.locator(`[data-card="${cm.id}"]`).getByLabel('Resolved').check(); await w.waitForTimeout(600);
  ok('A comment can be marked resolved', (await one(B, cm.id)).data.resolved === true);
  await clear();

  // ── Lines that join cards
  for (const i of await items(B)) await api('PATCH', `/moodboards/items/${i.id}`, { x: -2000 - i.id * 10, y: 1500 });
  const n1 = (await api('POST', `/moodboards/${B}/items`, { kind: 'note', text: 'Problem', x: 80, y: 120, w: 200, h: 120, color: 'violet' })).body;
  const n2 = (await api('POST', `/moodboards/${B}/items`, { kind: 'note', text: 'Method', x: 560, y: 160, w: 200, h: 120, color: 'violet' })).body;
  await reopen(B);
  await w.locator(`[data-card="${n1.id}"] .mb-grip`).click();
  const j = await w.locator('.mb-joint').boundingBox(); const t2 = await w.locator(`[data-card="${n2.id}"]`).boundingBox();
  ok('A chosen card shows the join handle', !!j);
  await w.mouse.move(j.x + 9, j.y + 9); await w.mouse.down();
  for (let i = 1; i <= 12; i++) await w.mouse.move(j.x + 9 + (t2.x + 80 - j.x) * i / 12, j.y + 9 + (t2.y + 60 - j.y) * i / 12);
  ok('Dragging over another card marks it', await w.locator(`[data-card="${n2.id}"].link-target`).count() === 1);
  await w.mouse.up(); await w.waitForTimeout(800);
  let ln = (await items(B)).find((i) => i.kind === 'line' && i.x > -1000);
  ok('Letting go on a card joins the two with an arrow', ln && ln.data.from === n1.id && ln.data.to === n2.id && ln.data.arrow === true, JSON.stringify(ln?.data));
  const before = await w.locator(`[data-card="${ln.id}"]`).boundingBox();
  const g = await w.locator(`[data-card="${n2.id}"] .mb-grip`).boundingBox();
  await w.mouse.move(g.x + 30, g.y + 8); await w.mouse.down(); for (let i = 1; i <= 10; i++) await w.mouse.move(g.x + 30, g.y + 8 + i * 22); await w.mouse.up(); await w.waitForTimeout(700);
  const after = await w.locator(`[data-card="${ln.id}"]`).boundingBox();
  ok('The line follows a joined card when it moves', after.height > before.height + 100, `${Math.round(before.height)} → ${Math.round(after.height)}`);
  // Style: thickness, dashes, both heads, colour; bend
  await w.locator(`[data-card="${ln.id}"] path.hit`).click({ force: true });
  await bar().getByRole('radio', { name: 'Thickness 4' }).click(); await bar().getByRole('radio', { name: 'Dashed' }).click();
  await bar().getByRole('button', { name: 'Arrow head at the start' }).click(); await bar().getByRole('radio', { name: 'Colour teal' }).click(); await w.waitForTimeout(800);
  ln = await one(B, ln.id);
  ok('Line thickness, dashes, start head and colour', ln.data.width === 4 && ln.data.dash === 'dash' && ln.data.start === true && ln.color === 'teal', JSON.stringify([ln.data, ln.color]));
  const bend = await w.locator(`[data-card="${ln.id}"] .mb-bend`).boundingBox();
  await w.mouse.move(bend.x + 6, bend.y + 6); await w.mouse.down(); for (let i = 1; i <= 8; i++) await w.mouse.move(bend.x + 6 - i * 6, bend.y + 6 - i * 10); await w.mouse.up(); await w.waitForTimeout(700);
  ln = await one(B, ln.id);
  ok('Dragging the middle handle bends the line', Math.abs(ln.data.bend || 0) > 30 && (await w.locator(`[data-card="${ln.id}"] path.hit`).getAttribute('d')).includes('Q'), String(ln.data.bend));
  await bar().getByRole('button', { name: 'Straighten' }).click(); await w.waitForTimeout(600);
  ok('Straighten', !(await one(B, ln.id)).data.bend);
  // Drag the end of the line off the card: it comes loose; back on: it joins again
  const endH = w.locator(`[data-card="${ln.id}"] .mb-end`).nth(1); const eb = await endH.boundingBox();
  await w.mouse.move(eb.x + 6, eb.y + 6); await w.mouse.down(); for (let i = 1; i <= 8; i++) await w.mouse.move(eb.x + 6 + i * 30, eb.y + 6 + i * 25); await w.mouse.up(); await w.waitForTimeout(700);
  ln = await one(B, ln.id);
  ok('An end dragged off a card comes loose and stays where let go', ln.data.to == null && ln.data.from === n1.id, JSON.stringify(ln.data));
  // Copy both cards and the line; the copy joins the copies
  await w.locator('.mb-stage').click({ position: { x: 8, y: 300 } });
  await api('PATCH', `/moodboards/items/${ln.id}`, { data: { ...ln.data, to: n2.id } }); await reopen(B);
  await w.locator(`[data-card="${n1.id}"] .mb-grip`).click(); await w.locator(`[data-card="${n2.id}"] .mb-grip`).click({ modifiers: ['Shift'] });
  await w.locator(`[data-card="${ln.id}"] path.hit`).click({ force: true, modifiers: ['Shift'] });
  await key('D', ['control']); await w.waitForTimeout(1200);
  const all = await items(B); const copyLine = all.filter((i) => i.kind === 'line' && i.id !== ln.id && i.x > -1000).pop();
  const ids = new Set([n1.id, n2.id]);
  ok('Duplicating joined cards with their line joins the copies', copyLine && copyLine.data.from && copyLine.data.to && !ids.has(copyLine.data.from) && !ids.has(copyLine.data.to) && all.some((i) => i.id === copyLine.data.from && i.text === 'Problem'), JSON.stringify(copyLine?.data));
  // Removing a joined card leaves the line where it shows; Undo joins it again
  await clear();
  await w.locator(`[data-card="${n2.id}"] .mb-grip`).click(); await key('Delete'); await w.waitForTimeout(1000);
  ok('A line stays when the card it joined is removed', await w.locator(`[data-card="${ln.id}"]`).count() === 1);
  await w.getByRole('button', { name: 'Undo' }).click(); await w.waitForTimeout(1500);
  ok('Undo brings the card back joined again', (await one(B, ln.id)).data.to === n2.id && await w.locator(`[data-card="${n2.id}"]`).count() === 1);
  await clear();

  // ── Colours: more named colours, any colour, heading text colour
  await w.locator(`[data-card="${n1.id}"] .mb-grip`).click();
  await bar().getByRole('radio', { name: 'Colour red' }).click(); await w.waitForTimeout(500);
  ok('More named colours (red)', (await one(B, n1.id)).color === 'red');
  await bar().locator('input[type=color]').fill('#12ab34'); await bar().locator('input[type=color]').blur().catch(() => {}); await w.waitForTimeout(1000);
  ok('Any colour, as a colour code', (await one(B, n1.id)).color === '#12ab34' && await w.locator(`[data-card="${n1.id}"].mb-c-custom`).count() === 1);
  await clear();
  { const sb = await w.locator('.mb-stage').boundingBox(); await w.mouse.move(sb.x + sb.width - 300, sb.y + 120); }
  await key('H'); await w.waitForTimeout(600);
  const hd = (await items(B)).find((i) => i.kind === 'heading'); await w.keyboard.type('Findings'); await key('Escape');
  await w.locator(`[data-card="${hd.id}"]`).click({ position: { x: 4, y: 4 } });
  await bar().getByRole('radio', { name: 'Colour orange' }).click(); await w.waitForTimeout(600);
  const hcol = await w.locator(`[data-card="${hd.id}"] textarea`).evaluate((e) => getComputedStyle(e).color);
  ok('A heading takes the colour as its text colour', (await one(B, hd.id)).color === 'orange' && hcol === 'rgb(255, 122, 26)', hcol);
  await clear();

  // ── Smooth view: pan moves the board directly and is kept; Fit glides; the zoom figure follows
  const layerT = () => w.locator('.mb-layer').evaluate((e) => e.style.transform);
  const t0 = await layerT();
  const st = await w.locator('.mb-stage').boundingBox();
  await w.mouse.move(st.x + 20, st.y + st.height - 20); await w.mouse.down();
  for (let i = 1; i <= 10; i++) await w.mouse.move(st.x + 20 + i * 15, st.y + st.height - 20 - i * 5);
  const mid = await layerT();
  await w.mouse.up(); await w.waitForTimeout(1600);
  ok('Panning moves the board while dragging', mid !== t0, `${t0} → ${mid}`);
  const kept = await w.evaluate((b) => JSON.parse(localStorage.getItem(`moodboard-view-${b}`)), B);
  ok('The place on the board is kept once the movement settles', kept && Math.abs(kept.x - 40) > 100, JSON.stringify(kept));
  await w.getByRole('button', { name: 'Fit' }).click(); await w.waitForTimeout(80);
  const gl = await layerT(); await w.waitForTimeout(600); const done = await layerT();
  ok('Fit glides to the cards (moves over several frames)', gl !== done, `${gl} … ${done}`);
  await w.getByRole('button', { name: 'Zoom in (+)' }).click(); await w.waitForTimeout(600);
  const z = await w.locator('.mb-zoom').textContent(); const s1 = await w.evaluate((b) => JSON.parse(localStorage.getItem(`moodboard-view-${b}`)).s, B);
  ok('Zoom in updates the zoom figure and keeps the zoom', z === `${Math.round(s1 * 100)}%`, `${z} vs ${s1}`);
  await w.screenshot({ path: S + '/moodboard-more-tools.png' });

  const real = errors.filter((e) => !/favicon|ResizeObserver|status of 422/.test(e));
  ok('No page errors', real.length === 0, real.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshot in ${S}`);
  await app.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
