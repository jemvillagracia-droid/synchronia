// UHD QA: the Research Development screens in the real app with a 100,000-entry research library.
// Seeds the database directly (fast), then times app start-up and each Research screen, with screenshots.
//   npm run build && xvfb-run -a node scripts/qa/research-ui-scale.cjs <shots-dir> [entries]
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path'); const { DatabaseSync } = require('node:sqlite');
const OUT = path.resolve(process.argv[2] || 'research-ui-shots'); fs.mkdirSync(OUT, { recursive: true });
const N = Number(process.argv[3] || 100000);
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-rui-'));
const launch = () => _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S, SYNCHRONIA_DOWNLOAD_DIR: S }, timeout: 180000 });
(async () => {
  let app = await launch(); let w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 90000 }); await app.close();
  const db = new DatabaseSync(path.join(S, 'synchronia.db')); const uid = db.prepare('SELECT id FROM users LIMIT 1').get().id;
  const W = ['learning analytics', 'formative assessment', 'Ñoño pedagogy', 'outcomes-based education', 'teacher efficacy', 'blended learning', '日本語 corpus', 'rubric reliability', 'student engagement', 'curriculum mapping'];
  const STAGES = ['idea', 'question', 'proposal', 'data_collection', 'analysis', 'writing', 'completed'];
  const nP = Math.round(N * 0.4), nL = Math.round(N * 0.35), nM = N - nP - nL; const t0 = Date.now();
  db.exec('BEGIN');
  const ip = db.prepare('INSERT INTO research_projects (user_id, title, stage, research_area, tags) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < nP; i++) ip.run(uid, `${W[i % 10]} study ${i}`, STAGES[i % 7], W[(i * 3) % 10], W[(i * 7) % 10]);
  const il = db.prepare('INSERT INTO literature (user_id, title, authors, year, theme) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < nL; i++) il.run(uid, `${W[i % 10]}: evidence from cohort ${i}`, `Santos, M.; Cruz, J. ${i}`, String(1995 + (i % 30)), W[(i * 3) % 10]);
  const firstP = db.prepare('SELECT MIN(id) m FROM research_projects').get().m;
  const im = db.prepare('INSERT INTO research_milestones (user_id, project_id, title, status, due_date) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < nM; i++) im.run(uid, firstP + (i % nP), `Milestone ${i}`, i % 3 ? 'pending' : 'done', `2027-0${1 + (i % 9)}-1${i % 9}`);
  db.exec('COMMIT'); db.close();
  console.log(`seeded ${nP} projects, ${nL} references, ${nM} milestones in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const ts = Date.now(); app = await launch(); w = await app.firstWindow(); await w.setViewportSize({ width: 1440, height: 900 });
  await w.waitForSelector('.eva-status', { timeout: 180000 }); console.log(`app start-up with the large library: ${((Date.now() - ts) / 1000).toFixed(1)}s`);
  const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
  const go = (r) => w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r);
  const timed = async (label, route, sel, shot) => {
    const s = Date.now(); await go(route); await w.waitForSelector(sel, { timeout: 60000 }); await w.waitForTimeout(150);
    const ms = Date.now() - s; const longTask = await w.evaluate(() => new Promise((res) => { const t = performance.now(); requestAnimationFrame(() => res(performance.now() - t)); }));
    console.log(`${label.padEnd(36)} ${String(ms).padStart(6)} ms to show · next frame ${longTask.toFixed(0)} ms`); await w.screenshot({ path: path.join(OUT, shot) }); return ms;
  };
  const r = [];
  r.push(await timed('Research dashboard', '/research', '.res-board .res-card', 'research-dashboard.png'));
  r.push(await timed('Projects tab (first 60 of 40,000)', '/research?tab=projects', '.res-grid .res-card', 'research-projects.png'));
  const cards = await w.locator('.res-grid .res-card').count(); const total = await w.locator('text=/Showing [\\d,]+ of [\\d,]+/').textContent();
  console.log(`  cards drawn: ${cards} · ${total}`);
  let s = Date.now(); await w.getByRole('button', { name: /Show \d+ more/ }).click(); await w.waitForFunction((n) => document.querySelectorAll('.res-grid .res-card').length > n, cards); console.log(`  Show more: ${Date.now() - s} ms`);
  s = Date.now(); await w.getByLabel('Search projects').fill('pedagogy study 3999'); await w.waitForFunction(() => /Showing \d+ of \d+$/.test(document.body.innerText.match(/Showing [\d,]+ of [\d,]+/)?.[0] || '') && document.querySelectorAll('.res-grid .res-card').length < 60); console.log(`  search: ${Date.now() - s} ms`);
  await w.screenshot({ path: path.join(OUT, 'research-projects-search.png') });
  r.push(await timed('Board "See all" → stage list', '/research?tab=projects&stage=writing', '.res-grid .res-card', 'research-stage.png'));
  r.push(await timed('Literature review (35,000 refs)', '/research?tab=literature', '.res-matrix tbody tr', 'research-literature.png'));
  console.log(`  literature notice: ${await w.locator('text=/Showing the newest/').textContent().catch(() => 'none')}`);
  r.push(await timed('A project workspace', `/research/projects/${firstP}`, 'h1', 'research-project.png'));
  r.push(await timed('Command deck', '/', '.eva-status', 'command-deck.png'));
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors or server errors');
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); fs.rmSync(S, { recursive: true, force: true });
  process.exit(errors.length || r.some((ms) => ms > 5000) ? 1 : 0);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
