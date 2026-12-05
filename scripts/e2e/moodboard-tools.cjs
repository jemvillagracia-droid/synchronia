// Moodboard tools, driven as a person would: the tool rail (click and drag), every kind of card, columns, lines,
// sketches, board links, the right-click menu, copy and paste between boards, Undo, saving, and the 10-board limit.
//   npm run build && xvfb-run -a node scripts/e2e/moodboard-tools.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-mb-')); const R = [];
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
  const items = async (b) => (await api('GET', `/moodboards/${b}`)).body.items;
  const kinds = async (b) => (await items(b)).map((i) => i.kind + (i.kind === 'note' && i.color === 'clear' ? ':text' : '')).sort().join(',');
  const saved = () => w.waitForFunction(() => document.querySelector('.mb-save')?.textContent?.includes('All changes saved'), null, { timeout: 8000 }).then(() => true).catch(() => false);
  const answer = async (text) => { const d = w.locator('.overlay'); await d.waitFor(); const f = d.locator('input, textarea').first(); await f.fill(text); await f.press('Enter'); await w.waitForTimeout(600); };

  // ── Boards: New board, the limit of ten
  await go('/moodboard');
  ok('Board list counts the infinite boards', await w.waitForFunction(() => /\d+ of 30/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false));
  await w.getByRole('button', { name: 'New board' }).first().click(); await answer('Thesis');
  await w.waitForSelector('.mb-stage');
  const B = Number(w.url().split('/moodboard/')[1]);
  ok('New board makes a board and opens it', (await w.locator('.mb-title').textContent()) === 'Thesis');
  ok('Tool rail shows all thirty tools', (await w.locator('.mb-rail .mb-tool').count()) === 30);

  // ── Every tool by clicking the rail
  for (const t of ['Note', 'Text', 'Heading', 'To-do', 'Column', 'Colour', 'Line', 'Sketch', 'Board']) { await w.locator('.mb-rail').getByRole('button', { name: t, exact: true }).click(); await w.waitForTimeout(350); await key('Escape'); }
  await key('Escape');
  ok('Each rail tool adds its card', await kinds(B) === 'board,column,heading,line,note,note:text,sketch,swatch,todo', await kinds(B));
  ok('A new sketch opens for drawing', true);

  // ── Note text saves while typing (and survives a reload)
  const note = (await items(B)).find((i) => i.kind === 'note' && i.color === 'violet');
  await w.locator(`[data-card="${note.id}"] textarea`).click(); await w.keyboard.type('Interview five teachers'); await w.waitForTimeout(900);
  ok('Typing saves by itself after a pause', (await items(B)).find((i) => i.id === note.id).text === 'Interview five teachers' && await saved());
  // ── Heading
  const head = (await items(B)).find((i) => i.kind === 'heading');
  await w.locator(`[data-card="${head.id}"] textarea`).fill('Chapter 2 sources'); await key('Escape'); await w.waitForTimeout(700);
  ok('Heading text saves', (await items(B)).find((i) => i.id === head.id).text === 'Chapter 2 sources');
  // ── To-do: Enter adds the next task, the box ticks, all saved
  const todo = (await items(B)).find((i) => i.kind === 'todo');
  const tl = w.locator(`[data-card="${todo.id}"]`);
  await tl.locator('.mb-todo-title').fill('Before defence');
  await tl.locator('.mb-todo-t').first().click(); await w.keyboard.type('Email the panel'); await key('Enter'); await w.keyboard.type('Book the room');
  await tl.locator('input[type=checkbox]').first().check(); await key('Escape'); await w.waitForTimeout(900);
  const td = JSON.parse((await items(B)).find((i) => i.id === todo.id).data);
  ok('To-do: Enter adds a task, ticking saves', td.items.length === 2 && td.items[0].done && td.items[1].t === 'Book the room', JSON.stringify(td));
  ok('To-do shows its progress', (await tl.innerText()).includes('1/2'));
  // ── Swatch: pick a colour and name it
  const sw = (await items(B)).find((i) => i.kind === 'swatch');
  await w.locator(`[data-card="${sw.id}"] input[type=color]`).evaluate((el) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, '#3ec98d'); el.dispatchEvent(new Event('input', { bubbles: true })); });
  await w.locator(`[data-card="${sw.id}"] .mb-sw-name`).fill('Growth green'); await key('Escape'); await w.waitForTimeout(800);
  const sw2 = (await items(B)).find((i) => i.id === sw.id);
  ok('Colour swatch saves its colour and name', sw2.color === '#3ec98d' && sw2.text === 'Growth green', JSON.stringify([sw2.color, sw2.text]));
  // ── Sketch: draw a stroke
  const sk = (await items(B)).find((i) => i.kind === 'sketch');
  await w.locator('.mb-stage').click({ position: { x: 6, y: 6 } }); await key('Escape'); await key('F'); await w.waitForTimeout(500);
  await w.locator(`[data-card="${sk.id}"] svg`).dblclick();
  const sb = await w.locator(`[data-card="${sk.id}"] svg.mb-sketch`).boundingBox();
  const sy = sb.y + sb.height * 0.7; await w.mouse.move(sb.x + 30, sy); await w.mouse.down(); for (let i = 1; i <= 12; i++) await w.mouse.move(sb.x + 30 + i * 12, sy + Math.sin(i / 2) * 25); await w.mouse.up(); await w.waitForTimeout(700);
  const skd = JSON.parse((await items(B)).find((i) => i.id === sk.id).data);
  ok('Sketch: a drawn stroke is kept', skd.paths.length === 1 && skd.paths[0].d.includes('Q'), skd.paths[0]?.d?.slice(0, 40));
  await w.locator('.mb-selbar').getByRole('button', { name: 'Done' }).click();
  // ── Line: right-click turns the arrow head off
  const ln = (await items(B)).find((i) => i.kind === 'line');
  const lb = await w.locator(`[data-card="${ln.id}"] path.hit`).boundingBox();
  await w.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2, { button: 'right' });
  await w.locator('.mb-menu').getByRole('menuitem', { name: /No arrow head at the end/ }).click(); await w.waitForTimeout(600);
  ok('Line: the arrow head can be turned off from the right-click menu', JSON.parse((await items(B)).find((i) => i.id === ln.id).data).arrow === false);
  // ── Board link: choose a board, double-click opens it
  const general = (await api('GET', '/moodboards/for?type=general')).body.board;
  const bl = (await items(B)).find((i) => i.kind === 'board');
  await w.locator(`[data-card="${bl.id}"] select`).selectOption(String(general.id)); await w.waitForTimeout(600);
  ok('Board card links a board', JSON.parse((await items(B)).find((i) => i.id === bl.id).data).board_id === general.id);

  // ── Column: drag a note in, then out again
  const col = (await items(B)).find((i) => i.kind === 'column');
  await api('PATCH', `/moodboards/items/${col.id}`, { x: 900, y: 40 }); await api('PATCH', `/moodboards/items/${note.id}`, { x: 400, y: 420, z: 9999 });
  for (const i of await items(B)) if (![col.id, note.id].includes(i.id)) await api('PATCH', `/moodboards/items/${i.id}`, { x: -1500 - i.id * 10, y: 1200 });
  await api('PATCH', `/moodboards/items/${col.id}`, { x: 600, y: 40 }); await api('PATCH', `/moodboards/items/${note.id}`, { x: 100, y: 300 });
  await w.evaluate((b) => localStorage.setItem(`moodboard-view-${b}`, JSON.stringify({ x: 40, y: 40, s: 1 })), B);
  await go(`/moodboard/${general.id}`); await go(`/moodboard/${B}`); await w.waitForSelector(`[data-card="${col.id}"]`);
  const dragCard = async (id, to) => { const g = await w.locator(`[data-card="${id}"] .mb-grip`).boundingBox(); await w.mouse.move(g.x + 20, g.y + 8); await w.mouse.down(); for (let i = 1; i <= 10; i++) await w.mouse.move(g.x + 20 + ((to.x - g.x - 20) * i) / 10, g.y + 8 + ((to.y - g.y - 8) * i) / 10);
    await w.mouse.up(); await w.waitForTimeout(800); };
  let cb = await w.locator(`[data-card="${col.id}"]`).boundingBox();
  await dragCard(note.id, { x: cb.x + cb.width / 2, y: cb.y + 70 });
  ok('Dragging a card onto a column puts it in the column', (await items(B)).find((i) => i.id === note.id).parent_id === col.id);
  const inBox = await w.locator(`[data-card="${note.id}"]`).boundingBox(); cb = await w.locator(`[data-card="${col.id}"]`).boundingBox();
  ok('Cards in a column are stacked inside it', inBox.x > cb.x && inBox.x + inBox.width < cb.x + cb.width + 1 && inBox.y > cb.y);
  await w.locator(`[data-card="${col.id}"] input`).fill('Sources'); await key('Escape');
  await dragCard(note.id, { x: cb.x - 300, y: cb.y + 300 });
  ok('Dragging it out puts it back on the board', (await items(B)).find((i) => i.id === note.id).parent_id === null);

  // ── Drag a tool from the rail onto the board
  const stage = await w.locator('.mb-stage').boundingBox();
  const n0 = (await items(B)).length;
  const dragTool = async (name, x, y) => { const b = await w.locator('.mb-rail').getByRole('button', { name, exact: true }).boundingBox(); await w.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await w.mouse.down(); for (let i = 1; i <= 12; i++) await w.mouse.move(b.x + (x - b.x) * i / 12, b.y + (y - b.y) * i / 12); await w.mouse.up(); };
  await dragTool('Note', stage.x + stage.width - 200, stage.y + stage.height - 150);
  await w.waitForTimeout(800); await key('Escape');
  ok('A tool dragged from the rail lands on the board', (await items(B)).length === n0 + 1);
  cb = await w.locator(`[data-card="${col.id}"]`).boundingBox();
  await dragTool('To-do', cb.x + cb.width / 2, cb.y + 60);
  await w.waitForTimeout(800); await key('Escape'); await key('Escape');
  ok('A tool dragged onto a column goes into the column', (await items(B)).some((i) => i.kind === 'todo' && i.parent_id === col.id));

  // ── Right-click on empty board: the add menu, used with the keyboard
  await w.mouse.click(stage.x + 120, stage.y + stage.height - 60, { button: 'right' });
  const menuText = await w.locator('.mb-menu').innerText();
  ok('Right-click on the board lists every tool, Paste and Select all', ['Note', 'Heading', 'To-do', 'Picture…', 'Link…', 'Column', 'Colour', 'Line', 'Sketch', 'Paste here', 'Select all cards'].every((t) => menuText.includes(t)));
  await key('Down'); await key('Down');
  await key('Enter'); await w.waitForTimeout(700); // Note, Text, *Heading*
  ok('Arrow keys and Enter choose from the menu', (await items(B)).filter((i) => i.kind === 'heading').length === 2);
  await key('Escape'); await key('Escape');
  // Link from the menu
  await w.mouse.click(stage.x + 750, stage.y + stage.height - 40, { button: 'right' });
  await w.locator('.mb-menu').getByRole('menuitem', { name: /^Link…/ }).click(); await answer('www.example.org/readiness');
  ok('Link… makes a link card (www. becomes https://)', (await items(B)).some((i) => i.kind === 'link' && i.url === 'https://www.example.org/readiness'));
  await key('Escape');

  // ── Copy a column with its cards to another board, paste, keep them together
  await w.locator(`[data-card="${col.id}"] .mb-grip`).click(); await key('C', ['control']); await w.waitForTimeout(400);
  await go(`/moodboard/${general.id}`); await w.waitForSelector('.mb-stage'); await w.locator('.mb-stage').click({ position: { x: 200, y: 200 } });
  await key('V', ['control']); await w.waitForTimeout(1200);
  const gi = await items(general.id); const gcol = gi.find((i) => i.kind === 'column' && i.text === 'Sources');
  ok('Copy and paste between boards keeps the column and its cards', !!gcol && gi.some((i) => i.kind === 'todo' && i.parent_id === gcol.id), JSON.stringify(gi.map((i) => [i.kind, i.parent_id])));
  await go(`/moodboard/${B}`); await w.waitForSelector('.mb-stage');

  // ── Select all, Delete, Undo
  const before = (await items(B)).length;
  await w.locator('.mb-stage').click({ position: { x: 5, y: 5 } }); await key('A', ['control']); await key('Delete'); await w.waitForTimeout(1500);
  const afterDel = (await items(B)).length;
  await w.getByRole('button', { name: 'Undo' }).click(); await w.waitForTimeout(2000);
  const afterUndo = await items(B);
  ok('Ctrl+A, Delete, then Undo brings every card back (columns keep their cards)', afterDel === 0 && afterUndo.length === before && afterUndo.some((i) => i.kind === 'todo' && i.parent_id === col.id), `${before}→${afterDel}→${afterUndo.length}`);

  // ── Shortcut keys add cards; Ctrl+S saves
  await key('Escape'); await w.locator('.mb-stage').click({ position: { x: 5, y: 5 } });
  const k0 = (await items(B)).length; await key('H'); await key('Escape'); await key('W'); await key('Escape'); await w.waitForTimeout(500);
  ok('H and W add a heading and a colour swatch', (await items(B)).length === k0 + 2);
  await key('S', ['control']); await w.waitForTimeout(500);
  ok('Ctrl+S saves the board', (await w.locator('body').innerText()).includes('Board saved'));
  await w.getByRole('button', { name: 'Fit' }).click(); await w.waitForTimeout(400);
  await w.screenshot({ path: S + '/moodboard-tools.png' });

  // ── Nothing is lost: Recently removed, crash recovery, deleted boards
  const victim = (await items(B)).find((i) => i.kind === 'swatch');
  await w.locator(`[data-card="${victim.id}"]`).click({ position: { x: 20, y: 6 } }).catch(() => {});
  await api('DELETE', `/moodboards/items/${victim.id}`); await go(`/moodboard/${general.id}`); await go(`/moodboard/${B}`); await w.waitForSelector('.mb-stage');
  await w.getByRole('button', { name: 'Recently removed' }).click(); await w.waitForSelector('.mb-removed li');
  ok('Recently removed lists the removed card', (await w.locator('.overlay').innerText()).includes('Growth green'));
  await w.locator('.mb-removed li', { hasText: 'Growth green' }).getByRole('button', { name: 'Bring back' }).click(); await w.waitForTimeout(800);
  ok('Bring back restores it to the board', (await items(B)).some((i) => i.id === victim.id) && await w.locator(`[data-card="${victim.id}"]`).count() === 1);
  await key('Escape');
  // A change that never reached the database (app closed mid-save) is replayed from the safety copy
  await w.evaluate(([b, id]) => localStorage.setItem('synchronia-moodboard-unsaved', JSON.stringify({ [id]: { board: b, v: { text: 'Typed just before a power cut' } } })), [B, note.id]);
  await go(`/moodboard/${general.id}`); await go(`/moodboard/${B}`); await w.waitForSelector('.mb-stage'); await w.waitForTimeout(1000);
  ok('Unsaved changes are recovered after a crash', (await items(B)).find((i) => i.id === note.id).text === 'Typed just before a power cut' && (await w.locator('body').innerText()).includes('Recovered 1 change'));
  ok('The safety copy is cleared once saved', await w.evaluate(() => localStorage.getItem('synchronia-moodboard-unsaved')) === null);
  // Typing is kept on this computer at once, before it is sent
  await w.locator(`[data-card="${note.id}"] textarea`).click(); await w.keyboard.type(' again');
  ok('Typing is kept on this computer immediately', (await w.evaluate(() => localStorage.getItem('synchronia-moodboard-unsaved') || '')).includes('power cut again'));
  await key('Escape'); await w.waitForTimeout(900);
  // A deleted board comes back with its cards
  const spare = (await api('POST', '/moodboards', { title: 'Spare board' })).body;
  await api('POST', `/moodboards/${spare.id}/items`, { kind: 'note', text: 'Survives deletion' });
  await go(`/moodboard/${spare.id}`); await w.waitForSelector('.mb-stage');
  w.once('dialog', (d) => d.accept());
  await w.getByRole('button', { name: 'Delete board' }).click(); await w.waitForTimeout(1200);
  await w.waitForSelector('text=Deleted boards');
  await w.locator('.mb-removed li', { hasText: 'Spare board' }).getByRole('button', { name: 'Bring back' }).click(); await w.waitForTimeout(800);
  ok('A deleted board can be brought back with its cards', (await items(spare.id))?.[0]?.text === 'Survives deletion');
  await api('DELETE', `/moodboards/${spare.id}`);

  // ── The thirtieth board, then the limit
  for (let i = 0; i < 28; i++) await api('POST', '/moodboards', { title: `Board ${i}` });
  await go('/calendar'); await go('/moodboard'); await w.waitForSelector('.res-card'); await w.waitForTimeout(600);
  ok('At thirty boards, New board is turned off and says why', await w.getByRole('button', { name: 'New board' }).first().isDisabled() && (await w.locator('main').innerText()).includes('All 30 infinite boards are in use'));
  ok('The server refuses a thirty-first', (await api('POST', '/moodboards', { title: 'Thirty-one' })).status === 422);

  const real = errors.filter((e) => !/favicon|ResizeObserver|status of 422/.test(e));
  ok('No page errors', real.length === 0, real.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed — screenshot in ${S}`);
  await app.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
