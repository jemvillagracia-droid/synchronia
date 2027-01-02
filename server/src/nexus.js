// Central Nexus: dashboard aggregation, notifications, global search and quick capture.
// Every number here is computed from stored records — nothing is estimated or invented.
import { RESOURCES, PORTFOLIO_GROUPS } from './resources.js';
import { HttpError, create, missingRecommended } from './repo.js';
import { pendingCount } from './cv/model.js';

export const WIDGETS = [
  { id: 'profile', title: 'Professional Profile' },
  { id: 'development', title: 'Academic Development' },
  { id: 'deadlines', title: 'Upcoming Deadlines' },
  { id: 'research', title: 'Research Productivity' },
  { id: 'extension', title: 'Extension Activities' },
  { id: 'pd', title: 'Professional Development' },
  { id: 'recent_records', title: 'Recently Updated Records' },
  { id: 'accomplishments', title: 'Recent Accomplishments' },
  { id: 'recent_cvs', title: 'Generated CV Documents' },
  { id: 'captures', title: 'Captured Notes & Ideas' },
];

/** The training year holding `day`, from the user's own start month, with their target hours. */
function trainingYear(db, userId, day) {
  const p = db.prepare('SELECT training_target, training_year_start FROM user_profiles WHERE user_id = ?').get(userId) || {};
  const start = p.training_year_start || 1; const mm = String(start).padStart(2, '0');
  const y = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < start ? 1 : 0);
  return { start, target: p.training_target || 40, label: start === 1 ? String(y) : `${y}–${String(y + 1).slice(2)}`, args: [userId, mm, `${y}-${mm}`, mm, `${y + 1}-${mm}`] };
}
// A date with only a year belongs to the training year that starts in it. Takes trainingYear().args after the user.
const TRAINING_DAY = "(CASE WHEN length(start_date) = 4 THEN start_date || '-' || ? ELSE start_date END)";
const IN_TRAINING_YEAR = `start_date IS NOT NULL AND ${TRAINING_DAY} >= ? AND ${TRAINING_DAY} < ?`;

/** Default widget order shifts with the user's role, until they customise it. */
const MODE_PRIORITY = {
  instructor: ['profile', 'deadlines', 'development', 'pd', 'research', 'extension'],
  researcher: ['profile', 'research', 'deadlines', 'development', 'extension', 'pd'],
  faculty_development: ['profile', 'development', 'pd', 'deadlines', 'research', 'extension'],
};

export function defaultLayout(mode = 'instructor') {
  const first = MODE_PRIORITY[mode] || MODE_PRIORITY.instructor;
  const ids = [...first, ...WIDGETS.map((w) => w.id).filter((id) => !first.includes(id))];
  return ids.map((id) => ({ id, visible: true }));
}

/** Merge a stored layout with the current widget catalogue (handles new/removed widgets). */
export function normaliseLayout(stored, mode) {
  if (!Array.isArray(stored)) return defaultLayout(mode);
  const known = new Set(WIDGETS.map((w) => w.id));
  const seen = new Set();
  const out = [];
  for (const w of stored) {
    if (w && known.has(w.id) && !seen.has(w.id)) { out.push({ id: w.id, visible: w.visible !== false }); seen.add(w.id); }
  }
  for (const w of WIDGETS) if (!seen.has(w.id)) out.push({ id: w.id, visible: true });
  return out;
}

