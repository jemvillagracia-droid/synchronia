// The CV preview keeps working after the portfolio changes, even when Windows has cleared the temporary folder or the
// hidden print window has crashed, in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/cv-preview-recovery.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-cvprev-')); const R = [];
const ok = (n, c, d = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : `  ${d}`}`); };
(async () => {
  fs.mkdirSync(S + '/tmp');
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data', TMPDIR: S + '/tmp', TEMP: S + '/tmp', TMP: S + '/tmp' } });
  const log = []; app.process().stderr.on('data', (b) => log.push(String(b)));
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 }); w.setDefaultTimeout(10000);
  const api = (m, u, x) => w.evaluate(async ([m, u, x]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: x ? JSON.stringify(x) : undefined }); return r.json(); }, [m, u, x]);
  const prev = (id, mode = 'visual') => w.evaluate(async ([id, mode]) => { const r = await fetch(`/api/cv/${id}/preview.pdf?mode=${mode}`); return r.ok ? `ok ${(await r.arrayBuffer()).byteLength > 1000}` : `${r.status} ${await r.text()}`; }, [id, mode]);
  await api('PUT', '/profile', { full_name: 'Sample Person' });
  const lic = await api('POST', '/records/licenses', { license_type: 'Licensed Professional Teacher (LPT)', issuing_authority: 'PRC', registration_date: '2025' });
  const cv = await api('POST', '/cv', { name: 'Academic', cv_type: 'portfolio' });
  ok('The preview renders', await prev(cv.id) === 'ok true', await prev(cv.id));
  let n = 0; const edit = () => api('PATCH', `/records/licenses/${lic.id}`, { issuing_authority: `PRC ${++n}` });

  // Every portfolio type, with full, month-only, year-only and empty dates
  const schema = await api('GET', '/schema'); const bad = []; const add = [];
  for (const t of ['education', 'licenses', 'employment', 'appointments', 'trainings', 'awards', 'memberships', 'committees', 'portfolio_entries', 'publications', 'presentations', 'research_projects', 'extension_projects'])
    for (const day of ['2024-03-05', '2024-03', '2024', null]) {
      const body = {};
      for (const [k, f] of Object.entries(schema[t].fields)) {
        if (f.type === 'date') { if (day && (f.partial || day.length === 10)) body[k] = day; } else if (f.type === 'text') body[k] = f.max && f.max < 30 ? 'x1' : `“${k}” ñ & <b> 😀\n- second`; else if (f.type === 'int' || f.type === 'real') body[k] = f.min || 1;
        else if (f.type === 'enum') body[k] = k === 'verification' ? 'self_reported' : f.values[0];
      }
      for (let i = 0; i < 6; i += 1) { const r = await api('POST', `/records/${t}`, body); if (r.id) { add.push([t, day, r]); break; } if (!r.details && !/duplicate/.test(r.error)) { bad.push(`${t} ${day} ${r.error}`); break; } for (const k of Object.keys(r.details || {})) delete body[k]; if (/duplicate/.test(r.error)) { const k = schema[t].title; body[k] = `${body[k] || t} ${day || "undated"} ${i}`; if (body.registration_number) body.registration_number = `L${day || ''}${i}`; if (body.doi) body.doi = `10.1/${day || ''}${i}`; continue; } if (i === 5) bad.push(`${t} ${day} ${JSON.stringify(r)}`); }
    }
  ok(`Every portfolio type could be added (${add.length})`, add.length === 52, bad.slice(0, 4).join(' | '));
  await api('POST', `/cv/${cv.id}/sync`, {});
  ok('The preview renders with every type of record', await prev(cv.id) === 'ok true' && await prev(cv.id, 'ats') === 'ok true', await prev(cv.id));
  const html = await w.evaluate(async (id) => (await fetch(`/api/cv/${id}/html`)).text(), cv.id);
  ok('No date reads “undefined” or “null”', !/undefined|NaN|\bnull\b/.test(html), (/[^]{60}(undefined|NaN|\bnull\b)[^]{20}/.exec(html) || [''])[0]);
  await api('DELETE', `/records/trainings/${add.find((a) => a[0] === 'trainings')[2].id}`);
  ok('…and after one is deleted', await prev(cv.id) === 'ok true');

  await edit(); const burst = await Promise.all([prev(cv.id), prev(cv.id, 'ats'), prev(cv.id), prev(cv.id, 'ats')]);
  ok('Several refreshes at once all render', burst.every((x) => x === 'ok true'), burst.join(' | '));
  for (const d of fs.readdirSync(S + '/tmp')) if (d.startsWith('synchronia-print-')) fs.rmSync(path.join(S, 'tmp', d), { recursive: true });
  await edit(); let r = await prev(cv.id);
  ok('It renders after Windows clears the temporary folder', r === 'ok true', `${r} ${log.join('').match(/Error.*/)?.[0] || ''}`);
  const kill = () => app.evaluate(({ BrowserWindow }) => { const p = BrowserWindow.getAllWindows().find((x) => !x.isVisible()); if (p) p.webContents.forcefullyCrashRenderer(); return !!p; });
  ok('(the print window was found and crashed)', await kill()); await edit(); r = await prev(cv.id);
  ok('It renders after the print window crashes', r === 'ok true', r);
  await edit(); const [mid] = await Promise.all([prev(cv.id), new Promise((res) => setTimeout(res, 60)).then(kill)]);
  ok('It renders when the print window crashes midway', mid === 'ok true', mid);

  await w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, `/cv/${cv.id}`);
  await w.waitForSelector('.cv-preview canvas', { timeout: 15000 }); await w.waitForTimeout(800);
  ok('The editor shows the pages without an error', await w.locator('.cv-preview .alert').count() === 0); await w.screenshot({ path: S + '/cv.png' });
  await app.close(); console.log(`${R.filter(Boolean).length}/${R.length} passed  ${S}`); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL  crashed', e.message); process.exit(1); });
