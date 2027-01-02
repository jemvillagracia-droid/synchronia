// Research Development Workspace. research_projects is the one authoritative project record; milestones, writing,
// literature, instruments, ethics, submissions, funding and collaborators link to it. Publications and conference
// presentations stay the portfolio/CV records of what was disseminated. Progress is counted from milestones only.
import { HttpError, audit, create, update, get as getRecord, getResource, reindex, createHooks, updateHooks } from '../repo.js';
import { tx, inChunks } from '../db.js';
import { sanitize, wordCount, plainText, para } from '../richdoc.js';
import { plural } from '../text.js';
import { readReferences } from './refimport.js';
import { STYLE_KEYS, EXCHANGE, STYLES, cite, citeParts, exchange, savedRefs, NUMBERED, refParts as refPartsFor, allStyles, toHtml } from './cite.js';

const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const parse = (j, d) => { try { return j ? JSON.parse(j) : d; } catch { return d; } };
const addDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// ───────────── Stages ─────────────

export const DEFAULT_STAGES = [
  ['idea', 'Idea and Concept Development'], ['question', 'Research Question Development'], ['proposal', 'Proposal Development'],
  ['literature', 'Literature and Theoretical Development'], ['methodology', 'Methodology Development'], ['instrument', 'Instrument Development'],
  ['ethics', 'Ethics and Approval'], ['data_collection', 'Data Collection'], ['manuscript', 'Manuscript Development'],
  ['dissemination', 'Submission and Dissemination'], ['completed', 'Completed'],
].map(([key, label]) => ({ key, label }));
/** The fixed lifecycle status (used by analytics and the CV) that each default stage corresponds to. */
const STATUS_FOR = { idea: 'idea', question: 'idea', proposal: 'proposal', literature: 'proposal', methodology: 'proposal', instrument: 'proposal',
  ethics: 'proposal', data_collection: 'data_collection', manuscript: 'writing', dissemination: 'writing', completed: 'completed', discontinued: 'discontinued' };

function settingsRow(db, userId) {
  return db.prepare('SELECT * FROM research_settings WHERE user_id = ?').get(userId) || { stages_json: null, dismissed_json: null };
}
export function stages(db, userId) {
  const s = parse(settingsRow(db, userId).stages_json, null);
  return Array.isArray(s) && s.length ? s : DEFAULT_STAGES;
}
export const stageLabel = (list, key) => (key === 'discontinued' ? 'Discontinued' : list.find((s) => s.key === key)?.label || key || 'No stage');

export function getSettings(db, userId) {
  return { stages: stages(db, userId), defaults: DEFAULT_STAGES, customised: !!parse(settingsRow(db, userId).stages_json, null) };
}

/** Save the stage list. Stages in use cannot be removed (rename them instead). */
export function saveStages(db, userId, list) {
  if (list === null) {
    db.prepare("INSERT INTO research_settings (user_id, stages_json) VALUES (?, NULL) ON CONFLICT(user_id) DO UPDATE SET stages_json = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId);
    return getSettings(db, userId);
  }
  if (!Array.isArray(list) || !list.length || list.length > 30) throw new HttpError(422, 'Give between 1 and 30 stages.');
  const seen = new Set();
  const clean = list.map((s, i) => {
    const label = String(s?.label || '').trim().slice(0, 80);
    if (!label) throw new HttpError(422, `Stage ${i + 1} needs a name.`);
    let key = String(s?.key || '').trim().slice(0, 60) || `custom_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || i}`;
    if (key === 'discontinued') throw new HttpError(422, '"Discontinued" is always available and cannot be redefined.');
    while (seen.has(key)) key = `${key}_${i}`;
    seen.add(key);
    return { key, label };
  });
  const used = db.prepare("SELECT DISTINCT stage FROM research_projects WHERE user_id = ? AND deleted_at IS NULL AND stage IS NOT NULL AND stage <> 'discontinued'").all(userId).map((r) => r.stage);
  const missing = used.filter((k) => !seen.has(k));
  if (missing.length) throw new HttpError(422, `These stages are used by projects and cannot be removed: ${missing.map((k) => stageLabel(stages(db, userId), k)).join(', ')}. Rename them, or move those projects first.`);
  db.prepare("INSERT INTO research_settings (user_id, stages_json) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET stages_json = excluded.stages_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId, JSON.stringify(clean));
  audit(db, userId, 'research_settings', null, 'settings', 'Updated research stages');
  return getSettings(db, userId);
}

/** Stage is validated against the owner's list; the lifecycle status follows a default stage automatically. */
function stageInput(db, userId, input) {
  if (!('stage' in input) || input.stage === null || input.stage === '') return input;
  const st = String(input.stage);
  if (st !== 'discontinued' && !stages(db, userId).some((s) => s.key === st)) throw new HttpError(422, 'Validation failed', { stage: 'Choose one of your research stages' });
  if (!('status' in input) && STATUS_FOR[st]) input.status = STATUS_FOR[st];
  return input;
}
createHooks.research_projects = (db, userId, input) => stageInput(db, userId, { stage: 'idea', ...input });
updateHooks.research_projects = (db, userId, _id, input) => stageInput(db, userId, input);

// ───────────── Milestones, progress, next action, suggestions ─────────────

const MILESTONE_TEMPLATES = {
  idea: ['Write the research problem', 'Draft preliminary research questions'],
  question: ['Finalize the research questions and objectives'],
  proposal: ['Complete the proposal draft', 'Present the proposal for review'],
  literature: ['Complete the review of related literature', 'Build the theoretical and conceptual framework'],
  methodology: ['Complete the methodology section'],
  instrument: ['Draft the research instrument', 'Request instrument validation', 'Finalize the instrument'],
  ethics: ['Submit ethics documentation', 'Secure ethics approval'],
  data_collection: ['Start data collection', 'Complete data collection'],
  manuscript: ['Complete the manuscript draft', 'Revise the manuscript'],
  dissemination: ['Submit to a journal or conference', 'Follow up on the submission'],
};

function projectRows(db, userId, ids) {
  if (!ids.length) return {};
  // Ids go in chunks: SQLite caps the number of bound values per statement, and a large library has tens of thousands of projects.
  const q = (sql) => inChunks(ids, (c, ph) => db.prepare(sql.replace('$IDS', ph)).all(userId, ...c));
  const by = (rows, key = 'project_id') => rows.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {});
  return {
    milestones: by(q('SELECT * FROM research_milestones WHERE user_id = ? AND deleted_at IS NULL AND project_id IN ($IDS) ORDER BY sort_order, COALESCE(due_date, \'9999\'), id')),
    ethics: by(q('SELECT * FROM ethics_reviews WHERE user_id = ? AND deleted_at IS NULL AND project_id IN ($IDS) ORDER BY id DESC')),
    submissions: by(q('SELECT * FROM research_submissions WHERE user_id = ? AND deleted_at IS NULL AND project_id IN ($IDS) ORDER BY id DESC')),
    documents: by(q(`SELECT d.*, (SELECT COUNT(*) FROM research_sections s WHERE s.document_id = d.id AND s.deleted_at IS NULL) AS sections,
        (SELECT COUNT(*) FROM research_sections s WHERE s.document_id = d.id AND s.deleted_at IS NULL AND s.status IN ('complete','not_applicable')) AS sections_done
      FROM research_documents d WHERE d.user_id = ? AND d.deleted_at IS NULL AND d.project_id IN ($IDS) ORDER BY d.updated_at DESC`)),
    tasks: by(q("SELECT * FROM tasks WHERE user_id = ? AND deleted_at IS NULL AND linked_entity_type = 'research_projects' AND linked_entity_id IN ($IDS) ORDER BY COALESCE(due_date, '9999')"), 'linked_entity_id'),
    instruments: by(q(`SELECT i.*, ip.project_id FROM research_instruments i JOIN research_instrument_projects ip ON ip.instrument_id = i.id
      WHERE i.user_id = ? AND i.deleted_at IS NULL AND ip.project_id IN ($IDS)`)),
    literature: by(q(`SELECT l.id, l.title, l.authors, l.year, l.theme, pl.project_id FROM literature l JOIN research_project_literature pl ON pl.literature_id = l.id
      WHERE l.user_id = ? AND l.deleted_at IS NULL AND pl.project_id IN ($IDS)`)),
  };
}

/** Progress from milestones only: done ÷ (all − skipped). Null when no milestones are defined. */
export function progressOf(milestones = []) {
  const counted = milestones.filter((m) => m.status !== 'skipped');
  const done = counted.filter((m) => m.status === 'done').length;
  return { done, total: counted.length, pct: counted.length ? Math.round((done / counted.length) * 100) : null };
}

/** The next recommended action, from what is recorded (overdue first, then revisions, then the next milestone). */
export function nextAction(p, r) {
  const ms = (r.milestones || []).filter((m) => m.status === 'pending');
  const overdue = ms.filter((m) => m.due_date && m.due_date < today()).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  if (overdue) return { text: `Complete “${overdue.title}” (overdue since ${overdue.due_date})`, kind: 'milestone', id: overdue.id, urgent: true };
  const eth = (r.ethics || []).find((e) => e.status === 'revisions_required');
  if (eth) return { text: `Address the ethics committee's required revisions${eth.revisions_due ? ` (due ${eth.revisions_due})` : ''}`, kind: 'ethics', id: eth.id, urgent: true };
  const sub = (r.submissions || []).find((s) => s.status === 'revision_required');
  if (sub) return { text: `Revise the manuscript for ${sub.venue || 'the journal'}${sub.revision_due ? ` (due ${sub.revision_due})` : ''}`, kind: 'submission', id: sub.id, urgent: true };
  const expiring = (r.ethics || []).find((e) => e.expiry_date && e.expiry_date >= today() && e.expiry_date <= addDays(45));
  if (expiring) return { text: `Renew ethics approval before ${expiring.expiry_date}`, kind: 'ethics', id: expiring.id, urgent: false };
  const nextMs = ms.sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.sort_order - b.sort_order)[0];
  if (nextMs) return { text: `${nextMs.title}${nextMs.due_date ? ` (due ${nextMs.due_date})` : ''}`, kind: 'milestone', id: nextMs.id, urgent: false };
  const inReview = (r.instruments || []).find((i) => i.stage === 'expert_review');
  if (inReview) return { text: `Record the expert reviews of “${inReview.title}”`, kind: 'instrument', id: inReview.id, urgent: false };
  const openTask = (r.tasks || []).find((t) => t.status === 'open' || t.status === 'in_progress');
  if (openTask) return { text: openTask.title, kind: 'task', id: openTask.id, urgent: false };
  if (p.stage === 'completed' || p.stage === 'discontinued') return null;
  return { text: 'Add a milestone for the next step', kind: 'none', id: null, urgent: false };
}