// Dates use the server's local calendar day (the app runs on the user's own machine / timezone).
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => ymd(new Date());
const addDays = (d, n) => { const [y, m, day] = d.split('-').map(Number); return ymd(new Date(y, m - 1, day + n)); };
const count = (db, table, userId, extra = '', ...params) =>
  db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE user_id = ? AND deleted_at IS NULL ${extra}`).get(userId, ...params).n;
const groupCount = (db, table, col, userId) =>
  Object.fromEntries(db.prepare(`SELECT ${col} k, COUNT(*) n FROM ${table} WHERE user_id = ? AND deleted_at IS NULL GROUP BY ${col}`).all(userId).map((r) => [r.k, r.n]));

function evidencedCount(db, r, userId) {
  return db.prepare(`SELECT COUNT(DISTINCT e.entity_id) n FROM evidence_links e
       JOIN ${r.table} x ON x.id = e.entity_id
       JOIN external_file_references f ON f.id = e.file_ref_id AND f.deleted_at IS NULL
       WHERE e.entity_type = ? AND x.user_id = ? AND x.deleted_at IS NULL`).get(r.key, userId).n;
}

const PROFILE_FIELDS = ['full_name', 'professional_title', 'academic_designation', 'biography', 'email', 'phone', 'specialization', 'research_interests', 'current_position', 'current_institution'];

export function profileRow(db, userId) {
  return db.prepare('SELECT * FROM professional_profiles WHERE user_id = ?').get(userId);
}

export function nexus(db, userId) {
  const t = today();
  const prefs = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
  const mode = MODE_PRIORITY[prefs?.academic_mode] ? prefs.academic_mode : 'instructor';
  let stored = null;
  try { stored = prefs?.dashboard_layout ? JSON.parse(prefs.dashboard_layout) : null; } catch { stored = null; }

  // Profile & position
  const p = profileRow(db, userId) || {};
  const filled = PROFILE_FIELDS.filter((f) => p[f] && String(p[f]).trim());
  const currentEmployment = db.prepare(`SELECT position, institution, office, start_date FROM employment_records
     WHERE user_id = ? AND deleted_at IS NULL AND is_current = 1 ORDER BY start_date DESC LIMIT 1`).get(userId);
  const currentAppointment = db.prepare(`SELECT academic_rank, institution, department, start_date FROM academic_appointments
     WHERE user_id = ? AND deleted_at IS NULL AND is_current = 1 ORDER BY start_date DESC LIMIT 1`).get(userId);

  // Development progress: portfolio coverage + evidence + verification
  const portfolioResources = Object.values(RESOURCES).filter((r) => r.group);
  const groups = PORTFOLIO_GROUPS.map((g) => ({
    key: g.key, label: g.label,
    count: g.resources.reduce((s, k) => s + count(db, RESOURCES[k].table, userId), 0),
  }));
  let totalRecords = 0, evidenced = 0;
  const verificationTotals = { self_reported: 0, user_confirmed: 0, evidence_verified: 0 };
  for (const r of portfolioResources) {
    totalRecords += count(db, r.table, userId);
    evidenced += evidencedCount(db, r, userId);
    for (const [k, n] of Object.entries(groupCount(db, r.table, 'verification', userId))) verificationTotals[k] = (verificationTotals[k] || 0) + n;
  }

  // Teaching
  const teaching = {
    courses: count(db, 'courses', userId),
    active_assignments: count(db, 'teaching_assignments', userId, "AND status = 'active'"),
    assignments: count(db, 'teaching_assignments', userId),
    syllabi: count(db, 'syllabi', userId),
    syllabi_approved: count(db, 'syllabi', userId, "AND status = 'approved'"),
    materials: count(db, 'instructional_materials', userId),
    assessments: count(db, 'assessments', userId),
    rubrics: count(db, 'rubrics', userId),
    tos: count(db, 'tables_of_specifications', userId),
  };

  // Research
  const research = {
    projects_by_status: groupCount(db, 'research_projects', 'status', userId),
    projects: count(db, 'research_projects', userId),
    publications_by_status: groupCount(db, 'publications', 'status', userId),
    publications: count(db, 'publications', userId),
    published: count(db, 'publications', userId, "AND status = 'published'"),
    presentations: count(db, 'conference_presentations', userId),
  };

  // Extension
  const extension = {
    by_status: groupCount(db, 'extension_projects', 'status', userId),
    total: count(db, 'extension_projects', userId),
    recent: db.prepare(`SELECT id, title, status, start_date FROM extension_projects WHERE user_id = ? AND deleted_at IS NULL
                        ORDER BY COALESCE(start_date, created_at) DESC LIMIT 4`).all(userId),
  };

  // Professional development
  const tyPd = trainingYear(db, userId, t); const year = tyPd.label;
  const pdAll = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(hours),0) hours, COALESCE(SUM(cpd_units),0) cpd FROM training_records
                            WHERE user_id = ? AND deleted_at IS NULL`).get(userId);
  const pdYear = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(hours),0) hours, COALESCE(SUM(cpd_units),0) cpd FROM training_records
                             WHERE user_id = ? AND deleted_at IS NULL AND ${IN_TRAINING_YEAR}`).get(...tyPd.args);
  const pd = {
    total: pdAll.n, hours: pdAll.hours, cpd_units: pdAll.cpd,
    year, year_total: pdYear.n, year_hours: pdYear.hours, year_cpd_units: pdYear.cpd,
    recent: db.prepare(`SELECT id, title, organizer, start_date, hours FROM training_records WHERE user_id = ? AND deleted_at IS NULL
                        ORDER BY COALESCE(start_date, created_at) DESC LIMIT 4`).all(userId),
  };

  // Deadlines (next 30 days + overdue)
  const horizon = addDays(t, 30);
  const deadlines = db.prepare(`SELECT id, title, due_date, priority, module, status, is_deadline, repeats FROM tasks
      WHERE user_id = ? AND deleted_at IS NULL AND status IN ('open','in_progress') AND due_date IS NOT NULL AND due_date <= ?
      ORDER BY due_date ASC, CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END LIMIT 12`)
    .all(userId, horizon).map((d) => ({ ...d, is_deadline: !!d.is_deadline, overdue: d.due_date < t }));
  const undatedOpen = count(db, 'tasks', userId, "AND status IN ('open','in_progress') AND due_date IS NULL");


  // Recently updated portfolio & academic records
  const recentSources = Object.values(RESOURCES).filter((r) => r.group || ['courses', 'syllabi', 'materials', 'assessments', 'extension_projects'].includes(r.key));
  const recent_records = db.prepare(recentSources.map((r) =>
    `SELECT '${r.key}' AS type, id, ${r.title} AS title, updated_at, created_at FROM ${r.table} WHERE user_id = ${Number(userId)} AND deleted_at IS NULL`,
  ).join(' UNION ALL ') + ' ORDER BY updated_at DESC LIMIT 8').all()
    .map((x) => ({ ...x, label: RESOURCES[x.type].label, module: RESOURCES[x.type].module, is_new: x.created_at === x.updated_at }));

  // Accomplishments: awards, accomplishment entries, captured accomplishments
  const accomplishments = db.prepare(`SELECT * FROM (
      SELECT 'awards' type, id, title, date_received AS event_date, verification, created_at FROM awards WHERE user_id = ?1 AND deleted_at IS NULL
      UNION ALL SELECT 'portfolio_entries', id, title, event_date, verification, created_at FROM portfolio_entries WHERE user_id = ?1 AND deleted_at IS NULL
      UNION ALL SELECT 'activities', id, title, event_date, NULL, created_at FROM activities WHERE user_id = ?1 AND deleted_at IS NULL AND kind = 'accomplishment')
      ORDER BY COALESCE(event_date, substr(created_at,1,10)) DESC LIMIT 6`).all(userId)
    .map((a) => ({ ...a, label: RESOURCES[a.type].label }));

  // CVs
  const recent_cvs = {
    profiles: count(db, 'cv_profiles', userId),
    exports: db.prepare(`SELECT x.id, x.file_name, x.format, x.created_at, p.name AS profile FROM cv_exports x
        JOIN cv_profiles p ON p.id = x.cv_profile_id WHERE x.user_id = ? ORDER BY x.created_at DESC LIMIT 5`).all(userId),
  };

  // Quick-captured notes and ideas
  const captures = db.prepare(`SELECT id, kind, title, body, event_date, created_at FROM activities
      WHERE user_id = ? AND deleted_at IS NULL AND kind IN ('idea','research_note','activity','meeting')
      ORDER BY created_at DESC LIMIT 6`).all(userId);

  const recent_changes = db.prepare(`SELECT id, entity_type, entity_id, action, summary, at FROM audit_logs
      WHERE user_id = ? AND action IN ('create','update','delete','restore') ORDER BY id DESC LIMIT 10`).all(userId);

  const command = commandDisplay(db, userId, t);
  return {
    command,
    generated_at: new Date().toISOString(),
    today: t,
    mode,
    layout: normaliseLayout(stored, mode),
    layout_customised: !!stored,
    widgets: WIDGETS,
    profile: {
      full_name: p.full_name || null, professional_title: p.professional_title || null,
      academic_designation: p.academic_designation || null, specialization: p.specialization || null,
      current_position: p.current_position || currentEmployment?.position || null,
      current_office: p.current_office || currentEmployment?.office || null,
      current_institution: p.current_institution || currentEmployment?.institution || null,
      career_goal: p.career_goal || null,
      current_appointment: currentAppointment || null,
      completeness: { filled: filled.length, total: PROFILE_FIELDS.length, missing: PROFILE_FIELDS.filter((f) => !filled.includes(f)) },
    },
    development: {
      groups, total_records: totalRecords, evidenced,
      groups_covered: groups.filter((g) => g.count > 0).length, verification: verificationTotals,
    },
    teaching, research, extension, pd,
    deadlines: { items: deadlines, undated_open: undatedOpen },
    recent_records, accomplishments, recent_cvs, captures, recent_changes,
  };
}

export function notifications(db, userId) {
  const t = today();
  const soon = addDays(t, 3);
  const items = [];
  for (const task of db.prepare(`SELECT id, title, due_date, priority FROM tasks WHERE user_id = ? AND deleted_at IS NULL
      AND status IN ('open','in_progress') AND due_date IS NOT NULL AND due_date <= ? ORDER BY due_date`).all(userId, soon)) {
    items.push({
      id: `task-${task.id}`, type: 'tasks', entity_id: task.id,
      level: task.due_date < t ? 'critical' : task.due_date === t ? 'warning' : 'info',
      title: task.title,
      detail: task.due_date < t ? `Overdue since ${task.due_date}` : task.due_date === t ? 'Due today' : `Due ${task.due_date}`,
    });
  }
  for (const c of db.prepare("SELECT id, name, version FROM cv_profiles WHERE user_id = ? AND status = 'draft' AND deleted_at IS NULL").all(userId)) {
    const n = pendingCount(db, userId, c.id);
    if (n) items.push({ id: `cv-${c.id}`, type: 'cv', entity_id: c.id, level: 'info', title: c.name, detail: `${n} new portfolio record${n === 1 ? '' : 's'} can be added to this CV` });
  }
  const expiryHorizon = addDays(t, 60);
  for (const l of db.prepare(`SELECT id, license_type, valid_until FROM licenses WHERE user_id = ? AND deleted_at IS NULL
      AND valid_until IS NOT NULL AND valid_until <= ? ORDER BY valid_until`).all(userId, expiryHorizon)) {
    items.push({
      id: `lic-${l.id}`, type: 'licenses', entity_id: l.id, level: l.valid_until < t ? 'critical' : 'warning',
      title: l.license_type, detail: l.valid_until < t ? `License expired ${l.valid_until}` : `License valid until ${l.valid_until} — renew soon`,
    });
  }
  return { items };
}

/** Professional Portfolio overview: per-category counts, verification, evidence and completeness. */
export function portfolioSummary(db, userId) {
  const t = today();
  const categories = PORTFOLIO_GROUPS.map((g) => {
    let total = 0, evidenced = 0, confirmed = 0, incomplete = 0, lastUpdated = null;
    const attention = [];
    for (const key of g.resources) {
      const r = RESOURCES[key];
      const rows = db.prepare(`SELECT * FROM ${r.table} WHERE user_id = ? AND deleted_at IS NULL`).all(userId);
      const evidencedIds = new Set(db.prepare(`SELECT DISTINCT e.entity_id id FROM evidence_links e
          JOIN external_file_references f ON f.id = e.file_ref_id AND f.deleted_at IS NULL
          WHERE e.entity_type = ? AND e.user_id = ?`).all(key, userId).map((x) => x.id));
      for (const row of rows) {
        total += 1;
        const hasEvidence = evidencedIds.has(row.id);
        if (hasEvidence) evidenced += 1;
        if (row.verification === 'user_confirmed' || row.verification === 'evidence_verified') confirmed += 1;
        const missing = missingRecommended(r, row);
        if (missing.length) incomplete += 1;
        if (!lastUpdated || row.updated_at > lastUpdated) lastUpdated = row.updated_at;
        if (!hasEvidence || missing.length) {
          attention.push({ type: key, id: row.id, title: row[r.title], label: r.label, missing, has_evidence: hasEvidence, verification: row.verification });
        }
      }
    }
    return { key: g.key, label: g.label, resources: g.resources, total, evidenced, confirmed, incomplete, last_updated: lastUpdated, attention };
  });
  const totals = categories.reduce((a, c) => ({
    total: a.total + c.total, evidenced: a.evidenced + c.evidenced, confirmed: a.confirmed + c.confirmed, incomplete: a.incomplete + c.incomplete,
  }), { total: 0, evidenced: 0, confirmed: 0, incomplete: 0 });
  const hours = db.prepare('SELECT COALESCE(SUM(hours),0) h, COALESCE(SUM(cpd_units),0) c FROM training_records WHERE user_id = ? AND deleted_at IS NULL').get(userId);
  const licences = db.prepare('SELECT valid_until FROM licenses WHERE user_id = ? AND deleted_at IS NULL').all(userId);
  const p = profileRow(db, userId) || {};
  return {
    today: t,
    totals,
    categories: categories.map(({ attention, ...c }) => ({ ...c, attention_count: attention.length })),
    attention: categories.flatMap((c) => c.attention.map((a) => ({ ...a, category: c.key }))).slice(0, 12),
    profile: {
      full_name: p.full_name || null, professional_title: p.professional_title || null,
      completeness: { filled: PROFILE_FIELDS.filter((f) => p[f] && String(p[f]).trim()).length, total: PROFILE_FIELDS.length },
    },
    development: { hours: hours.h, cpd_units: hours.c },
    licences: {
      expired: licences.filter((l) => l.valid_until && l.valid_until < t).length,
      expiring: licences.filter((l) => l.valid_until && l.valid_until >= t && l.valid_until <= addDays(t, 60)).length,
    },
  };
}

/** Full-text search across every structured record the user owns. */
export function search(db, userId, q, limit = 30, module = null) {
  const terms = String(q || '').normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || [];
  if (!terms.length) return { query: q, results: [] };
  const match = terms.slice(0, 8).map((w) => `"${w.replace(/"/g, '')}"*`).join(' ');
  const rows = db.prepare(`SELECT entity_type, entity_id, title,
        highlight(search_index, 3, '[[', ']]') AS title_hl,
        snippet(search_index, 4, '[[', ']]', '…', 14) AS snippet, bm25(search_index, 0, 0, 0, 5, 1) AS score
      FROM search_index WHERE search_index MATCH ? AND user_id = ? ORDER BY score LIMIT ?`)
    .all(match, userId, module ? 500 : Math.min(Number(limit) || 30, 100));
  return {
    query: q,
    results: rows.map((r) => ({
      type: r.entity_type,
      id: Number(r.entity_id),
      title: r.title,
      title_highlighted: r.title_hl || r.title,
      snippet: r.snippet || '',
      label: r.entity_type === 'profile' ? 'Professional Profile' : r.entity_type === 'reports' ? 'Generated Document' : r.entity_type === 'moodboards' ? 'Moodboard' : RESOURCES[r.entity_type]?.label || r.entity_type,
      module: r.entity_type === 'profile' ? 'portfolio' : r.entity_type === 'reports' ? 'intelligence' : r.entity_type === 'moodboards' ? 'moodboard' : RESOURCES[r.entity_type]?.module || 'nexus',
    })).filter((x) => !module || x.module === module).slice(0, Math.min(Number(limit) || 30, 100)),
  };
}

