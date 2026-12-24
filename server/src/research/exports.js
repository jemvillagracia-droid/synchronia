// Research documents through the existing document engine: every export is built as one rich document (the same
// model the editor uses) and rendered to Word with buildDocument or to PDF with the desktop renderer, then verified
// and saved with saveReport. APA 7 references are produced from linked literature.
import ExcelJS from 'exceljs';
import { HttpError } from '../repo.js';
import { defaultPaper, PAPERS } from '../paper.js';
import { buildDocument, pageGeometry, saveReport } from '../academic/docs.js';
import { letterheadFor } from '../academic/institution.js';
import { loadImage } from '../docimages.js';
import { toDocxChildren, toHtmlPage, heading, para, tableOf, bullets, plainText } from '../richdoc.js';
import { documentView, instrumentWorkspace, literatureRows, literatureCount, matrixColumns, matrixValue, owned, projectWorkspace, stages, stageLabel, validationRegister, KIND_LABEL, citeStyle, referenceList } from './service.js';
import { refParts, styleLabel, cite, STYLE_KEYS } from './cite.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const parse = (j, d) => { try { return j ? JSON.parse(j) : d; } catch { return d; } };
const human = (s) => (s ? String(s).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');
/** One reference as a paragraph with real italics and bold, and a hanging indent as reference lists use. */
const refPara = (l, style = 'apa7', n = 1) => ({ type: 'paragraph', attrs: { hanging: true }, content: refParts(l, style, n).filter((p) => p.t).map((p) => ({ type: 'text', text: p.t, ...(p.i || p.b ? { marks: [...(p.i ? [{ type: 'italic' }] : []), ...(p.b ? [{ type: 'bold' }] : [])] } : {}) })) });
const fields = (rows) => tableOf(rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v], i) => [{ text: k, bold: true, ...(i === 0 ? { width: 30 } : {}) }, { text: String(v), ...(i === 0 ? { width: 70 } : {}) }]), { header: false });
/** A table heading row with relative column widths (Word and PDF both follow them). */
const cols = (heads, widths) => heads.map((h, i) => ({ text: h, width: widths[i] }));
const sectionBody = (b) => (b && Array.isArray(b.content) ? b.content : []);

export async function render(db, userId, { doc, title, format, landscape = false, pageSize = null, type, fileStem, pdfRenderer, font = 'Times New Roman' }) {
  if (!['docx', 'pdf'].includes(format)) throw new HttpError(422, 'Choose Word or PDF');
  if (format === 'pdf' && !pdfRenderer) throw new HttpError(503, 'PDF output is produced by the SYNCHRONIA desktop app.');
  const lh = letterheadFor(db, userId);
  const image = (src) => loadImage(db, userId, src);
  let buffer;
  if (format === 'docx') {
    const g = pageGeometry(pageSize, landscape);
    buffer = await buildDocument({ title, children: toDocxChildren(doc, { width: g.contentWidth, image }), pageSize, landscape, letterhead: lh, showTitle: false });
  } else {
    buffer = await pdfRenderer(toHtmlPage(doc, { title, page: (PAPERS[pageSize || defaultPaper()] || PAPERS.letter).css, landscape, letterhead: lh, image, font: `"${font}", Times, serif` }), { title });
  }
  // Verification checks that the document's own first heading is readable in the file.
  const first = plainText(doc.content?.[0]).trim();
  return saveReport(db, userId, { type, title, buffer, format, fileStem, expect: first ? [first.slice(0, 50)] : [] });
}