function dismissed(db, userId) { return new Set(parse(settingsRow(db, userId).dismissed_json, [])); }

/** Suggested tasks (approve, edit or dismiss): pending milestones and recorded revisions without a task yet. */
export function suggestions(db, userId, projectId) {
  const p = owned(db, userId, 'research_projects', projectId, 'Research project');
  const r = projectRows(db, userId, [p.id]);
  const have = new Set((r.tasks[p.id] || []).filter((t) => t.status !== 'cancelled').map((t) => t.title.toLowerCase()));
  const skip = dismissed(db, userId);
  const out = [];
  const add = (key, title, due, reason) => { if (!skip.has(key) && !have.has(title.toLowerCase())) out.push({ key, title, due_date: due || null, reason }); };
  for (const m of (r.milestones[p.id] || []).filter((x) => x.status === 'pending')) add(`m:${m.id}`, m.title, m.due_date, 'Milestone without a task');
  for (const e of (r.ethics[p.id] || []).filter((x) => x.status === 'revisions_required')) add(`e:${e.id}`, 'Submit ethics documentation (revised)', e.revisions_due, 'The ethics committee requires revisions');
  for (const s of (r.submissions[p.id] || [])) {
    if (s.status === 'revision_required') add(`s:${s.id}:rev`, `Revise manuscript for ${s.venue || 'the journal'}`, s.revision_due, 'Revision requested');
    if (['submitted', 'under_review'].includes(s.status) && s.submission_date && s.submission_date <= addDays(-60)) add(`s:${s.id}:fu`, `Follow up on the submission to ${s.venue || 'the journal'}`, null, 'Under review for more than 60 days');
  }
  for (const i of (r.instruments[p.id] || []).filter((x) => x.stage === 'initial')) add(`i:${i.id}`, `Request instrument validation for “${i.title}”`, null, 'Instrument not yet reviewed by experts');
  for (const d of (r.documents[p.id] || []).filter((x) => x.sections && x.sections_done < x.sections && x.status !== 'final')) {
    const missing = db.prepare("SELECT heading FROM research_sections WHERE document_id = ? AND deleted_at IS NULL AND status = 'not_started' ORDER BY sort_order LIMIT 2").all(d.id);
    for (const s of missing) add(`d:${d.id}:${s.heading}`, `Write the ${s.heading} section (${d.title})`, null, 'Section not started');
  }
  return out.slice(0, 12);
}

export function dismissSuggestion(db, userId, key) {
  const k = String(key || '').slice(0, 200);
  if (!k) throw new HttpError(422, 'Nothing to dismiss');
  const set = dismissed(db, userId); set.add(k);
  db.prepare("INSERT INTO research_settings (user_id, dismissed_json) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET dismissed_json = excluded.dismissed_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId, JSON.stringify([...set].slice(-500)));
  return { ok: true };
}

/** Add the usual milestones for chosen stages (skipping any already present). */
export function addTemplateMilestones(db, userId, projectId, stageKeys = []) {
  const p = owned(db, userId, 'research_projects', projectId, 'Research project');
  const existing = new Set(db.prepare('SELECT lower(title) t FROM research_milestones WHERE project_id = ? AND deleted_at IS NULL').all(p.id).map((r) => r.t));
  let order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) n FROM research_milestones WHERE project_id = ?').get(p.id).n;
  const made = [];
  tx(db, () => {
    for (const st of (Array.isArray(stageKeys) && stageKeys.length ? stageKeys : [p.stage || 'idea'])) {
      for (const title of MILESTONE_TEMPLATES[st] || []) {
        if (existing.has(title.toLowerCase())) continue;
        order += 1;
        made.push(create(db, userId, 'research_milestones', { project_id: p.id, title, stage: st, sort_order: order }));
        existing.add(title.toLowerCase());
      }
    }
  });
  return made;
}

// ───────────── Overview and project workspace ─────────────

function owned(db, userId, table, id, label) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`).get(Number(id), userId);
  if (!row) throw new HttpError(404, `${label} not found`);
  return row;
}

function deadlines(db, userId, horizon = 60) {
  const to = addDays(horizon);
  const out = [];
  const push = (date, kind, title, project_id, type, id) => { if (date) out.push({ date, kind, title, project_id, type, id, overdue: date < today() }); };
  for (const m of db.prepare(`SELECT m.*, p.title AS pt FROM research_milestones m JOIN research_projects p ON p.id = m.project_id
      WHERE m.user_id = ? AND m.deleted_at IS NULL AND p.deleted_at IS NULL AND p.archived_at IS NULL AND m.status = 'pending' AND m.due_date <= ?`).all(userId, to)) push(m.due_date, 'Milestone', `${m.title} — ${m.pt}`, m.project_id, 'research_milestones', m.id);
  for (const e of db.prepare('SELECT * FROM ethics_reviews WHERE user_id = ? AND deleted_at IS NULL').all(userId)) {
    if (e.status === 'revisions_required' && e.revisions_due && e.revisions_due <= to) push(e.revisions_due, 'Ethics revisions due', e.committee || 'Ethics review', e.project_id, 'ethics_reviews', e.id);
    if (e.expiry_date && e.expiry_date <= to && e.expiry_date >= addDays(-30)) push(e.expiry_date, 'Ethics approval expires', e.committee || 'Ethics approval', e.project_id, 'ethics_reviews', e.id);
  }
  for (const s of db.prepare("SELECT * FROM research_submissions WHERE user_id = ? AND deleted_at IS NULL AND status = 'revision_required' AND revision_due <= ?").all(userId, to)) push(s.revision_due, 'Revision due', `${s.title} — ${s.venue || ''}`, s.project_id, 'research_submissions', s.id);
  for (const f of db.prepare("SELECT * FROM research_funding WHERE user_id = ? AND deleted_at IS NULL AND submission_status IN ('planned','preparing') AND deadline <= ? AND deadline >= ?").all(userId, to, addDays(-7))) push(f.deadline, 'Funding deadline', `${f.opportunity}${f.organization ? ` — ${f.organization}` : ''}`, f.project_id, 'research_funding', f.id);
  for (const t of db.prepare("SELECT * FROM tasks WHERE user_id = ? AND deleted_at IS NULL AND status IN ('open','in_progress') AND module = 'research' AND due_date <= ?").all(userId, to)) push(t.due_date, 'Task', t.title, t.linked_entity_type === 'research_projects' ? t.linked_entity_id : null, 'tasks', t.id);
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 40);
}

const RESEARCH_TYPES = ['research_projects', 'research_milestones', 'research_documents', 'research_sections', 'literature', 'research_instruments', 'instrument_versions',
  'instrument_reviews', 'ethics_reviews', 'research_submissions', 'research_funding', 'research_collaborators', 'publications', 'presentations'];

function recent(db, userId, limit = 15, projectId = null) {
  const rows = db.prepare(`SELECT entity_type, entity_id, action, summary, at FROM audit_logs WHERE user_id = ? AND entity_type IN (${RESEARCH_TYPES.map(() => '?').join(',')})
    ORDER BY id DESC LIMIT 300`).all(userId, ...RESEARCH_TYPES);
  if (!projectId) return rows.slice(0, limit);
  const belongs = (r) => {
    if (r.entity_type === 'research_projects') return r.entity_id === projectId;
    const tbl = { research_milestones: 'research_milestones', research_documents: 'research_documents', ethics_reviews: 'ethics_reviews', research_submissions: 'research_submissions', research_funding: 'research_funding', research_collaborators: 'research_collaborators' }[r.entity_type];
    if (tbl) return db.prepare(`SELECT project_id FROM ${tbl} WHERE id = ?`).get(r.entity_id)?.project_id === projectId;
    if (r.entity_type === 'research_sections') return db.prepare('SELECT d.project_id FROM research_sections s JOIN research_documents d ON d.id = s.document_id WHERE s.id = ?').get(r.entity_id)?.project_id === projectId;
    return false;
  };
  return rows.filter(belongs).slice(0, limit);
}

/** Project cards (progress, next action, counts) for the given project rows. */
function shapeProjects(db, userId, projects, list = stages(db, userId)) {
  const r = projectRows(db, userId, projects.map((p) => p.id));
  const ids = projects.map((p) => p.id); const countBy = (table) => {
    const m = {}; for (const x of inChunks(ids, (c, ph) => db.prepare(`SELECT research_project_id, COUNT(*) n FROM ${table} WHERE user_id = ? AND deleted_at IS NULL AND research_project_id IN (${ph}) GROUP BY research_project_id`).all(userId, ...c))) m[x.research_project_id] = x.n;
    return m; };
  const pub = countBy('publications'); const pres = countBy('conference_presentations');
  return projects.map((p) => {
    const rr = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v[p.id] || []]));
    return {
      id: p.id, title: p.title, stage: p.stage, stage_label: stageLabel(list, p.stage), role: p.role, research_area: p.research_area, tags: p.tags,
      updated_at: p.updated_at, archived_at: p.archived_at, progress: progressOf(rr.milestones), next_action: nextAction(p, rr),
      counts: { documents: rr.documents.length, literature: rr.literature.length, instruments: rr.instruments.length, open_tasks: rr.tasks.filter((t) => ['open', 'in_progress'].includes(t.status)).length,
        publications: pub[p.id] || 0, presentations: pres[p.id] || 0 },
      ethics: rr.ethics[0] ? { status: rr.ethics[0].status, expiry_date: rr.ethics[0].expiry_date } : null,
    };
  });
}

export const BOARD_PER_STAGE = 12;

/** One page of project cards, filtered by stage and words in the title, area or tags (newest change first). */
export function projectPage(db, userId, { stage, q, archived, offset, limit } = {}) {
  const where = ['user_id = ?', 'deleted_at IS NULL', `archived_at IS ${archived === '1' || archived === true ? 'NOT ' : ''}NULL`]; const args = [userId];
  if (stage) { where.push('stage = ?'); args.push(String(stage)); }
  if (q && String(q).trim()) { const like = `%${String(q).trim().slice(0, 100)}%`; where.push('(title LIKE ? OR research_area LIKE ? OR tags LIKE ? OR problem LIKE ?)'); args.push(like, like, like, like); }
  const lim = Math.min(200, Math.max(1, Number(limit) || 60)); const off = Math.max(0, Number(offset) || 0);
  const total = db.prepare(`SELECT COUNT(*) n FROM research_projects WHERE ${where.join(' AND ')}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM research_projects WHERE ${where.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, lim, off);
  return { items: shapeProjects(db, userId, rows), total, offset: off, limit: lim };
}

