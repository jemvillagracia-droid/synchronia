// Crash recovery: the window's page is crashed on purpose while forms hold unsaved text. The desktop shell reloads it,
// says it recovered, and offers the text back; saved records are untouched. A hung page can be reloaded, a crash loop
// stops and asks, and the whole app can be killed and restarted without losing saved work or drafts.
//   npm run build && xvfb-run -a node scripts/e2e/crash-recovery.cjs   (Linux; on Windows omit xvfb-run)
//
// Playwright cannot follow a page through a renderer crash, so the page is driven through Electron itself
// (webContents.executeJavaScript), which survives it.
process.on('uncaughtException', (e) => { if (!/Target crashed/.test(e.message)) { console.log('fatal', e.message); process.exit(2); } });
process.on('unhandledRejection', (e) => { if (!/Target crashed/.test(String(e && e.message))) { console.log('fatal', String(e && e.message)); process.exit(2); } });
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path'); const os = require('os');
const S = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-crash-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x && !c ? '  ' + x : ''}`); };
const DATA = path.join(S, 'data'); const LOG = path.join(DATA, 'logs', 'crashes.log');
const readLog = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const launch = () => _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: DATA }, timeout: 300000 });

let app;
const js = (src) => app.evaluate(({ BrowserWindow }, src) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.executeJavaScript(src, true), src);
const waitFor = async (cond, ms = 30000) => { const end = Date.now() + ms; for (;;) { if (await js(`(()=>{try{return !!(${cond})}catch{return false}})()`).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(250); } };
const api = (m, u, b) => js(`fetch('/api${u}', { method: '${m}', headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }${b ? `, body: ${JSON.stringify(JSON.stringify(b))}` : ''} }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))`);
const go = (r) => js(`history.pushState({}, '', ${JSON.stringify(r)}); dispatchEvent(new PopStateEvent('popstate')); true`);
const field = (scope, label) => `([...document.querySelectorAll('${scope} label.field')].find((l) => ${label}.test(l.querySelector('.label')?.textContent || ''))?.querySelector('input, textarea'))`;
// Type into a field (React-controlled inputs need the native value setter).
const typeInto = (el, value) => js(`(() => { const el = ${el}; if (!el) return false;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const click = (scope, name) => js(`(() => { const b = [...document.querySelectorAll('${scope} button')].find((x) => ${name}.test((x.getAttribute('aria-label') || x.textContent || '').trim())); if (!b) return false; b.click(); return true; })()`);
const text = (sel) => js(`[...document.querySelectorAll('${sel}')].map((e) => e.innerText).join(' | ')`);
const escape = () => js("document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) ?? document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
const crash = async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.forcefullyCrashRenderer());
  await sleep(1200);
  const back = await waitFor("document.querySelector('.eva-status')", 60000);
  await js("window.__errors = []; addEventListener('error', (e) => window.__errors.push(e.message)); true").catch(() => {});
  return back;
};
const allErrors = [];
const collectErrors = async () => { allErrors.push(...(await js('window.__errors || []').catch(() => []))); };

(async () => {
  app = await launch(); const w = await app.firstWindow(); await w.setViewportSize({ width: 1440, height: 900 }); await w.waitForSelector('.eva-status', { timeout: 300000 });
  await js("window.__errors = []; addEventListener('error', (e) => window.__errors.push(e.message)); true");
  await api('PUT', '/profile', { full_name: 'Maria Santos' });
  const saved = (await api('POST', '/records/trainings', { title: 'OBE Syllabus Workshop', hours: 16, start_date: '2026-11-20' })).body;

  // 1. A new record with unsaved text, then a crash
  await go('/?new=trainings'); await waitFor("document.querySelector('.drawer form')");
  await typeInto(field('.drawer', '/title/i'), 'Leadership seminar for chairs'); await sleep(900);
  ok('Typing keeps a draft in the database', (await api('GET', '/drafts/record:trainings:new')).body?.data?.title === 'Leadership seminar for chairs');
  await collectErrors();
  ok('After a crash the window comes back on its own', await crash());
  await waitFor("/recovered from a crash/i.test(document.body.innerText)", 10000);
  const t1 = await text('.toast');
  ok('It says it recovered and that saved work is safe', /recovered from a crash\. Everything you saved is safe/i.test(t1), t1);
  ok('It names the unsaved form', /Unsaved text was kept: Professional Development/.test(t1), t1);
  ok('Saved records are untouched', (await api('GET', `/records/trainings/${saved.id}`)).body?.title === 'OBE Syllabus Workshop');
  ok('The crash is written to the crash log', /window crashed|window killed/.test(readLog()), readLog());

  await click('.toast', '/^Open Professional Development/');
  ok('Opening it from the message offers the unsaved changes back', await waitFor("/Unsaved changes found/.test(document.querySelector('.drawer .draft-banner')?.innerText || '')"));
  await click('.draft-banner', '/^Restore$/'); await sleep(300);
  ok('Restore puts the text back in the form', await js(`${field('.drawer', '/title/i')}?.value`) === 'Leadership seminar for chairs');
  await js("document.querySelector('#record-form').requestSubmit(); true"); await sleep(1200);
  const list = (await api('GET', '/records/trainings?limit=50')).body.items.map((x) => x.title);
  ok('Saving it creates the record', list.includes('Leadership seminar for chairs'), list.join(', '));
  ok('Saving removes the draft', (await api('GET', '/drafts/record:trainings:new')).body === null);
  await escape(); await sleep(300);

  // 2. Editing a saved record, then a crash; this time the draft is discarded
  await go(`/?open=trainings:${saved.id}`);
  await waitFor("[...document.querySelectorAll('.drawer button')].some((b) => /^Edit$/.test(b.textContent.trim()))");
  await click('.drawer', '/^Edit$/'); await waitFor("document.querySelector('.drawer form')");
  await typeInto(field('.drawer', '/title/i'), 'OBE Syllabus Workshop (edited)'); await sleep(900);
  ok('Editing a saved record keeps a draft too', (await api('GET', `/drafts/record:trainings:${saved.id}`)).body?.data?.title === 'OBE Syllabus Workshop (edited)');
  await collectErrors(); await crash();
  await go(`/?open=trainings:${saved.id}`);
  ok('Reopening the record offers its unsaved changes back', await waitFor("document.querySelector('.drawer .draft-banner')"));
  await click('.draft-banner', '/^Discard$/'); await sleep(600);
  ok('Discard removes the draft and keeps the saved record', (await api('GET', `/drafts/record:trainings:${saved.id}`)).body === null && (await api('GET', `/records/trainings/${saved.id}`)).body.title === 'OBE Syllabus Workshop');
  ok('…and the banner goes away', !(await js("!!document.querySelector('.draft-banner')")));
  await escape(); await sleep(300);

  // 3. Gestalt Insight text comes back on its own
  await click('body', '/^Gestalt$/'); await waitFor("document.querySelector('.gi [data-autofocus]')");
  await typeInto("document.querySelector('.gi [data-autofocus]')", 'Ask the dean about the research fund'); await sleep(900);
  await collectErrors(); await crash();
  await click('body', '/^Gestalt$/'); await waitFor("document.querySelector('.gi [data-autofocus]')"); await sleep(900);
  ok('Gestalt Insight brings the unsaved text back', await js("document.querySelector('.gi [data-autofocus]').value") === 'Ask the dean about the research fund');
  ok('…and says so', await js("!!document.querySelector('.gi-restored')"));
  await js('window.confirm = () => true; true'); await click('.gi', '/^Close$/'); await sleep(700);
  ok('Closing and discarding removes that draft', (await api('GET', '/drafts/gestalt')).body === null);
  await js('delete window.confirm; true');

  // 4. Passwords and other secret fields never go into a draft
  const schema = (await api('GET', '/schema')).body;
  const secretType = Object.keys(schema).find((t) => Object.values(schema[t].fields || {}).some((f) => f.type === 'secret'));
  if (secretType) {
    await go(`/?new=${secretType}`); await waitFor("document.querySelector('.drawer form')");
    await js(`(() => { for (const el of document.querySelectorAll('.drawer form input')) { if (!['text', 'password', ''].includes(el.type)) continue;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, el.type === 'password' ? 's3cret-pass' : 'Portal'); el.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
    await sleep(900);
    const d = (await api('GET', `/drafts/record:${secretType}:new`)).body;
    ok(`A secret field (${secretType}) is never stored in a draft`, !!d && !JSON.stringify(d.data).includes('s3cret-pass'), JSON.stringify(d));
    await api('DELETE', `/drafts/record:${secretType}:new`);
    await js('window.confirm = () => true; true'); await escape(); await sleep(400); await js('delete window.confirm; true');
  } else ok('A record type with a secret field exists to test', false);

  // 5. A page that stops answering can be reloaded from the "not responding" prompt
  await collectErrors();
  // Answer "Reload the window" to the hang prompt and "Try again" to the crash-loop prompt (counted for step 6).
  await app.evaluate(({ dialog }) => { globalThis.__asked = 0; dialog.showMessageBoxSync = (_w, o) => { if (/not responding/.test(o.title)) return 1; globalThis.__asked++; return 0; }; });
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.emit('unresponsive'); });
  await sleep(1500);
  ok('A hung window is reloaded when asked', /not responding, reloaded/.test(readLog()) && await waitFor("document.querySelector('.eva-status')", 60000));
  await js("window.__errors = []; addEventListener('error', (e) => window.__errors.push(e.message)); true").catch(() => {});

  // 6. A crash loop stops and asks instead of reloading forever
  const toasts = [];
  for (let i = 0; i < 4; i++) { await crash(); await waitFor("/crash/i.test(document.querySelector('.toast')?.innerText || '')", 8000); toasts.push(await text('.toast')); }
  const still = toasts.find((t) => /still crashing: the window crashed \d+ times in the last minute/i.test(t));
  ok('Repeated crashes are noted: "SYNCHRONIA is still crashing"', !!still, toasts.join(' || '));
  ok('…with a button to System Check', /Open System Check/i.test(still || ''), still);
  ok('The status bar notes it too', /STILL CRASHING · \d+ TODAY/.test(await text('.statusbar')), await text('.statusbar'));
  await click('.toast', '/^Open System Check$/');
  ok('System Check lists the crashes', await waitFor("/Still crashing: \\d+ crashes in the last 7 days/.test(document.body.innerText)", 30000), (await text('main')).slice(0, 300));
  const asked = await app.evaluate(() => globalThis.__asked);
  ok('Repeated crashes within a minute stop the loop and ask (Try again / Quit)', asked >= 1, `asked ${asked}`);
  ok('After "Try again" the window works', await waitFor("document.querySelector('.statusbar') && document.querySelector('main')"));

  // 7. The whole app is killed: saved records and drafts are still there on the next start
  await go('/?new=trainings'); await waitFor("document.querySelector('.drawer form')");
  await typeInto(field('.drawer', '/title/i'), 'Typed just before a power cut'); await sleep(900);
  await collectErrors();
  app.process().kill('SIGKILL'); await sleep(1500);
  for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) fs.rmSync(path.join(os.homedir(), '.config', 'SYNCHRONIA', f), { force: true });
  app = await launch(); const w2 = await app.firstWindow(); await w2.waitForSelector('.eva-status', { timeout: 300000 });
  const after = (await api('GET', '/records/trainings?limit=50')).body.items.map((x) => x.title);
  ok('After the app is killed, every saved record is there', after.includes('OBE Syllabus Workshop') && after.includes('Leadership seminar for chairs'), after.join(', '));
  ok('…and the draft typed just before is still offered', (await api('GET', '/drafts/record:trainings:new')).body?.data?.title === 'Typed just before a power cut');
  const st = (await api('GET', '/system/status')).body;
  ok('The database checks out on the next start', st?.integrity === 'ok', JSON.stringify(st).slice(0, 300));

  ok('No page errors', !allErrors.length, allErrors.slice(0, 3).join(' | '));
  const pass = R.filter(Boolean).length; console.log(`\n${pass}/${R.length} checks passed`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  fs.rmSync(S, { recursive: true, force: true });
  process.exit(pass === R.length ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message.split('\n').slice(0, 6).join('\n')); process.exit(2); });