/** Proposal, concept paper, methodology document or manuscript. */
export async function exportDocument(db, userId, id, format, opts) {
  const v = documentView(db, userId, id);
  const d = v.document;
  const style = citeStyle(db, userId);
  const lit = d.project_id ? referenceList(db, userId, style, { project_id: d.project_id }) : [];
  const author = db.prepare('SELECT full_name FROM professional_profiles WHERE user_id = ?').get(userId)?.full_name || '';
  const content = [heading(d.title, 1, 'center'), ...(author ? [para(author, { align: 'center' })] : []),
    para([v.kind_label, v.project && `Project: ${v.project.title}`, d.target && `Prepared for: ${d.target}`].filter(Boolean).join('   ·   '), { align: 'center' })];
  for (const s of v.sections.filter((x) => x.status !== 'not_applicable')) {
    content.push(heading(s.heading, 2));
    const body = sectionBody(s.body);
    if (s.section_key === 'references' && !body.some((n) => JSON.stringify(n).includes('"text"')) && lit.length) content.push(...lit.map((r) => refPara(r.row, style, r.n)));
    else content.push(...(body.length ? body : [para('')]));
  }
  return render(db, userId, { doc: { type: 'doc', content }, title: d.title, format, type: `research_${d.kind}`, fileStem: `${KIND_LABEL[d.kind]}_${d.title}`, ...opts });
}

/** Literature review matrix (Word or spreadsheet): one row per source, one column per field shown in the matrix, in
 *  the order chosen there, with the coding status of each source. */
const CODING = { not_started: 'Not started', in_progress: 'In progress', fully_coded: 'Fully coded' };
/** Word tables beyond this many rows can't be opened comfortably; larger matrices go to Excel. */
export const WORD_MATRIX_MAX = 5000;
export const WORD_REFERENCES_MAX = 20000;
/** Excel holds at most 32,767 characters in a cell. Longer text (literature fields have no limit) is shortened in the
 * workbook only, with a note saying so; the Word export and SYNCHRONIA keep the full text. */
const EXCEL_CELL_MAX = 32767;
export function excelCell(v) {
  if (typeof v !== 'string' || v.length <= EXCEL_CELL_MAX) return v;
  const note = ` … [continues: ${v.length.toLocaleString('en-US')} characters in full. Excel cells hold up to 32,767; the full text is in SYNCHRONIA and the Word export.]`;
  return v.slice(0, EXCEL_CELL_MAX - note.length) + note;
}