export function overview(db, userId, { archived = false } = {}) {
  const list = stages(db, userId);
  const arch = `archived_at IS ${archived ? 'NOT ' : ''}NULL`;
  // Every stage's count comes from the database; only the newest few cards per stage are built, so the board stays quick at any size.
  const stageCounts = Object.fromEntries(db.prepare(`SELECT stage, COUNT(*) n FROM research_projects WHERE user_id = ? AND deleted_at IS NULL AND ${arch} GROUP BY stage`).all(userId).map((x) => [x.stage, x.n]));
  const projects = db.prepare(`SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY stage ORDER BY updated_at DESC, id DESC) AS rn FROM research_projects
    WHERE user_id = ? AND deleted_at IS NULL AND ${arch}) WHERE rn <= ? ORDER BY updated_at DESC, id DESC`).all(userId, BOARD_PER_STAGE);
  const shaped = shapeProjects(db, userId, projects, list);
  const totalProjects = Object.values(stageCounts).reduce((a, b) => a + b, 0);
  const sum = (keys, not = false) => Object.entries(stageCounts).filter(([k]) => keys.includes(k) !== not).reduce((a, [, n]) => a + n, 0);
  const captured = db.prepare(`SELECT id, title, body, event_date, created_at FROM activities WHERE user_id = ? AND deleted_at IS NULL AND kind IN ('idea','research_note')
    AND (module = 'research' OR kind = 'idea') AND developed_into_project_id IS NULL ORDER BY created_at DESC LIMIT 30`).all(userId);
  const manuscripts = db.prepare(`SELECT d.id, d.title, d.kind, d.status, d.target, d.project_id, d.updated_at, d.word_limit, p.title AS project_title,
      (SELECT COUNT(*) FROM research_sections s WHERE s.document_id = d.id AND s.deleted_at IS NULL) AS sections,
      (SELECT COUNT(*) FROM research_sections s WHERE s.document_id = d.id AND s.deleted_at IS NULL AND s.status IN ('complete','not_applicable')) AS sections_done
    FROM research_documents d LEFT JOIN research_projects p ON p.id = d.project_id WHERE d.user_id = ? AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 30`).all(userId);
  const submissions = db.prepare(`SELECT s.*, p.title AS project_title FROM research_submissions s LEFT JOIN research_projects p ON p.id = s.project_id
    WHERE s.user_id = ? AND s.deleted_at IS NULL ORDER BY s.updated_at DESC LIMIT 40`).all(userId);
  const counts = {
    publications: db.prepare('SELECT COUNT(*) n FROM publications WHERE user_id = ? AND deleted_at IS NULL').get(userId).n,
    presentations: db.prepare('SELECT COUNT(*) n FROM conference_presentations WHERE user_id = ? AND deleted_at IS NULL').get(userId).n,
    literature: db.prepare('SELECT COUNT(*) n FROM literature WHERE user_id = ? AND deleted_at IS NULL').get(userId).n,
    instruments: db.prepare('SELECT COUNT(*) n FROM research_instruments WHERE user_id = ? AND deleted_at IS NULL').get(userId).n,
    archived: db.prepare('SELECT COUNT(*) n FROM research_projects WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NOT NULL').get(userId).n,
  };
  return {
    stages: list, projects: shaped, stage_counts: stageCounts, total_projects: totalProjects, board_per_stage: BOARD_PER_STAGE,
    groups: { active: sum(['idea', 'question', 'completed', 'discontinued'], true), in_development: sum(['idea', 'question']), completed: stageCounts.completed || 0 },
    captured, manuscripts, submissions, deadlines: deadlines(db, userId), recent: recent(db, userId), counts,
    next_actions: shaped.filter((p) => p.next_action && p.next_action.kind !== 'none').sort((a, b) => Number(b.next_action.urgent) - Number(a.next_action.urgent)).slice(0, 6)
      .map((p) => ({ project_id: p.id, project: p.title, ...p.next_action })),
  };
}

