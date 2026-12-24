// UHD QA: every export, every format, twice. Saves files for independent inspection (pdffonts/pdftotext/LibreOffice).
//   npm run build && xvfb-run -a node scripts/qa/export-qa.cjs <outdir>
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-xqa-')); const OUT = process.argv[2] || path.join(S, 'out'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S, SYNCHRONIA_DOWNLOAD_DIR: S }, timeout: 180000 });
  const w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }, [m, u, b]);
  const fetchFile = (u) => w.evaluate(async (u) => { const r = await fetch(u); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return { status: r.status, b64: btoa(s), type: r.headers.get('content-type') }; }, u);
  // realistic data with accents and non-English text
  { const pr = await api('PUT', '/profile', { full_name: 'María José Dela Cruz-Ñoño', academic_designation: 'Assistant Professor II', current_institution: 'University of Rizal System' }); if (pr.status >= 400) console.log('seed profile', pr.status, JSON.stringify(pr.body).slice(0, 200)); }
  const P = async (t, b) => { const r = await api('POST', `/records/${t}`, b); if (r.status >= 400) console.log('seed', t, r.status, JSON.stringify(r.body).slice(0, 140)); return r.body?.id; };
  await P('education', { degree: 'Doctor of Philosophy in Educación', institution: 'Universidad de Señora — 日本語 Campus', start_date: '2015-06-01', end_date: '2020-03-31' });
  await P('employment', { position: 'Instructor I', institution: 'University of Rizal System', start_date: '2020-06-01', is_current: true });
  await P('publications', { title: 'Pedagogía Crítica: “Learning” & Teaching in the Philippines — 한국어 abstract', authors: 'Dela Cruz-Ñoño, M. J.; Reyes, A.', publication_date: '2024-05-01', venue: 'Journal of Educación', doi: '10.1234/abc.2024.01' });
  const tr = await P('trainings', { title: 'Workshop on Outcomes-Based Education (OBE) — Año 2025', organizer: 'CHED', role: 'participant', training_type: 'seminar', start_date: '2025-02-10', end_date: '2025-02-12', hours: 24 });
  await P('trainings', { title: 'Seminario sobre Evaluación — “Rubrics” ✓', organizer: 'URS', role: 'participant', training_type: 'seminar', start_date: '2024-08-05', hours: 8 });
  await P('awards', { title: 'Outstanding Faculty — Año 2024', issuer: 'URS', date_received: '2024-12-01' });
  const course = await P('courses', { code: 'EDUC 101', title: 'Foundations of Educación — Ñ', units: 3 });
  const offering = await P('teaching_assignments', { course_id: course, academic_year: '2026-2027', semester: 'first', section: 'BSEd 1-A' });
  const syl = await P('syllabi', { course_id: course, version_label: 'v2026', academic_year: '2026-2027', semester: 'first' });
  await api('PUT', `/academic/syllabi/${syl}/content`, { description: 'Bases filosóficas — philosophical and historical bases of education (日本語 note).', weeks: [{ week: '1', content: 'Orientation — “course overview”', hours: 3 }] });
  const asmt = await P('assessments', { course_id: course, teaching_assignment_id: offering, title: 'Midterm Examination', assessment_type: 'midterm', item_count: 50 });
  const tos = await P('tos', { assessment_id: asmt, title: 'Midterm TOS' });
  const rub = await P('rubrics', { course_id: course, assessment_id: asmt, title: 'Essay rubric — “critical” writing' });
  const proj = await P('research_projects', { title: 'Estudio: Students’ Readiness — 日本語 sample' });
  const doc = (await api('POST', '/research/documents', { project_id: proj, kind: 'manuscript', title: 'Chapter 1 — Introducción' })).body?.document?.id;
  const insW = (await api('POST', '/research/instruments', { project_id: proj, title: 'Readiness Questionnaire (Ñ)', origin: 'developed' })).body;
  const ins = insW?.instrument?.id ?? insW?.id;
  if (insW?.versions?.[0]) await api('PUT', `/research/instrument-versions/${insW.versions[0].id}`, { response_scale: '1 Strongly disagree – 4 Strongly agree', structure: { dimensions: [{ name: 'Access — “devices”', items: [{ text: 'I have a device for online classes (Ñ)' }] }] } });
  await P('ethics_reviews', { project_id: proj, committee: 'URS Research Ethics Committee', status: 'approved' });
  await api('POST', '/research/literature', { project_id: proj, title: 'Readiness & Résumé Studies', authors: 'Smith, J.; Ñoño, M.', year: '2023' });
  await api('POST', '/portfolio/jc/claims', { indicator: 'IV.B.2.1', type: 'trainings', id: tr });
  await api('PUT', `/portfolio/jc/simple/I.A.1`, { done: true, note: 'QCE: 4.65 — “very satisfactory”' });
  await api('PUT', `/portfolio/jc/simple/I.A.2`, { na: true });
  const cat = (await api('GET', '/intelligence/catalog')).body;
  const types = (cat?.report_types || cat?.reports || []).map((t) => t.key || t.type || t).filter((t) => typeof t === 'string');
  const cvA = (await api('POST', '/cv', { name: 'Academic CV', cv_type: 'academic' })).body?.id;
  const cvR = (await api('POST', '/cv', { name: 'Reclassification CV', cv_type: 'reclassification' })).body?.id;
  const jobs = [];
  for (const t of types) for (const f of ['docx', 'pdf', 'xlsx']) jobs.push([`report-${t}`, f, 'POST', '/intelligence/reports', { type: t, format: f, ...(t === 'custom' ? { sections: (cat.sections || []).map((x) => x.key || x).slice(0, 4) } : {}) }]);
  for (const [n, id] of [['cv-academic', cvA], ['cv-reclass', cvR]]) for (const f of ['docx', 'pdf', 'docx_ats', 'pdf_ats']) jobs.push([n, f, 'POST', `/cv/${id}/exports`, { format: f }]);
  for (const f of ['xlsx', 'docx', 'pdf']) { jobs.push(['jc-checklist', f, 'POST', '/portfolio/jc/simple/export', { format: f }]); jobs.push(['jc-tracker', f, 'POST', '/portfolio/jc/export', { format: f }]); jobs.push(['pds-ld', f, 'POST', '/portfolio/ld/export', { format: f }]); }
  for (const f of ['docx', 'pdf']) { jobs.push(['syllabus', f, 'POST', `/academic/syllabi/${syl}/document/export`, { format: f }]); jobs.push(['research-doc', f, 'POST', `/research/documents/${doc}/export`, { format: f }]); jobs.push(['instrument', f, 'POST', `/research/instruments/${ins}/export`, { format: f }]); jobs.push(['lit-matrix', f, 'POST', '/research/literature/matrix/export', { format: f }]); jobs.push(['dissemination', f, 'POST', '/research/dissemination/export', { format: f }]); jobs.push(['ethics', f, 'POST', `/research/projects/${proj}/ethics/export`, { format: f }]); }
  jobs.push(['tos', 'docx', 'POST', `/academic/tos/${tos}/export`, {}]); jobs.push(['rubric', 'docx', 'POST', `/academic/rubrics/${rub}/export`, {}]);
  const log = [];
  for (const run of [1, 2]) for (const [name, fmt, m, u, b] of jobs) {
    const r = await api(m, u, b);
    if (r.status >= 400) { if (run === 1) log.push({ name, fmt, status: r.status, error: JSON.stringify(r.body).slice(0, 200) }); continue; }
    const dl = r.body?.download || r.body?.url || (r.body?.id && u.includes('/cv/') ? `/api/cv/exports/${r.body.id}/download` : null);
    if (!dl) { if (run === 1) log.push({ name, fmt, status: r.status, error: 'no download link: ' + JSON.stringify(r.body).slice(0, 160) }); continue; }
    const f = await fetchFile(dl.startsWith('/api') || dl.startsWith('http') ? dl : '/api' + dl);
    const ext = (r.body.file_name || '').split('.').pop() || fmt.replace('_ats', '');
    const file = path.join(OUT, `${name}.${fmt}.run${run}.${ext}`); fs.writeFileSync(file, Buffer.from(f.b64, 'base64'));
    if (run === 1) log.push({ name, fmt, status: r.status, file: path.basename(file), bytes: fs.statSync(file).size, verified: r.body.validation?.summary || r.body.verified || '' });
  }
  fs.writeFileSync(path.join(OUT, 'jobs.json'), JSON.stringify({ types, log }, null, 1));
  console.log(`report types: ${types.join(', ')}`); console.log(`jobs: ${jobs.length} · ok: ${log.filter((l) => l.file).length} · failed: ${log.filter((l) => !l.file).length}`);
  for (const l of log.filter((l) => !l.file)) console.log('FAIL', l.name, l.fmt, l.status, l.error);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