export async function exportMatrix(db, userId, { project_id: projectId, format = 'docx', status, year, theme, q } = {}, opts = {}) {
  const filters = { project_id: projectId, year, theme, q, status: CODING[status] ? status : undefined };
  const count = literatureCount(db, userId, filters);
  const shown = matrixColumns(db, userId).filter((c) => c.visible);
  const style = citeStyle(db, userId);
  const project = projectId ? owned(db, userId, 'research_projects', projectId, 'Research project') : null;
  const title = `Literature Review Matrix${project ? ` — ${project.title}` : ''}${year ? ` (${year})` : ''}`;
  const value = (l, c) => { const v = matrixValue(l, c, style); return c.list ? v.split(/\s*(?:;|\n)\s*/).filter(Boolean).join('\n') : v; };
  if (format === 'xlsx') {
    // Written row by row to a file, so hundreds of thousands of sources don't have to sit in memory at once.
    const tmp = path.join(os.tmpdir(), `synchronia-matrix-${process.pid}-${Date.now()}.xlsx`);
    try {
      const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: tmp, useStyles: true, useSharedStrings: false });
      const ws = wb.addWorksheet('Matrix', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
      ws.columns = [[`Reference (${styleLabel(style)})`, 50], ['Year', 8], ...shown.filter((c) => c.key !== 'reference').map((c) => [c.label, c.key === 'findings' ? 40 : 30]), ['Coding status', 14], ['DOI / link', 30]]
        .map(([header, width]) => ({ header, width, style: { alignment: { vertical: 'top', wrapText: true } } }));
      ws.getRow(1).font = { bold: true }; ws.getRow(1).commit();
      for (const l of literatureRows(db, userId, filters)) {
        ws.addRow([cite(l, style), l.year, ...shown.filter((c) => c.key !== 'reference').map((c) => value(l, c)), CODING[l.coding], l.doi ? `https://doi.org/${String(l.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}` : l.url].map(excelCell)).commit();
      }
      ws.commit(); await wb.commit();
      const buffer = fs.readFileSync(tmp);
      return await saveReport(db, userId, { type: 'research_literature_matrix', title, buffer, format: 'xlsx', fileStem: title, expect: [], params: { rows: count } });
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  if (count > WORD_MATRIX_MAX) throw new HttpError(422, `This matrix has ${count.toLocaleString('en-US')} sources; a Word table can hold up to ${WORD_MATRIX_MAX.toLocaleString('en-US')}. Export it to Excel, or narrow it by year, theme or coding status first.`);
  const items = [...literatureRows(db, userId, filters)];
  const cells = shown.filter((c) => c.key !== 'reference');
  const rest = Math.floor(74 / Math.max(1, cells.length));
  const done = items.filter((l) => l.coding === 'fully_coded').length;
  const doc = { type: 'doc', content: [heading(title, 1, 'center'), para(`${items.length} source${items.length === 1 ? '' : 's'} · ${done} fully coded · references in ${styleLabel(style)}`, { align: 'center' }),
    tableOf([cols(['Source', ...cells.map((c) => c.label)], [26, ...cells.map(() => rest)]), ...items.map((l) => [cite(l, style), ...cells.map((c) => value(l, c))])])] };
  return render(db, userId, { doc, title, format, landscape: true, type: 'research_literature_matrix', fileStem: title, ...opts });
}

/** A reference list in one style, as a Word or PDF document: sorted the way the style wants (numbered styles keep
 *  their numbers), each entry with a hanging indent and real italics. */
export async function exportReferences(db, userId, { style, format = 'docx', project_id: projectId, year, theme, q, status, ids } = {}, opts = {}) {
  const st = STYLE_KEYS.includes(style) ? style : citeStyle(db, userId);
  const filters = { project_id: projectId, year, theme, q, ids, status: CODING[status] ? status : undefined };
  const count = literatureCount(db, userId, filters);
  if (!count) throw new HttpError(422, 'There are no sources to list. Add references first, or clear the filters.');
  if (count > WORD_REFERENCES_MAX) throw new HttpError(422, `This list has ${count.toLocaleString('en-US')} references; a document can hold up to ${WORD_REFERENCES_MAX.toLocaleString('en-US')}. Download it as text or a reference-manager file, or narrow it first.`);
  const list = referenceList(db, userId, st, filters);
  const title = `References (${styleLabel(st)})`;
  const doc = { type: 'doc', content: [heading(['mla9'].includes(st) ? 'Works Cited' : ['chicago_nb', 'turabian'].includes(st) ? 'Bibliography' : 'References', 1, 'center'), ...list.map((r) => refPara(r.row, st, r.n))] };
  return render(db, userId, { doc, title, format, type: 'research_references', fileStem: title, ...opts });
}

/** Instrument validation register of one year (or every year): a table per year for records management. */
const ROLE = { lead_psychometrician: 'Lead psychometrician', co_validator: 'Co-validator', expert_validator: 'Expert validator', statistician: 'Statistician', translator: 'Translator', adviser: 'Adviser', other: 'Other' };
export async function exportValidations(db, userId, { year, format = 'xlsx' } = {}, opts = {}) {
  const reg = validationRegister(db, userId, { year });
  const title = `Instrument Validation Register${reg.year ? ` — ${reg.year}` : ''}`;
  const byYear = new Map(); for (const v of reg.items) { if (!byYear.has(v.year)) byYear.set(v.year, []); byYear.get(v.year).push(v); }
  if (!byYear.size) byYear.set(reg.year || new Date().getFullYear(), []);
  const sample = (v) => [v.sample_size != null ? `N = ${v.sample_size}` : '', v.population || ''].filter(Boolean).join(', ');
  const name = (v) => `${v.instrument}${v.acronym ? ` (${v.acronym})` : ''}`;
  const period = (v) => [v.start_date, v.end_date].filter(Boolean).join(' to ');
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    for (const [y, rows] of byYear) {
      const ws = wb.addWorksheet(String(y));
      ws.columns = [['No.', 6], ['Instrument', 36], ['Developer / author', 26], ['Construct', 24], ['Language', 12], ['Items', 8], ['Validation done', 30], ['My role', 18],
        ['Requested by / for', 24], ['Sample', 26], ['Methods', 30], ['Reliability', 26], ['Validity evidence', 30], ['Outcome', 26], ['Status', 12], ['Period', 22], ['Report or publication', 30], ['Notes', 30]]
        .map(([header, width]) => ({ header, width }));
      ws.getRow(1).font = { bold: true };
      rows.forEach((v, i) => ws.addRow([i + 1, name(v), v.developer, v.construct, v.language, v.items_count, v.validation_types, ROLE[v.role] || '', v.requested_by, sample(v), v.methods, v.reliability, v.validity_evidence, v.outcome, human(v.status), period(v), v.output, v.notes]));
      ws.eachRow((r) => { r.alignment = { vertical: 'top', wrapText: true }; });
      ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }];
    }
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return saveReport(db, userId, { type: 'research_validation_register', title, buffer, format: 'xlsx', fileStem: title.replace(' — ', '_'), expect: [] });
  }
  const content = [heading(title, 1, 'center'), para(`${reg.items.length} instrument validation${reg.items.length === 1 ? '' : 's'}. Results are recorded as reported.`, { align: 'center' })];
  for (const [y, rows] of byYear) {
    content.push(heading(String(y), 2));
    content.push(rows.length ? tableOf([cols(['No.', 'Instrument', 'Construct', 'Validation done', 'My role', 'Sample', 'Reliability and validity', 'Status'], [5, 20, 12, 15, 10, 12, 18, 8]),
      ...rows.map((v, i) => [String(i + 1), `${name(v)}${v.developer ? `\n${v.developer}` : ''}`, v.construct || '', v.validation_types || '', ROLE[v.role] || '', sample(v), [v.reliability, v.validity_evidence].filter(Boolean).join('\n'), human(v.status)])])
      : para('No validations recorded for this year.'));
  }
  return render(db, userId, { doc: { type: 'doc', content }, title, format, landscape: true, type: 'research_validation_register', fileStem: title.replace(' — ', '_'), ...opts });
}