// ── Research statistics (the dashboard) ──────────────────
// Counts only, straight from the records: nothing is estimated. "Per year" uses each record's own date (a project's
// start date, a publication's date, a presentation's date, a validation's filing year); undated records are counted
// in the totals and reported as undated rather than guessed into a year.
export function researchStats(db, userId, { years: span = 6 } = {}) {
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: Math.max(1, Math.min(12, Number(span) || 6)) }, (_, i) => thisYear - i);
  const one = (sql, ...a) => db.prepare(sql).get(userId, ...a);
  const all = (sql, ...a) => db.prepare(sql).all(userId, ...a);
  const byYear = (rows) => { const m = Object.fromEntries(years.map((y) => [y, 0])); let undated = 0; let earlier = 0;
    for (const r of rows) { const y = Number(String(r.y || '').slice(0, 4)); if (!y) undated += r.n; else if (y in m) m[y] += r.n; else if (y < years[years.length - 1]) earlier += r.n; }
    return { per_year: years.map((y) => ({ year: y, count: m[y] })), undated, earlier }; };
  const counted = (rows) => Object.fromEntries(rows.map((r) => [r.k ?? 'none', r.n]));

  const list = stages(db, userId);
  const stageRows = all("SELECT stage AS k, COUNT(*) n FROM research_projects WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL GROUP BY stage");
  const sc = counted(stageRows);
  const projectsTotal = stageRows.reduce((a, r) => a + r.n, 0);
  const projects = {
    total: projectsTotal,
    active: projectsTotal - ['idea', 'question', 'completed', 'discontinued'].reduce((a, k) => a + (sc[k] || 0), 0),
    in_development: (sc.idea || 0) + (sc.question || 0), completed: sc.completed || 0, discontinued: sc.discontinued || 0,
    archived: one('SELECT COUNT(*) n FROM research_projects WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NOT NULL').n,
    by_stage: list.map((st) => ({ key: st.key, label: st.label, count: sc[st.key] || 0 })),
    started: byYear(all("SELECT substr(start_date, 1, 4) y, COUNT(*) n FROM research_projects WHERE user_id = ? AND deleted_at IS NULL GROUP BY y")),
  };
  const pubs = {
    total: one('SELECT COUNT(*) n FROM publications WHERE user_id = ? AND deleted_at IS NULL').n,
    published: one("SELECT COUNT(*) n FROM publications WHERE user_id = ? AND deleted_at IS NULL AND status = 'published'").n,
    ...byYear(all("SELECT substr(publication_date, 1, 4) y, COUNT(*) n FROM publications WHERE user_id = ? AND deleted_at IS NULL GROUP BY y")),
  };
  const pres = {
    total: one('SELECT COUNT(*) n FROM conference_presentations WHERE user_id = ? AND deleted_at IS NULL').n,
    ...byYear(all("SELECT substr(presentation_date, 1, 4) y, COUNT(*) n FROM conference_presentations WHERE user_id = ? AND deleted_at IS NULL GROUP BY y")),
  };
  const subStatus = counted(all('SELECT status AS k, COUNT(*) n FROM research_submissions WHERE user_id = ? AND deleted_at IS NULL GROUP BY status'));
  const SUB = [['planned', 'Planned'], ['in_preparation', 'In preparation'], ['submitted', 'Submitted'], ['under_review', 'Under review'], ['revision_required', 'Revision required'],
    ['accepted', 'Accepted'], ['published', 'Published'], ['presented', 'Presented'], ['rejected', 'Rejected'], ['withdrawn', 'Withdrawn']];
  const decided = ['accepted', 'published', 'presented', 'rejected'].reduce((a, k) => a + (subStatus[k] || 0), 0);
  const accepted = ['accepted', 'published', 'presented'].reduce((a, k) => a + (subStatus[k] || 0), 0);
  const submissions = { total: Object.values(subStatus).reduce((a, n) => a + n, 0), by_status: SUB.map(([k, label]) => ({ key: k, label, count: subStatus[k] || 0 })),
    decided, accepted, in_review: (subStatus.submitted || 0) + (subStatus.under_review || 0) + (subStatus.revision_required || 0) };

  const cols = matrixColumns(db, userId);
  const fc = filledSql(cols);
  const lit = { total: 0, fully_coded: 0, in_progress: 0, not_started: 0 };
  for (const r of db.prepare(`SELECT ${codingCase(fc)} AS c, COUNT(*) n FROM literature l WHERE l.user_id = ? AND l.deleted_at IS NULL GROUP BY c`).all(userId)) { lit[r.c] = r.n; lit.total += r.n; }
  lit.themes = all("SELECT theme AS k, COUNT(*) n FROM literature WHERE user_id = ? AND deleted_at IS NULL AND theme IS NOT NULL AND theme <> '' GROUP BY theme ORDER BY n DESC, theme LIMIT 6").map((r) => ({ label: r.k, count: r.n }));

  const vRows = all('SELECT year, status, role, validation_types, sample_size FROM instrument_validations WHERE user_id = ? AND deleted_at IS NULL');
  const types = new Map(); const roles = new Map();
  for (const v of vRows) {
    for (const t of String(v.validation_types || '').split(/\s*(?:;|\n)\s*/).map((x) => x.trim()).filter(Boolean)) { const k = t.toLowerCase(); const e = types.get(k) || { label: t, count: 0 }; e.count++; types.set(k, e); }
    if (v.role) roles.set(v.role, (roles.get(v.role) || 0) + 1);
  }
  const ROLE = { lead_psychometrician: 'Lead psychometrician', co_validator: 'Co-validator', expert_validator: 'Expert validator', statistician: 'Statistician', translator: 'Translator', adviser: 'Adviser', other: 'Other' };
  const validations = {
    total: vRows.length, completed: vRows.filter((v) => v.status === 'completed').length, ongoing: vRows.filter((v) => ['planned', 'ongoing'].includes(v.status)).length,
    participants: vRows.reduce((a, v) => a + (v.sample_size || 0), 0),
    ...byYear(Object.entries(vRows.reduce((m, v) => { m[v.year] = (m[v.year] || 0) + 1; return m; }, {})).map(([y, n]) => ({ y, n }))),
    by_type: [...types.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 8),
    by_role: [...roles.entries()].map(([k, n]) => ({ key: k, label: ROLE[k] || k, count: n })).sort((a, b) => b.count - a.count),
    lab: counted(all('SELECT stage AS k, COUNT(*) n FROM research_instruments WHERE user_id = ? AND deleted_at IS NULL GROUP BY stage')),
  };
  const docStatus = counted(all('SELECT status AS k, COUNT(*) n FROM research_documents WHERE user_id = ? AND deleted_at IS NULL GROUP BY status'));
  const manuscripts = { total: Object.values(docStatus).reduce((a, n) => a + n, 0),
    by_status: [['drafting', 'Drafting'], ['for_review', 'For review'], ['revising', 'Revising'], ['final', 'Final']].map(([k, label]) => ({ key: k, label, count: docStatus[k] || 0 })) };
  const today = new Date().toISOString().slice(0, 10); const soon = new Date(Date.now() + 60 * 86400e3).toISOString().slice(0, 10);
  const ethics = {
    approved: one("SELECT COUNT(*) n FROM ethics_reviews WHERE user_id = ? AND deleted_at IS NULL AND status IN ('approved','approved_with_conditions','exempt')").n,
    pending: one("SELECT COUNT(*) n FROM ethics_reviews WHERE user_id = ? AND deleted_at IS NULL AND status IN ('preparing','submitted','under_review','revisions_required')").n,
    expiring: one("SELECT COUNT(*) n FROM ethics_reviews WHERE user_id = ? AND deleted_at IS NULL AND status IN ('approved','approved_with_conditions') AND expiry_date IS NOT NULL AND expiry_date >= ? AND expiry_date <= ?", today, soon).n,
  };
  const funding = {
    applications: one("SELECT COUNT(*) n FROM research_funding WHERE user_id = ? AND deleted_at IS NULL").n,
    awarded: one("SELECT COUNT(*) n FROM research_funding WHERE user_id = ? AND deleted_at IS NULL AND award_status = 'awarded'").n,
    amounts: all("SELECT COALESCE(NULLIF(TRIM(currency), ''), 'PHP') AS k, SUM(amount) n FROM research_funding WHERE user_id = ? AND deleted_at IS NULL AND award_status = 'awarded' AND amount IS NOT NULL GROUP BY k ORDER BY n DESC").map((r) => ({ currency: r.k, amount: r.n })),
  };
  const ty = (o) => o.per_year[0].count; const ly = (o) => o.per_year[1]?.count ?? 0;
  return {
    year: thisYear, years, projects, publications: pubs, presentations: pres, submissions, literature: lit, validations, manuscripts, ethics, funding,
    this_year: { projects_started: ty(projects.started), publications: ty(pubs), presentations: ty(pres), validations: ty(validations) },
    last_year: { projects_started: ly(projects.started), publications: ly(pubs), presentations: ly(pres), validations: ly(validations) },
  };
}

export function projectWorkspace(db, userId, id) {
  const p = owned(db, userId, 'research_projects', id, 'Research project');
  const list = stages(db, userId);
  const r = projectRows(db, userId, [p.id]);
  const rr = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v[p.id] || []]));
  const instruments = rr.instruments.map((i) => ({ ...i, versions: db.prepare('SELECT COUNT(*) n FROM instrument_versions WHERE instrument_id = ? AND deleted_at IS NULL').get(i.id).n,
    reviews: db.prepare('SELECT COUNT(*) n FROM instrument_reviews WHERE instrument_id = ? AND deleted_at IS NULL').get(i.id).n }));
  return {
    project: getRecord(db, userId, 'research_projects', p.id), stage_label: stageLabel(list, p.stage), stages: list,
    milestones: rr.milestones, progress: progressOf(rr.milestones), next_action: nextAction(p, rr), suggestions: suggestions(db, userId, p.id),
    documents: rr.documents, literature: db.prepare(`SELECT l.* FROM literature l JOIN research_project_literature pl ON pl.literature_id = l.id WHERE pl.project_id = ? AND l.deleted_at IS NULL ORDER BY l.year DESC, l.title`).all(p.id),
    instruments, ethics: rr.ethics, submissions: rr.submissions, tasks: rr.tasks,
    funding: db.prepare('SELECT * FROM research_funding WHERE project_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY COALESCE(deadline, \'9999\')').all(p.id, userId),
    collaborators: db.prepare('SELECT * FROM research_collaborators WHERE project_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY name').all(p.id, userId),
    publications: db.prepare('SELECT id, title, venue, status, publication_date FROM publications WHERE research_project_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY publication_date DESC').all(p.id, userId),
    presentations: db.prepare('SELECT id, title, conference, presentation_date FROM conference_presentations WHERE research_project_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY presentation_date DESC').all(p.id, userId),
    recent: recent(db, userId, 12, p.id), milestone_templates: Object.keys(MILESTONE_TEMPLATES),
  };
}

// ───────────── Ideas ─────────────

/** Develop a captured idea (Quick Capture) into a research project, keeping the link. */
export function developIdea(db, userId, activityId) {
  const a = owned(db, userId, 'activities', activityId, 'Captured idea');
  if (a.developed_into_project_id) return getRecord(db, userId, 'research_projects', a.developed_into_project_id);
  return tx(db, () => {
    const p = create(db, userId, 'research_projects', { title: a.title, stage: 'idea', problem: a.body || null, notes: `Developed from an idea captured on ${String(a.created_at).slice(0, 10)}.` });
    db.prepare('UPDATE activities SET developed_into_project_id = ? WHERE id = ?').run(p.id, a.id);
    audit(db, userId, 'activities', a.id, 'update', `Developed captured idea into research project: ${p.title}`);
    return p;
  });
}

// ───────────── Literature ─────────────