const CAPTURE_KINDS = ['task', 'activity', 'idea', 'research_note', 'accomplishment'];
const MODULE_FOR_KIND = { research_note: 'research', accomplishment: 'portfolio' };

/** Quick Capture writes into the proper table: tasks → tasks, everything else → activities. */
export function capture(db, userId, body) {
  const { kind, title, body: text, due_date, priority, module, event_date, is_deadline, repeats } = body || {};
  if (!CAPTURE_KINDS.includes(kind)) throw new HttpError(422, 'Choose what you are capturing.', { kind: `One of: ${CAPTURE_KINDS.join(', ')}` });
  if (kind === 'task') {
    return create(db, userId, 'tasks', {
      title, notes: text, due_date, priority: priority || 'normal', module: module || 'general', is_deadline: !!is_deadline, repeats: repeats || 'none',
    });
  }
  if (kind === 'accomplishment') {
    // Accomplishments go straight into the Professional Portfolio, self-reported until confirmed or evidenced.
    return create(db, userId, 'portfolio_entries', {
      title, description: text, event_date: event_date || today(), category: 'accomplishment', verification: 'self_reported',
    });
  }
  const activityModules = RESOURCES.activities.fields.module.values;
  return create(db, userId, 'activities', {
    kind, title, body: text, event_date: event_date || today(), source: 'quick_capture',
    module: activityModules.includes(module) ? module : MODULE_FOR_KIND[kind] || 'general',
  });
}