/** Instrument with its items, scoring, and the record of its development and validation. */
export async function exportInstrument(db, userId, id, { format = 'docx', version_id: versionId } = {}, opts = {}) {
  const w = instrumentWorkspace(db, userId, id);
  const i = w.instrument;
  const v = (versionId ? w.versions.find((x) => x.id === Number(versionId)) : w.versions.find((x) => x.stage === 'final') || w.versions[0]);
  if (!v) throw new HttpError(422, 'This instrument has no version yet.');
  let n = 0;
  const content = [heading(i.title, 1, 'center'), para(`${v.label || `Version ${v.version_no}`} · ${human(v.stage)}`, { align: 'center' })];
  if (v.instructions) content.push(heading('Instructions', 2), para(v.instructions));
  if (v.response_scale) content.push(heading('Response scale', 2), para(v.response_scale));
  for (const d of v.structure.dimensions) {
    content.push(heading(d.name || 'Items', 2));
    if (d.description) content.push(para(d.description));
    if (d.items.length) content.push(tableOf([v.response_scale ? cols(['No.', 'Item', 'Response'], [7, 68, 25]) : cols(['No.', 'Item'], [7, 93]), ...d.items.map((it) => [String(++n), `${it.text}${it.reverse ? ' (reverse-scored)' : ''}`, ...(v.response_scale ? [''] : [])])]));
  }
  content.push(heading('Instrument Development and Validation', 1),
    fields([['Origin', human(i.origin)], ['Source', i.source], ['Permission', human(i.permission_status)], ['Permission notes', i.permission_notes], ['Purpose', i.purpose], ['Current stage', human(i.stage)]]));
  if (v.scoring) content.push(heading('Scoring', 2), para(v.scoring));
  if (v.interpretation) content.push(heading('Interpretation', 2), para(v.interpretation));
  content.push(heading('Expert Review (Content Validation)', 2),
    w.reviews.length ? tableOf([cols(['Validator', 'Credentials', 'Date', 'Recommendation', 'Rating', 'Comments', 'Addressed'], [12, 14, 10, 19, 8, 23, 14]), ...w.reviews.map((r) => [r.validator, r.credentials || '', r.review_date || '', human(r.recommendation), r.rating || '', r.comments || '', r.addressed ? 'Yes' : 'No'])])
      : para('No expert reviews recorded.'));
  content.push(heading('Version History', 2), tableOf([cols(['Version', 'Stage', 'Recorded', 'Changes'], [16, 16, 16, 52]), ...w.versions.slice().reverse().map((x) => [`v${x.version_no} ${x.label || ''}`.trim(), human(x.stage), String(x.created_at).slice(0, 10), x.change_notes || ''])]));
  if (i.external_results) content.push(heading('Results Obtained Externally', 2), para(i.external_results), para('Recorded as reported; SYNCHRONIA does not compute statistics.'));
  return render(db, userId, { doc: { type: 'doc', content }, title: `Research Instrument — ${i.title}`, format, type: 'research_instrument', fileStem: `Instrument_${i.title}`, ...opts });
}