const norm = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cleanDoi = (d) => String(d || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');

/** Possible duplicates of a reference: same DOI, or the same title (and year, when both have one). */
export function findDuplicates(db, userId, { doi, title, year, exclude } = {}) {
  const out = [];
  const d = cleanDoi(doi);
  if (d) out.push(...db.prepare('SELECT id, title, authors, year, doi FROM literature WHERE user_id = ? AND deleted_at IS NULL AND lower(doi) = lower(?)').all(userId, d));
  const t = norm(title);
  if (t.length >= 12) {
    // Narrow by the longest plain-ASCII word first (any equal title contains it), so the check stays quick in a large library.
    const word = t.split(' ').filter((w) => /^[a-z0-9]+$/.test(w)).sort((a, b) => b.length - a.length)[0];
    const rows = word && word.length >= 4
      ? db.prepare("SELECT id, title, authors, year, doi FROM literature WHERE user_id = ? AND deleted_at IS NULL AND instr(lower(title), ?) > 0").all(userId, word)
      : db.prepare('SELECT id, title, authors, year, doi FROM literature WHERE user_id = ? AND deleted_at IS NULL').all(userId);
    for (const r of rows) {
      if (norm(r.title) === t && (!year || !r.year || String(r.year) === String(year)) && !out.some((o) => o.id === r.id)) out.push(r);
    }
  }
  return out.filter((r) => r.id !== Number(exclude));
}

/** Add a reference (optionally to a project). A duplicate is not created: the existing record is linked instead. */
export function addLiterature(db, userId, body = {}) {
  const { project_id: projectId, ...input } = body;
  if (input.doi) input.doi = cleanDoi(input.doi);
  const dup = findDuplicates(db, userId, input)[0];
  return tx(db, () => {
    const rec = dup ? getRecord(db, userId, 'literature', dup.id) : create(db, userId, 'literature', input);
    if (projectId) linkLiterature(db, userId, projectId, rec.id);
    return { literature: rec, duplicate: !!dup };
  });
}

/**
 * References from a RIS or BibTeX file. Without `commit`, only says what would happen. A reference already in the
 * library (same DOI, or same title and year) is skipped, never changed; with a project, it is linked to it.
 */
export function importReferences(db, userId, buf, { commit = false, projectId = null } = {}) {
  if (projectId) owned(db, userId, 'research_projects', projectId, 'Research project');
  const file = readReferences(buf);
  const dois = new Map(); const titles = new Map();
  const remember = (id, l) => {
    const d = cleanDoi(l.doi).toLowerCase(); if (d && !dois.has(d)) dois.set(d, id);
    const t = norm(l.title); if (t.length >= 12) (titles.get(t) || titles.set(t, []).get(t)).push({ id, year: l.year });
  };
  for (const l of db.prepare('SELECT id, title, year, doi FROM literature WHERE user_id = ? AND deleted_at IS NULL').all(userId)) remember(l.id, l);
  const find = (l) => dois.get(cleanDoi(l.doi).toLowerCase()) ?? titles.get(norm(l.title))?.find((x) => !l.year || !x.year || String(x.year) === String(l.year))?.id;
  const run = () => {
    const rows = []; let added = 0; let existing = 0; let untitled = 0; const failed = [];
    file.items.forEach((l, n) => {
      if (!l.title) { untitled += 1; rows.push({ ...l, status: 'untitled' }); return; }
      const have = find(l);
      if (have !== undefined) {
        existing += 1; rows.push({ title: l.title, authors: l.authors, year: l.year, source: l.source, item_type: l.item_type, status: have === null || have < 0 ? 'repeated' : 'existing' });
        if (commit && projectId) linkLiterature(db, userId, projectId, have);
        return;
      }
      let id = -(n + 1); // a preview has no record yet; still spot the same reference twice in one file
      if (commit) {
        try { id = create(db, userId, 'literature', l).id; } catch (e) { if (!(e instanceof HttpError)) throw e; failed.push({ title: l.title, error: e.message }); return; }
        if (projectId) linkLiterature(db, userId, projectId, id);
      }
      remember(id, l); added += 1;
      rows.push({ title: l.title, authors: l.authors, year: l.year, source: l.source, item_type: l.item_type, status: 'new' });
    });
    return { format: file.format, total: file.items.length, added, existing, untitled, broken: file.broken, failed: failed.slice(0, 20), failed_count: failed.length, rows: commit ? undefined : rows.slice(0, 300) };
  };
  return commit ? tx(db, run) : run();
}

export function linkLiterature(db, userId, projectId, litId, link = true) {
  owned(db, userId, 'research_projects', projectId, 'Research project');
  owned(db, userId, 'literature', litId, 'Reference');
  if (link) db.prepare('INSERT OR IGNORE INTO research_project_literature (project_id, literature_id) VALUES (?, ?)').run(Number(projectId), Number(litId));
  else db.prepare('DELETE FROM research_project_literature WHERE project_id = ? AND literature_id = ?').run(Number(projectId), Number(litId));
  return { ok: true };
}

// ── Literature matrix ─────────────────────────────────────
// The matrix shows one column per field. Built-in fields come from the literature record; the user can show, hide
// and reorder them and add fields of their own (values kept per source in custom_json). A source is "fully coded"
// when every shown field has something in it, "in progress" when some do, "not started" when none do.
export const MATRIX_BUILTINS = [
  { key: 'sample', label: 'Sample' }, { key: 'design', label: 'Design' }, { key: 'measures', label: 'Measures', list: true },
  { key: 'findings', label: 'Key findings' }, { key: 'objectives', label: 'Objectives' }, { key: 'methodology', label: 'Methodology' },
  { key: 'limitations', label: 'Limitations' }, { key: 'relevance', label: 'Relevance to my research' }, { key: 'theme', label: 'Theme' },
  { key: 'notes', label: 'Notes' }, { key: 'reference', label: 'Reference', computed: true },
];
const MATRIX_DEFAULT = ['sample', 'design', 'measures', 'findings', 'limitations', 'relevance'];
export function matrixColumns(db, userId) {
  const saved = parse(settingsRow(db, userId).matrix_json, null);
  if (!Array.isArray(saved)) return MATRIX_BUILTINS.map((b) => ({ ...b, custom: false, visible: MATRIX_DEFAULT.includes(b.key) }))
    .sort((a, b) => (b.visible - a.visible) || (MATRIX_DEFAULT.indexOf(a.key) - MATRIX_DEFAULT.indexOf(b.key)));
  const out = saved.filter((c) => c && (c.custom || MATRIX_BUILTINS.some((b) => b.key === c.key)))
    .map((c) => { const b = MATRIX_BUILTINS.find((x) => x.key === c.key); return { key: c.key, label: c.custom ? c.label : (c.label || b.label), list: !!(b ? b.list : c.list), custom: !!c.custom, visible: c.visible !== false, ...(b?.computed ? { computed: true } : {}) }; });
  for (const b of MATRIX_BUILTINS) if (!out.some((c) => c.key === b.key)) out.push({ ...b, list: !!b.list, custom: false, visible: false });
  return out;
}
/** Save the matrix fields: [{ key?, label, visible, custom?, list? }]. New custom fields get a key from their name. */
export function saveMatrixColumns(db, userId, list) {
  if (list === null) {
    db.prepare("INSERT INTO research_settings (user_id, matrix_json) VALUES (?, NULL) ON CONFLICT(user_id) DO UPDATE SET matrix_json = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId);
    return { columns: matrixColumns(db, userId) };
  }
  if (!Array.isArray(list) || list.length > 40) throw new HttpError(422, 'Give at most 40 fields.');
  const seen = new Set(); const clean = [];
  for (const [i, c] of list.entries()) {
    const label = String(c?.label || '').trim().slice(0, 60);
    if (c?.custom) {
      if (!label) throw new HttpError(422, `Field ${i + 1} needs a name.`);
      let key = /^c_[a-z0-9_]{1,40}$/.test(String(c.key || '')) ? c.key : `c_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || i}`;
      while (seen.has(key)) key = `${key}_${i}`;
      seen.add(key); clean.push({ key, label, custom: true, list: !!c.list, visible: c.visible !== false });
    } else {
      const b = MATRIX_BUILTINS.find((x) => x.key === c?.key); if (!b || seen.has(b.key)) continue;
      seen.add(b.key); clean.push({ key: b.key, label: label || b.label, custom: false, visible: c.visible !== false });
    }
  }
  if (!clean.some((c) => c.visible)) throw new HttpError(422, 'Show at least one field.');
  db.prepare("INSERT INTO research_settings (user_id, matrix_json) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET matrix_json = excluded.matrix_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId, JSON.stringify(clean));
  audit(db, userId, 'research_settings', null, 'settings', 'Changed the literature matrix fields');
  return { columns: matrixColumns(db, userId) };
}
/** The value of one matrix field for a source (custom fields come from custom_json). */
export const matrixValue = (l, c, style) => {
  if (c.key === 'reference') return cite(l, style || 'apa7');
  if (!c.custom) return l[c.key] == null ? '' : String(l[c.key]);
  const o = typeof l.custom_json === 'string' ? parse(l.custom_json, {}) : (l.custom_json || {});
  return o && o[c.key] != null ? String(o[c.key]) : '';
};
export function codingStatus(l, columns) {
  const shown = columns.filter((c) => c.visible && !c.computed);
  const filled = shown.filter((c) => matrixValue(l, c).trim()).length;
  return filled === 0 ? 'not_started' : filled === shown.length ? 'fully_coded' : 'in_progress';
}

// ── Instrument validation register ────────────────────────
/** Validations filed by year: the years that have any (with counts, the current year always listed) and the
 *  validations of one year (or all years). */
export function validationRegister(db, userId, { year } = {}) {
  const counts = db.prepare('SELECT year, COUNT(*) n FROM instrument_validations WHERE user_id = ? AND deleted_at IS NULL GROUP BY year ORDER BY year DESC').all(userId);
  const thisYear = new Date().getFullYear();
  if (!counts.some((c) => c.year === thisYear)) counts.push({ year: thisYear, n: 0 });
  counts.sort((a, b) => b.year - a.year);
  const y = year === undefined || year === '' || year === 'all' ? null : Number(year);
  if (y !== null && !Number.isInteger(y)) throw new HttpError(422, 'Choose a year.');
  const items = db.prepare(`SELECT v.*, p.title AS project_title, i.title AS lab_title FROM instrument_validations v
    LEFT JOIN research_projects p ON p.id = v.project_id AND p.deleted_at IS NULL
    LEFT JOIN research_instruments i ON i.id = v.instrument_id AND i.deleted_at IS NULL
    WHERE v.user_id = ? AND v.deleted_at IS NULL${y !== null ? ' AND v.year = ?' : ''}
    ORDER BY v.year DESC, COALESCE(v.end_date, v.start_date, '') DESC, v.instrument COLLATE NOCASE`).all(...(y !== null ? [userId, y] : [userId]));
  return { years: counts.map((c) => ({ year: c.year, count: c.n })), total: counts.reduce((a, c) => a + c.n, 0), year: y, items };
}

/** SQL for how many of the shown matrix fields a source has filled (computed fields such as Reference don't count). */
function filledSql(columns) {
  const shown = columns.filter((c) => c.visible && !c.computed);
  const cell = (c) => (c.custom
    ? (/^[a-z0-9_]+$/.test(c.key) ? `trim(coalesce(json_extract(l.custom_json, '$.${c.key}'), ''))` : "''")
    : (/^[a-z_]+$/.test(c.key) ? `trim(coalesce(l.${c.key}, ''))` : "''"));
  return { n: shown.length, sql: shown.length ? shown.map((c) => `(CASE WHEN ${cell(c)} <> '' THEN 1 ELSE 0 END)`).join(' + ') : '0' };
}
export const citeStyle = (db, userId) => { const v = settingsRow(db, userId).cite_style; return STYLE_KEYS.includes(v) ? v : 'apa7'; };
export function setCiteStyle(db, userId, style) {
  if (!STYLE_KEYS.includes(style)) throw new HttpError(422, 'Choose a reference style from the list.');
  db.prepare("INSERT INTO research_settings (user_id, cite_style) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET cite_style = excluded.cite_style, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(userId, style);
  return { style };
}
/** Save (or clear, with empty text) the reference written by hand for one style of one source. */
export function saveReference(db, userId, id, { style, text } = {}) {
  if (!STYLE_KEYS.includes(style)) throw new HttpError(422, 'Choose a reference style from the list.');
  const row = db.prepare('SELECT id, saved_refs_json FROM literature WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(Number(id), userId);
  if (!row) throw new HttpError(404, 'That source no longer exists.');
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const refs = { ...savedRefs(row) };
  if (t) refs[style] = t; else delete refs[style];
  const json = Object.keys(refs).length ? JSON.stringify(refs) : null;
  db.prepare("UPDATE literature SET saved_refs_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND user_id = ?").run(json, row.id, userId);
  audit(db, userId, 'literature', row.id, 'update', t ? `Saved the ${STYLES.find((x) => x.key === style).label} reference` : `Went back to the generated ${STYLES.find((x) => x.key === style).label} reference`);
  return { id: row.id, saved_refs_json: refs };
}

/** One source in every style: generated text, rich HTML for copying, and any reference saved by hand. */
export function sourceReferences(db, userId, id) {
  const row = db.prepare('SELECT * FROM literature WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(Number(id), userId);
  if (!row) throw new HttpError(404, 'That source no longer exists.');
  return { id: row.id, style: citeStyle(db, userId), styles: allStyles(row) };
}
/** WHERE clause for the literature filters (shared by the matrix, its export and reference lists). */
function litWhere(userId, { project_id: projectId, q, theme, year, ids } = {}) {
  const where = ['l.user_id = ?', 'l.deleted_at IS NULL'];
  const args = [userId];
  if (projectId) { where.push('l.id IN (SELECT literature_id FROM research_project_literature WHERE project_id = ?)'); args.push(Number(projectId)); }
  if (theme) { where.push('l.theme = ?'); args.push(String(theme)); }
  if (year) { where.push('l.year = ?'); args.push(String(year).slice(0, 20)); }
  if (ids) { const list = String(ids).split(',').map(Number).filter(Number.isInteger).slice(0, 50000); where.push(`l.id IN (${list.map(() => '?').join(',') || 'NULL'})`); args.push(...list); }
  if (q) { where.push("(l.title LIKE ? OR l.authors LIKE ? OR l.tags LIKE ? OR l.source LIKE ? OR l.findings LIKE ? OR l.relevance LIKE ? OR l.measures LIKE ? OR l.sample LIKE ? OR l.doi LIKE ?)"); const like = `%${String(q).slice(0, 100)}%`; args.push(like, like, like, like, like, like, like, like, like); }
  return { where, args };
}
const CODING_KEYS = ['not_started', 'in_progress', 'fully_coded'];
// Coding counts read every matching source (about half a second for 300,000), so they are kept until anything in
// the database changes: turning pages, or coming back to the matrix, is then instant. total_changes() moves with
// every write on this connection (the app has one), so a stale count is never shown.
const countCache = new Map();
function countsFor(db, sql, args) {
  const key = `${db.prepare('SELECT total_changes() n').get().n}\u0001${sql}\u0001${JSON.stringify(args)}`;
  const hit = countCache.get(key);
  if (hit) return { ...hit };
  const counts = { not_started: 0, in_progress: 0, fully_coded: 0 };
  for (const r of db.prepare(sql).all(...args)) counts[r.c] = r.n;
  if (countCache.size > 50) countCache.delete(countCache.keys().next().value);
  countCache.set(key, counts);
  return { ...counts };
}
const codingCase = (f) => `CASE WHEN (${f.sql}) = 0 THEN 'not_started' WHEN (${f.sql}) >= ${f.n} THEN 'fully_coded' ELSE 'in_progress' END`;
// Newest year first (sources without a year come last), then by title. Matches ix_literature_order, so even page
// 3,000 of a 300,000-source library is read straight from the index instead of sorting every row.
const ORDER = 'ORDER BY l.year DESC, l.title, l.id';

/**
 * Sources for the matrix, a page at a time (100 by default), newest year first. Counts per coding status are for
 * every source that matches the filters, so the numbers stay right however large the library is. With all: true
 * every matching source is returned (used by exports and reference lists).
 */
export function literatureList(db, userId, { status, page = 1, per = 100, all = false, ...filters } = {}) {
  const columns = matrixColumns(db, userId);
  const style = citeStyle(db, userId);
  const f = filledSql(columns);
  const { where, args } = litWhere(userId, filters);
  const coding = codingCase(f);
  const counts = countsFor(db, `SELECT ${coding} AS c, COUNT(*) n FROM literature l WHERE ${where.join(' AND ')} GROUP BY c`, args);
  const matching = counts.not_started + counts.in_progress + counts.fully_coded;
  const st = CODING_KEYS.includes(status) ? status : '';
  const w = st ? [...where, `(${coding}) = ?`] : where; const a = st ? [...args, st] : args;
  const shownTotal = st ? counts[st] : matching;
  const size = all ? shownTotal : Math.min(500, Math.max(10, Number(per) || 100));
  const pages = Math.max(1, Math.ceil(shownTotal / size));
  const pg = all ? 1 : Math.min(pages, Math.max(1, Math.floor(Number(page) || 1)));
  const rows = db.prepare(`SELECT l.*, ${coding} AS coding, (SELECT group_concat(project_id) FROM research_project_literature WHERE literature_id = l.id) AS project_ids
    FROM literature l WHERE ${w.join(' AND ')} ${ORDER}${all ? '' : ' LIMIT ? OFFSET ?'}`).all(...a, ...(all ? [] : [size, (pg - 1) * size]));
  return {
    total: matching, shown: shownTotal, counts, page: pg, per: size, pages, columns, style,
    items: rows.map((r, i) => ({ ...r, custom_json: parse(r.custom_json, {}), saved_refs_json: parse(r.saved_refs_json, {}), project_ids: r.project_ids ? String(r.project_ids).split(',').map(Number) : [], ref: cite(r, style, (pg - 1) * size + i + 1), ref_html: toHtml(refPartsFor(r, style, (pg - 1) * size + i + 1)), apa: cite(r, 'apa7') })),
    years: db.prepare("SELECT DISTINCT year FROM literature WHERE user_id = ? AND deleted_at IS NULL AND year IS NOT NULL AND year <> '' ORDER BY year DESC").all(userId).map((r) => r.year),
    themes: db.prepare("SELECT DISTINCT theme FROM literature WHERE user_id = ? AND deleted_at IS NULL AND theme IS NOT NULL AND theme <> '' ORDER BY theme").all(userId).map((r) => r.theme),
  };
}
/** Every matching source, one at a time (exports of very large libraries), with its coding status. */
export function* literatureRows(db, userId, { status, ...filters } = {}) {
  const columns = matrixColumns(db, userId);
  const f = filledSql(columns);
  const { where, args } = litWhere(userId, filters);
  const coding = codingCase(f);
  const st = CODING_KEYS.includes(status) ? status : '';
  const w = st ? [...where, `(${coding}) = ?`] : where; const a = st ? [...args, st] : args;
  for (const r of db.prepare(`SELECT l.*, ${coding} AS coding FROM literature l WHERE ${w.join(' AND ')} ${ORDER}`).iterate(...a)) yield { ...r, custom_json: parse(r.custom_json, {}) };
}
export function literatureCount(db, userId, { status, ...filters } = {}) {
  const f = filledSql(matrixColumns(db, userId));
  const { where, args } = litWhere(userId, filters);
  const st = CODING_KEYS.includes(status) ? status : '';
  return db.prepare(`SELECT COUNT(*) n FROM literature l WHERE ${[...where, ...(st ? [`(${codingCase(f)}) = ?`] : [])].join(' AND ')}`).get(...args, ...(st ? [st] : [])).n;
}

// APA 7 (kept for older callers; every style lives in cite.js).
export function authorsAPA(authors) { const p = citeParts({ authors, title: 'x', year: '1' }, 'apa7'); const t = p.map((x) => x.t).join(''); return t.slice(0, t.indexOf(' (1)')).replace(/\.$/, (m) => (/\b\p{Lu}\.$/u.test(t.slice(0, t.indexOf(' (1)'))) ? m : '')); }
export const apaParts = (l) => refPartsFor(l, 'apa7');
export const apa = (l) => cite(l, 'apa7');

/** A reference list in any style (text, sorted as the style wants) or a reference-manager file. Built row by row
 *  so a library of hundreds of thousands of sources stays quick. */
export function citations(db, userId, { project_id: projectId, format, ids, q, theme, year, status } = {}) {
  const fmt = format || citeStyle(db, userId);
  const filters = { project_id: projectId, ids, q, theme, year, status };
  const ex = EXCHANGE.find((e) => e.key === fmt);
  if (ex) {
    const rows = [...literatureRows(db, userId, filters)];
    return { mime: ex.mime, ext: ex.ext, body: exchange(rows, fmt) };
  }
  if (fmt === 'apa') return citations(db, userId, { ...filters, format: 'apa7' });
  if (!STYLE_KEYS.includes(fmt)) throw new HttpError(422, 'Choose a reference style or a reference-manager format from the list.');
  const list = referenceList(db, userId, fmt, filters);
  return { mime: 'text/plain; charset=utf-8', ext: 'txt', body: list.map((r) => r.text).join('\n\n') };
}
/** Sorted references in a style: alphabetical for author-date and author-page styles, numbered in list order for
 *  the numbered styles (IEEE, Vancouver, AMA, ACS). */
export function referenceList(db, userId, style, filters = {}) {
  const numbered = NUMBERED.has(style);
  const out = [];
  for (const r of literatureRows(db, userId, filters)) out.push({ row: r, key: numbered ? '' : cite(r, style).toLocaleLowerCase() });
  if (!numbered) out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out.map((o, i) => ({ id: o.row.id, n: i + 1, row: o.row, text: cite(o.row, style, i + 1) }));
}
export { STYLES as REFERENCE_STYLES, EXCHANGE as REFERENCE_EXCHANGE, citeParts };

// ───────────── Instruments ─────────────

export function instrumentWorkspace(db, userId, id) {
  const i = owned(db, userId, 'research_instruments', id, 'Instrument');
  return {
    instrument: getRecord(db, userId, 'research_instruments', i.id),
    versions: db.prepare('SELECT * FROM instrument_versions WHERE instrument_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY version_no DESC').all(i.id, userId)
      .map((v) => ({ ...v, structure: parse(v.structure_json, { dimensions: [] }), structure_json: undefined })),
    reviews: db.prepare('SELECT * FROM instrument_reviews WHERE instrument_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY COALESCE(review_date, created_at) DESC').all(i.id, userId),
    projects: db.prepare('SELECT p.id, p.title FROM research_projects p JOIN research_instrument_projects ip ON ip.project_id = p.id WHERE ip.instrument_id = ? AND p.deleted_at IS NULL').all(i.id),
  };
}

/** Instrument structure: dimensions → items, each item with its text and optional reverse scoring. */
export function cleanStructure(s) {
  const dims = Array.isArray(s?.dimensions) ? s.dimensions : [];
  if (dims.length > 60) throw new HttpError(422, 'At most 60 dimensions');
  return { dimensions: dims.map((d) => ({
    name: String(d?.name || '').slice(0, 200), description: String(d?.description || '').slice(0, 2000),
    items: (Array.isArray(d?.items) ? d.items : []).slice(0, 300).map((it) => ({ text: String(it?.text || '').slice(0, 2000), reverse: !!it?.reverse, note: String(it?.note || '').slice(0, 1000) })),
  })) };
}

/** Create an instrument with its first version (and project link). */
export function createInstrument(db, userId, body = {}) {
  const { project_id: projectId, ...input } = body;
  return tx(db, () => {
    const inst = create(db, userId, 'research_instruments', { stage: 'initial', ...input });
    create(db, userId, 'instrument_versions', { instrument_id: inst.id, version_no: 1, label: 'Initial instrument', stage: 'initial', structure_json: { dimensions: [] } });
    if (projectId) linkInstrument(db, userId, inst.id, projectId);
    return instrumentWorkspace(db, userId, inst.id);
  });
}

export function linkInstrument(db, userId, instrumentId, projectId, link = true) {
  owned(db, userId, 'research_instruments', instrumentId, 'Instrument');
  owned(db, userId, 'research_projects', projectId, 'Research project');
  if (link) db.prepare('INSERT OR IGNORE INTO research_instrument_projects (instrument_id, project_id) VALUES (?, ?)').run(Number(instrumentId), Number(projectId));
  else db.prepare('DELETE FROM research_instrument_projects WHERE instrument_id = ? AND project_id = ?').run(Number(instrumentId), Number(projectId));
  return instrumentWorkspace(db, userId, instrumentId);
}

/** Save the structure of a version. A final version is preserved: start a revision instead. */
export function saveVersion(db, userId, versionId, body = {}) {
  const v = owned(db, userId, 'instrument_versions', versionId, 'Instrument version');
  if (v.stage === 'final') throw new HttpError(409, 'This is the final approved version and is kept as it is. Start a revision to change it.');
  const values = {};
  for (const k of ['label', 'instructions', 'response_scale', 'scoring', 'interpretation', 'change_notes']) if (k in body) values[k] = body[k];
  if ('structure' in body) values.structure_json = cleanStructure(body.structure);
  update(db, userId, 'instrument_versions', v.id, values);
  return instrumentWorkspace(db, userId, v.instrument_id);
}

/** Next step in the instrument's development: a new version copied from the latest (previous versions are kept). */
export function advanceInstrument(db, userId, instrumentId, stage) {
  if (!['expert_review', 'revision', 'final'].includes(stage)) throw new HttpError(422, 'Choose expert review, revision or final');
  const i = owned(db, userId, 'research_instruments', instrumentId, 'Instrument');
  const last = db.prepare('SELECT * FROM instrument_versions WHERE instrument_id = ? AND deleted_at IS NULL ORDER BY version_no DESC LIMIT 1').get(i.id);
  return tx(db, () => {
    if (stage === 'expert_review' && last && last.stage === 'initial') {
      // Sending the initial instrument for review does not create a copy: the reviewed version is that one.
      update(db, userId, 'instrument_versions', last.id, { stage: 'expert_review' });
    } else {
      const label = { revision: 'Revised instrument', final: 'Final instrument', expert_review: 'Instrument for review' }[stage];
      create(db, userId, 'instrument_versions', {
        instrument_id: i.id, version_no: (last?.version_no || 0) + 1, label: `${label} (v${(last?.version_no || 0) + 1})`, stage,
        instructions: last?.instructions, response_scale: last?.response_scale, scoring: last?.scoring, interpretation: last?.interpretation,
        structure_json: parse(last?.structure_json, { dimensions: [] }), change_notes: null,
      });
    }
    update(db, userId, 'research_instruments', i.id, { stage });
    return instrumentWorkspace(db, userId, i.id);
  });
}

// ───────────── Writing (proposals, concept papers, methodology, manuscripts) ─────────────

export const TEMPLATES = {
  proposal: ['Background of the Study', 'Statement of the Problem', 'Research Objectives', 'Research Hypotheses', 'Significance of the Study', 'Scope and Delimitations',
    'Theoretical Framework', 'Conceptual Framework', 'Definition of Terms', 'Review of Related Literature', 'Research Design', 'Research Participants or Respondents',
    'Sampling Approach', 'Research Instruments', 'Data Collection Procedures', 'Ethical Considerations', 'References'],
  concept_paper: ['Rationale', 'Statement of the Problem', 'Objectives', 'Significance', 'Proposed Methodology', 'Expected Outputs', 'Work Plan', 'References'],
  methodology: ['Research Design', 'Research Approach', 'Research Setting', 'Population and Participants', 'Sampling Technique', 'Sample Size Rationale',
    'Research Instruments', 'Instrument Sources and Permissions', 'Operational Definitions', 'Data Collection Procedures', 'Ethical Considerations'],
  manuscript: ['Abstract', 'Introduction', 'Literature Review', 'Methodology', 'Results', 'Discussion', 'Conclusions and Recommendations', 'References', 'Appendices', 'Acknowledgments'],
  other: ['Introduction'],
};
const KIND_LABEL = { proposal: 'Research Proposal', concept_paper: 'Concept Paper', methodology: 'Research Methodology', manuscript: 'Manuscript', other: 'Research Document' };
const keyOf = (h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Create a writing document from its template. Sections already written elsewhere can be reused (copy_from). */
export function createDocument(db, userId, body = {}) {
  const kind = TEMPLATES[body.kind] ? body.kind : 'proposal';
  const proj = body.project_id ? owned(db, userId, 'research_projects', body.project_id, 'Research project') : null;
  const src = body.copy_from ? owned(db, userId, 'research_documents', body.copy_from, 'Document') : null;
  return tx(db, () => {
    const d = create(db, userId, 'research_documents', { project_id: proj?.id || null, kind, title: body.title || `${KIND_LABEL[kind]}${proj ? ` — ${proj.title}` : ''}`.slice(0, 500), target: body.target || null, word_limit: body.word_limit || null });
    const reuse = src ? db.prepare('SELECT * FROM research_sections WHERE document_id = ? AND deleted_at IS NULL').all(src.id) : [];
    TEMPLATES[kind].forEach((h, i) => {
      const prior = reuse.find((s) => s.section_key === keyOf(h) || s.heading.toLowerCase() === h.toLowerCase());
      create(db, userId, 'research_sections', { document_id: d.id, section_key: keyOf(h), heading: h, sort_order: i + 1,
        body: prior?.body || null, status: prior?.body ? 'drafting' : 'not_started' });
    });
    return documentView(db, userId, d.id);
  });
}

export function documentView(db, userId, id) {
  const d = owned(db, userId, 'research_documents', id, 'Document');
  const sections = db.prepare('SELECT * FROM research_sections WHERE document_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY sort_order, id').all(d.id, userId)
    .map((s) => { const body = parse(s.body, null); return { ...s, body, words: body ? wordCount(body) : 0 }; });
  const words = sections.filter((s) => s.status !== 'not_applicable').reduce((n, s) => n + s.words, 0);
  const project = d.project_id ? db.prepare('SELECT id, title, stage FROM research_projects WHERE id = ?').get(d.project_id) : null;
  return { document: getRecord(db, userId, 'research_documents', d.id), project, sections, words, checklist: checklist(db, userId, d, sections, words), kind_label: KIND_LABEL[d.kind] };
}

function checklist(db, userId, d, sections, words) {
  const items = [];
  const open = sections.filter((s) => !['complete', 'not_applicable'].includes(s.status));
  items.push({ ok: !open.length, label: open.length ? `${open.length} section${open.length === 1 ? '' : 's'} not marked complete: ${open.slice(0, 4).map((s) => s.heading).join(', ')}${open.length > 4 ? '…' : ''}` : 'Every section is complete or marked not applicable' });
  if (d.word_limit) items.push({ ok: words <= d.word_limit, label: `${words.toLocaleString('en')} of ${d.word_limit.toLocaleString('en')} words` });
  const abstract = sections.find((s) => s.section_key === 'abstract');
  if (abstract && abstract.status !== 'not_applicable') items.push({ ok: abstract.words > 0 && abstract.words <= 300, label: abstract.words ? `Abstract: ${plural(abstract.words, 'word')}${abstract.words > 300 ? ' (most journals ask for 150–300)' : ''}` : 'Abstract not written yet' });
  const refs = sections.find((s) => s.section_key === 'references');
  const linked = d.project_id ? db.prepare('SELECT COUNT(*) n FROM research_project_literature WHERE project_id = ?').get(d.project_id).n : 0;
  if (refs && refs.status !== 'not_applicable') items.push({ ok: refs.words > 0 || linked > 0, label: refs.words > 0 ? 'References written' : linked ? `References: ${linked} linked source${linked === 1 ? '' : 's'} will be listed in APA style on export` : 'No references written or linked yet' });
  if (d.kind === 'manuscript') items.push({ ok: !!d.target, label: d.target ? `Target: ${d.target}` : 'No target journal or conference set' });
  if (d.project_id && ['manuscript', 'proposal'].includes(d.kind)) {
    const eth = db.prepare('SELECT status FROM ethics_reviews WHERE project_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(d.project_id);
    if (d.kind === 'manuscript') items.push({ ok: !eth || ['approved', 'approved_with_conditions', 'exempt'].includes(eth.status), label: eth ? `Ethics: ${eth.status.replace(/_/g, ' ')}` : 'No ethics review recorded for this project (fine if none was required)' });
  }
  return items;
}

function snapshotSection(db, userId, s, reason, force = false) {
  if (!s.body) return;
  const last = db.prepare('SELECT body, created_at FROM research_section_versions WHERE section_id = ? ORDER BY id DESC LIMIT 1').get(s.id);
  if (last && last.body === s.body) return;
  if (!force && last && Date.now() - Date.parse(last.created_at) < 10 * 60 * 1000) return;
  db.prepare('INSERT INTO research_section_versions (user_id, section_id, body, words, reason) VALUES (?, ?, ?, ?, ?)').run(userId, s.id, s.body, wordCount(parse(s.body, { type: 'doc' })), reason);
  db.prepare('DELETE FROM research_section_versions WHERE section_id = ? AND id NOT IN (SELECT id FROM research_section_versions WHERE section_id = ? ORDER BY id DESC LIMIT 40)').run(s.id, s.id);
}

/** Autosave a section's text (and optionally its status or notes); keeps recovery points while writing. */
export function saveSection(db, userId, id, body = {}) {
  const s = owned(db, userId, 'research_sections', id, 'Section');
  if (body.base_updated_at && body.base_updated_at !== s.updated_at) throw new HttpError(409, 'This section was changed in another window. Reload to see the latest text; yours is still in the editor.');
  return tx(db, () => {
    const sets = []; const args = [];
    if ('body' in body) {
      const doc = sanitize(body.body);
      snapshotSection(db, userId, s, 'autosave');
      sets.push('body = ?'); args.push(JSON.stringify(doc));
      if (s.status === 'not_started' && wordCount(doc) > 0 && !('status' in body)) { sets.push("status = 'drafting'"); }
    }
    if ('status' in body) {
      if (!['not_started', 'drafting', 'complete', 'not_applicable'].includes(body.status)) throw new HttpError(422, 'Unknown section status');
      sets.push('status = ?'); args.push(body.status);
    }
    if ('notes' in body) { sets.push('notes = ?'); args.push(body.notes == null ? null : String(body.notes).slice(0, 20000)); }
    if ('heading' in body) { const h = String(body.heading || '').trim().slice(0, 500); if (!h) throw new HttpError(422, 'A section needs a heading'); sets.push('heading = ?'); args.push(h); }
    if (!sets.length) return { updated_at: s.updated_at };
    db.prepare(`UPDATE research_sections SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(...args, s.id);
    db.prepare("UPDATE research_documents SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(s.document_id);
    const row = owned(db, userId, 'research_sections', id, 'Section');
    reindex(db, getResource('research_sections'), row);
    if ('status' in body || 'heading' in body) audit(db, userId, 'research_sections', s.id, 'update', `Section “${row.heading}”: ${row.status.replace(/_/g, ' ')}`);
    else if (s.body !== row.body) audit(db, userId, 'research_sections', s.id, 'update', `Edited section “${row.heading}” (${wordCount(parse(row.body, { type: 'doc' }))} words)`);
    return { updated_at: row.updated_at, status: row.status, words: wordCount(parse(row.body, { type: 'doc' })) };
  });
}

export function sectionVersions(db, userId, id) {
  owned(db, userId, 'research_sections', id, 'Section');
  return db.prepare('SELECT id, words, reason, created_at FROM research_section_versions WHERE section_id = ? ORDER BY id DESC').all(Number(id));
}
export function restoreSectionVersion(db, userId, id, versionId) {
  const s = owned(db, userId, 'research_sections', id, 'Section');
  const v = db.prepare('SELECT * FROM research_section_versions WHERE id = ? AND section_id = ?').get(Number(versionId), s.id);
  if (!v) throw new HttpError(404, 'Recovery point not found');
  tx(db, () => {
    snapshotSection(db, userId, s, 'before restore', true);
    db.prepare("UPDATE research_sections SET body = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(v.body, s.id);
    reindex(db, getResource('research_sections'), owned(db, userId, 'research_sections', id, 'Section'));
    audit(db, userId, 'research_sections', s.id, 'restore', `Restored section “${s.heading}” to ${v.created_at}`);
  });
  return documentView(db, userId, s.document_id);
}

/** Add a section (or reorder: pass sort_order). */
export function addSection(db, userId, documentId, heading) {
  const d = owned(db, userId, 'research_documents', documentId, 'Document');
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) n FROM research_sections WHERE document_id = ?').get(d.id).n;
  create(db, userId, 'research_sections', { document_id: d.id, heading: String(heading || 'New section').slice(0, 500), sort_order: max + 1, section_key: keyOf(String(heading || 'section')) });
  return documentView(db, userId, d.id);
}

// ───────────── Dissemination ─────────────

/** Record an accepted/published/presented submission in the portfolio, filling the existing record when linked. */
export function recordSubmission(db, userId, id) {
  const s = owned(db, userId, 'research_submissions', id, 'Submission');
  const prof = db.prepare('SELECT full_name FROM professional_profiles WHERE user_id = ?').get(userId) || {};
  const collab = s.project_id ? db.prepare("SELECT name FROM research_collaborators WHERE project_id = ? AND deleted_at IS NULL AND status <> 'inactive' ORDER BY id").all(s.project_id).map((c) => c.name) : [];
  const authors = [prof.full_name, ...collab].filter(Boolean).join('; ') || prof.full_name || 'Author';
  return tx(db, () => {
    if (s.kind === 'conference') {
      if (!['accepted', 'presented', 'published'].includes(s.status)) throw new HttpError(422, 'Record a conference submission once it is accepted or presented.');
      const values = { research_project_id: s.project_id, title: s.title, authors, conference: s.venue || 'Conference', presentation_date: s.publication_date || s.acceptance_date || null };
      const rec = s.presentation_id ? update(db, userId, 'presentations', s.presentation_id, values) : create(db, userId, 'presentations', values);
      db.prepare('UPDATE research_submissions SET presentation_id = ? WHERE id = ?').run(rec.id, s.id);
      return { type: 'presentations', record: rec };
    }
    if (!['accepted', 'published'].includes(s.status)) throw new HttpError(422, 'Record a submission in your portfolio once it is accepted or published.');
    const values = { research_project_id: s.project_id, title: s.title, authors, venue: s.venue || null, publication_type: s.kind === 'book' ? 'book_chapter' : 'journal_article',
      status: s.status === 'published' ? 'published' : 'accepted', publication_date: s.publication_date || null, doi: s.doi ? cleanDoi(s.doi) : null, url: s.url || null };
    const rec = s.publication_id ? update(db, userId, 'publications', s.publication_id, values) : create(db, userId, 'publications', values);
    db.prepare('UPDATE research_submissions SET publication_id = ? WHERE id = ?').run(rec.id, s.id);
    return { type: 'publications', record: rec };
  });
}

export { owned, KIND_LABEL, para, plainText };