// ───────────────────────── Command display (Evangelion-style) ─────────────────────────
// Every figure below is computed from stored records; nothing is simulated.

const BUCKET = {
  education: 'portfolio', licenses: 'portfolio', employment: 'portfolio', appointments: 'portfolio', trainings: 'portfolio', awards: 'portfolio',
  memberships: 'portfolio', committees: 'portfolio', portfolio_entries: 'portfolio', profile: 'portfolio',
  courses: 'academic', teaching_assignments: 'academic', syllabi: 'academic', learning_outcomes: 'academic', materials: 'academic',
  assessments: 'academic', tos: 'academic', rubrics: 'academic', class_activities: 'academic', research_projects: 'academic',
  publications: 'academic', presentations: 'academic', extension_projects: 'academic', development_goals: 'academic',
  cv_profiles: 'cv', uploaded_images: 'cv',
};

function commandDisplay(db, userId, t) {
  // Activity over the last 30 days, by area
  const start = addDays(t, -29);
  const rows = db.prepare(`SELECT substr(at, 1, 10) d, entity_type, COUNT(*) n FROM audit_logs
      WHERE user_id = ? AND action IN ('create','update','delete','restore') AND substr(at, 1, 10) >= ? GROUP BY d, entity_type`).all(userId, start);
  const days = [];
  for (let i = 0; i < 30; i += 1) days.push({ date: addDays(start, i), portfolio: 0, academic: 0, cv: 0, other: 0 });
  const byDate = Object.fromEntries(days.map((d) => [d.date, d]));
  for (const r of rows) { const d = byDate[r.d]; if (d) d[BUCKET[r.entity_type] || 'other'] += r.n; }
  const sum = (from, to) => days.slice(from, to).reduce((n, d) => n + d.portfolio + d.academic + d.cv + d.other, 0);

  // Deadline status lamps
  const open = "status IN ('open','in_progress') AND deleted_at IS NULL";
  const overdue = db.prepare(`SELECT COUNT(*) n FROM tasks WHERE user_id = ? AND ${open} AND due_date IS NOT NULL AND due_date < ?`).get(userId, t).n;
  const dueToday = db.prepare(`SELECT COUNT(*) n FROM tasks WHERE user_id = ? AND ${open} AND due_date = ?`).get(userId, t).n;
  const dueWeek = db.prepare(`SELECT COUNT(*) n FROM tasks WHERE user_id = ? AND ${open} AND due_date > ? AND due_date <= ?`).get(userId, t, addDays(t, 7)).n;
  const level = overdue ? 'danger' : dueToday || dueWeek >= 5 ? 'caution' : 'nominal';

  // Workload level: open tasks by area
  const LIMITS = { caution: 5, danger: 10 };
  const workload = db.prepare(`SELECT module, COUNT(*) n FROM tasks WHERE user_id = ? AND ${open} GROUP BY module`).all(userId);
  const wl = Object.fromEntries(workload.map((w) => [w.module, w.n]));
  // Teaching is no longer an area of its own (the Academic Workspace is hidden): older teaching tasks count under General.
  const areas = [['research', 'Research and Extension'], ['portfolio', 'Portfolio and CV'], ['general', 'General']]
    .map(([k, label]) => ({ key: k, label, open: (wl[k] || 0) + (k === 'portfolio' ? (wl.cv || 0) : 0) + (k === 'research' ? (wl.extension || 0) + (wl.development || 0) : 0) + (k === 'general' ? (wl.teaching || 0) : 0) }));

  // MAGI subsystems
  const pAttention = (() => {
    let total = 0, attention = 0;
    const groups = [];
    for (const g of PORTFOLIO_GROUPS) {
      const gs = { label: g.label, total: 0, ok: 0 };
      groups.push(gs);
      for (const key of g.resources) {
      const r = RESOURCES[key];
      // One query per record type for the records that have live evidence (not one per record).
      const evidenced = new Set(db.prepare(`SELECT DISTINCT e.entity_id id FROM evidence_links e JOIN external_file_references f ON f.id = e.file_ref_id AND f.deleted_at IS NULL
          WHERE e.entity_type = ? AND e.user_id = ?`).all(key, userId).map((x) => Number(x.id)));
      for (const row of db.prepare(`SELECT * FROM ${r.table} WHERE user_id = ? AND deleted_at IS NULL`).all(userId)) {
        total += 1; gs.total += 1;
        if (!evidenced.has(row.id) || missingRecommended(r, row).length) attention += 1; else gs.ok += 1;
      }
      }
    }
    return { total, attention, groups };
  })();
  const cvs = db.prepare("SELECT status, COUNT(*) n FROM cv_profiles WHERE user_id = ? AND deleted_at IS NULL GROUP BY status").all(userId);
  const cvCount = Object.fromEntries(cvs.map((c) => [c.status, c.n]));
  let cvPending = 0;
  for (const c of db.prepare("SELECT id FROM cv_profiles WHERE user_id = ? AND status = 'draft' AND deleted_at IS NULL").all(userId)) cvPending += pendingCount(db, userId, c.id);
  const ext = db.prepare("SELECT status, COUNT(*) n FROM extension_projects WHERE user_id = ? AND deleted_at IS NULL GROUP BY status").all(userId);
  const extN = Object.fromEntries(ext.map((e) => [e.status, e.n]));
  const extTotal = ext.reduce((a, e) => a + (e.status === 'cancelled' ? 0 : e.n), 0);
  // Extension activities whose end date has passed but are still marked planned or ongoing need their status updated.
  const extLate = db.prepare("SELECT COUNT(*) n FROM extension_projects WHERE user_id = ? AND deleted_at IS NULL AND status IN ('planned','ongoing') AND end_date IS NOT NULL AND end_date < ?").get(userId, t).n;
  // Research: live projects (not completed or discontinued) not touched in 60 days count as stalled.
  const rp = db.prepare("SELECT status, updated_at FROM research_projects WHERE user_id = ? AND deleted_at IS NULL").all(userId);
  const pubs = db.prepare("SELECT COUNT(*) n, SUM(status = 'published') p FROM publications WHERE user_id = ? AND deleted_at IS NULL").get(userId);
  const live = rp.filter((r) => !['completed', 'discontinued'].includes(r.status));
  const stalled = live.filter((r) => String(r.updated_at || '').slice(0, 10) < addDays(t, -60)).length;
  const done = rp.filter((r) => r.status === 'completed').length;
  const professionalAttention = pAttention.attention + cvPending;
  const magi = [
    { key: 'research', name: 'MELCHIOR · 1', system: 'Research Development',
      status: !rp.length && !pubs.n ? 'no_data' : stalled ? 'review' : 'ready',
      detail: !rp.length && !pubs.n ? 'No projects or publications yet'
        : stalled ? `${stalled} of ${live.length} active project${live.length === 1 ? '' : 's'} not touched in 60 days`
          : `${live.length} active · ${done} completed · ${pubs.p || 0} published` },
    { key: 'professional', name: 'BALTHASAR · 2', system: 'Professional Portfolio and CV',
      status: pAttention.total === 0 ? 'no_data' : professionalAttention ? 'review' : 'ready',
      detail: pAttention.total === 0 ? 'No portfolio records yet'
        : pAttention.attention ? `${pAttention.attention} of ${pAttention.total} records need evidence or details`
          : cvPending ? `${cvPending} new record${cvPending === 1 ? '' : 's'} to review in CV drafts`
            : (pAttention.total === 1 ? 'The record is evidenced and complete' : `All ${pAttention.total} records evidenced and complete`) },
    { key: 'extension', name: 'CASPER · 3', system: 'Extension and Engagement',
      status: !extTotal ? 'no_data' : extLate ? 'review' : 'ready',
      detail: !extTotal ? 'No extension activities yet'
        : extLate ? `${extLate} activit${extLate === 1 ? 'y has' : 'ies have'} ended but ${extLate === 1 ? 'is' : 'are'} still marked planned or ongoing`
          : `${extN.completed || 0} completed · ${extN.ongoing || 0} ongoing · ${extN.planned || 0} planned` },
  ];

  // Synchronization ratio per life area (0-100, null when the area has nothing recorded yet)
  const STAGE = { idea: 10, proposal: 25, approved: 40, data_collection: 55, analysis: 70, writing: 85, completed: 100 };
  const research = rp.filter((r) => r.status !== 'discontinued');
  const ty = trainingYear(db, userId, t); const CPD_TARGET = ty.target; const inYear = ty.start === 1 ? 'this year' : `in ${ty.label}`;
  const cpdHours = db.prepare(`SELECT COALESCE(SUM(hours),0) h FROM training_records WHERE user_id = ? AND deleted_at IS NULL AND ${IN_TRAINING_YEAR}`).get(...ty.args).h;
  const pct = (v) => Math.max(0, Math.min(100, Math.round(v)));
  const areasSync = [
    { key: 'research', label: 'Research', link: 'A1',
      value: research.length ? pct(research.reduce((a, r) => a + (STAGE[r.status] || 0), 0) / research.length) : null,
      basis: research.length ? `Average stage of ${research.length} project${research.length === 1 ? '' : 's'}` : 'No research projects yet' },
    { key: 'professional', label: 'Professional', link: 'A2',
      value: pAttention.total ? pct(((pAttention.total - pAttention.attention) / pAttention.total) * 100) : null,
      basis: pAttention.total ? `${pAttention.total - pAttention.attention} of ${pAttention.total} portfolio records evidenced and complete` : 'No portfolio records yet' },
    { key: 'extension', label: 'Extension', link: 'A3',
      value: extTotal ? pct((((extN.ongoing || 0) * 0.6 + (extN.completed || 0)) / extTotal) * 100) : null,
      basis: extTotal ? `${extN.completed || 0} completed · ${extN.ongoing || 0} ongoing of ${extTotal}` : 'No extension activities yet' },
    { key: 'cpd', label: 'Development', link: 'A4',
      value: cpdHours ? pct((cpdHours / CPD_TARGET) * 100) : null,
      basis: cpdHours ? `${Math.round(cpdHours * 10) / 10} of ${CPD_TARGET} training hours ${inYear}` : `No training hours ${inYear} (target ${CPD_TARGET})` },
  ];
  // Progress so far, per area: what each synchronization ratio is made of
  const STAGE_LABEL = { idea: 'Idea', proposal: 'Proposal', approved: 'Approved', data_collection: 'Data collection', analysis: 'Analysis', writing: 'Writing', completed: 'Completed' };
  const byStage = Object.fromEntries(Object.keys(STAGE_LABEL).map((k) => [k, rp.filter((r) => r.status === k).length]));
  const monthsSoFar = ((Number(t.slice(5, 7)) - ty.start + 12) % 12) + 1;
  // A training dated by year only counts from the first month of that training year.
  const monthly = db.prepare(`SELECT CASE WHEN length(start_date) = 4 THEN ${ty.start} ELSE CAST(substr(start_date,6,2) AS INTEGER) END m, COALESCE(SUM(hours),0) h FROM training_records
      WHERE user_id = ? AND deleted_at IS NULL AND ${IN_TRAINING_YEAR} GROUP BY 1`).all(...ty.args);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let running = 0;
  const charts = {
    research: { title: 'Projects by stage', unit: 'projects', items: [
      ...Object.entries(STAGE_LABEL).map(([k, label]) => ({ label, value: byStage[k], max: Math.max(1, research.length) })),
      { label: 'Papers published', value: pubs.p || 0, max: Math.max(1, pubs.n || 0), note: `${pubs.p || 0} of ${pubs.n || 0}` },
    ] },
    professional: { title: 'Records evidenced and complete, by portfolio area', unit: 'records', items: pAttention.groups.map((g) => ({ label: g.label, value: g.ok, max: Math.max(1, g.total), note: `${g.ok} of ${g.total}` })) },
    extension: { title: 'Extension activities by status', unit: 'activities', items: ['planned', 'ongoing', 'completed', 'cancelled'].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), value: extN[k] || 0, max: Math.max(1, ext.reduce((a, e) => a + e.n, 0)) })) },
    cpd: { title: `Training hours ${inYear}, month by month (target ${CPD_TARGET})`, unit: 'hours', items: Array.from({ length: monthsSoFar }, (_, i) => {
      const month = ((ty.start - 1 + i) % 12) + 1; const label = MON[month - 1];
      const h = Math.round((monthly.find((m) => m.m === month)?.h || 0) * 10) / 10; running += h;
      return { label, value: h, max: Math.max(CPD_TARGET / 4, ...monthly.map((m) => m.h)), note: `${h} h · ${Math.round(running * 10) / 10} so far` };
    }) },
  };
  charts.research.summary = `${research.length} project${research.length === 1 ? '' : 's'} · ${done} completed · ${pubs.p || 0} published`;
  charts.professional.summary = `${pAttention.total - pAttention.attention} of ${pAttention.total} records evidenced and complete`;
  charts.extension.summary = `${extN.completed || 0} completed · ${extN.ongoing || 0} ongoing · ${extN.planned || 0} planned`;
  charts.cpd.summary = `${Math.round(cpdHours * 10) / 10} of ${CPD_TARGET} hours so far ${inYear}`;
  for (const a of areasSync) a.chart = charts[a.key];
  const withData = areasSync.filter((a) => a.value != null);
  const sync = { overall: withData.length ? pct(withData.reduce((a, x) => a + x.value, 0) / withData.length) : 0, areas: areasSync, cpd_target: CPD_TARGET, cpd_period: inYear };

  return {
    deadlines: { overdue, due_today: dueToday, due_week: dueWeek, level },
    activity: { days, this_week: sum(23, 30), last_week: sum(16, 23), total_30: sum(0, 30) },
    workload: { areas, limits: LIMITS },
    magi,
    sync,
  };
}