/** Ethics submission and approval record of a project. */
export async function exportEthics(db, userId, projectId, { format = 'docx' } = {}, opts = {}) {
  const w = projectWorkspace(db, userId, projectId);
  const content = [heading('Ethics Review Record', 1, 'center'), para(w.project.title, { align: 'center' })];
  if (!w.ethics.length) content.push(para('No ethics review recorded for this project.'));
  for (const e of w.ethics) {
    content.push(heading(e.committee || 'Ethics review', 2), fields([['Status', human(e.status)], ['Submitted', e.submission_date], ['Approved', e.approval_date], ['Reference / approval no.', e.reference_no],
      ['Required revisions', e.required_revisions], ['Revisions due', e.revisions_due], ['Approval conditions', e.conditions], ['Expires / renew by', e.expiry_date], ['Notes', e.notes]]));
  }
  return render(db, userId, { doc: { type: 'doc', content }, title: `Ethics Review Record — ${w.project.title}`, format, type: 'research_ethics', fileStem: `Ethics_${w.project.title}`, ...opts });
}

/** Research progress report, from recorded milestones and records only. */
export async function exportProgress(db, userId, projectId, { format = 'docx' } = {}, opts = {}) {
  const w = projectWorkspace(db, userId, projectId);
  const p = w.project;
  const content = [heading('Research Progress Report', 1, 'center'), para(p.title, { align: 'center', bold: true }), para(`As of ${new Date().toISOString().slice(0, 10)}`, { align: 'center' }),
    fields([['Stage', w.stage_label], ['Role', p.role], ['Research area', p.research_area], ['Period', [p.start_date, p.end_date].filter(Boolean).join(' to ')],
      ['Progress', w.progress.total ? `${w.progress.done} of ${w.progress.total} milestones completed` : 'No milestones defined'], ['Next action', w.next_action?.text]]),
    heading('Milestones', 2),
    w.milestones.length ? tableOf([cols(['Milestone', 'Due', 'Status', 'Completed'], [46, 18, 18, 18]), ...w.milestones.map((m) => [m.title, m.due_date || '', human(m.status), m.completed_on || ''])]) : para('No milestones recorded.'),
    heading('Writing', 2),
    w.documents.length ? tableOf([cols(['Document', 'Type', 'Status', 'Sections done'], [44, 20, 16, 20]), ...w.documents.map((d) => [d.title, KIND_LABEL[d.kind], human(d.status), `${d.sections_done} of ${d.sections}`])]) : para('No documents yet.'),
    heading('Literature', 2), para(`${w.literature.length} source${w.literature.length === 1 ? '' : 's'} linked.`),
    heading('Instruments', 2), w.instruments.length ? bullets(w.instruments.map((i) => `${i.title} — ${human(i.stage)} (${i.versions} version${i.versions === 1 ? '' : 's'}, ${i.reviews} expert review${i.reviews === 1 ? '' : 's'})`)) : para('None linked.'),
    heading('Ethics', 2), w.ethics.length ? bullets(w.ethics.map((e) => `${e.committee || 'Ethics review'}: ${human(e.status)}${e.reference_no ? ` (${e.reference_no})` : ''}${e.expiry_date ? `, valid until ${e.expiry_date}` : ''}`)) : para('None recorded.'),
    heading('Dissemination', 2),
    w.submissions.length ? tableOf([cols(['Title', 'Venue', 'Status', 'Submitted'], [40, 30, 15, 15]), ...w.submissions.map((s) => [s.title, s.venue || '', human(s.status), s.submission_date || ''])]) : para('No submissions recorded.'),
    ...(w.publications.length ? [bullets(w.publications.map((x) => `Publication: ${x.title}${x.venue ? `, ${x.venue}` : ''}${x.publication_date ? ` (${x.publication_date})` : ''}`))] : []),
    ...(w.presentations.length ? [bullets(w.presentations.map((x) => `Presentation: ${x.title}, ${x.conference}${x.presentation_date ? ` (${x.presentation_date})` : ''}`))] : []),
    heading('Funding and Collaboration', 2),
    ...(w.funding.length ? [bullets(w.funding.map((f) => `${f.opportunity}${f.organization ? ` — ${f.organization}` : ''}: ${human(f.submission_status)}${f.award_status ? `, ${human(f.award_status)}` : ''}${f.amount != null ? `, ${f.currency || ''} ${f.amount}`.trimEnd() : ''}`))] : [para('No funding recorded.')]),
    ...(w.collaborators.length ? [bullets(w.collaborators.map((c) => `${c.name}${c.affiliation ? `, ${c.affiliation}` : ''}${c.project_role ? ` — ${c.project_role}` : ''}`))] : []),
  ];
  return render(db, userId, { doc: { type: 'doc', content }, title: `Research Progress Report — ${p.title}`, format, type: 'research_progress', fileStem: `Research_Progress_${p.title}`, ...opts });
}

/** Publication and conference presentation records (and submissions in progress). */
export async function exportDissemination(db, userId, { format = 'docx' } = {}, opts = {}) {
  const pubs = db.prepare('SELECT * FROM publications WHERE user_id = ? AND deleted_at IS NULL ORDER BY publication_date DESC').all(userId);
  const pres = db.prepare('SELECT * FROM conference_presentations WHERE user_id = ? AND deleted_at IS NULL ORDER BY presentation_date DESC').all(userId);
  const subs = db.prepare("SELECT * FROM research_submissions WHERE user_id = ? AND deleted_at IS NULL AND status NOT IN ('published','presented') ORDER BY updated_at DESC").all(userId);
  const content = [heading('Publications and Presentations Record', 1, 'center'),
    heading('Publications', 2), pubs.length ? tableOf([cols(['Title', 'Authors', 'Venue', 'Status', 'Date', 'DOI'], [28, 18, 18, 11, 9, 16]), ...pubs.map((x) => [x.title, x.authors, x.venue || '', human(x.status), x.publication_date || '', x.doi || ''])]) : para('None recorded.'),
    heading('Conference Presentations', 2), pres.length ? tableOf([cols(['Title', 'Conference', 'Type', 'Date', 'Location'], [34, 26, 10, 12, 18]), ...pres.map((x) => [x.title, x.conference, human(x.presentation_type), x.presentation_date || '', x.location || ''])]) : para('None recorded.'),
    heading('Submissions in Progress', 2), subs.length ? tableOf([cols(['Title', 'Venue', 'Status', 'Submitted', 'Revision due'], [34, 26, 14, 13, 13]), ...subs.map((x) => [x.title, x.venue || '', human(x.status), x.submission_date || '', x.revision_due || ''])]) : para('None.'),
  ];
  return render(db, userId, { doc: { type: 'doc', content }, title: 'Publications and Presentations Record', format, landscape: true, type: 'research_dissemination', fileStem: 'Publications_and_Presentations', ...opts });
}

export { stages, stageLabel };
