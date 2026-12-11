import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, dataChanged, onDataChanged } from '../lib/api';
import { fmtDate, fmtNum, dueLabel, humanize, relTime } from '../lib/format';
import type { Nexus } from '../lib/types';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { Overlay } from '../components/Overlay';
import { SyncGraph } from '../components/CommandDisplay';
import { useCalendar } from '../components/EvaCalendar';
import { MagiPanel, SyncAlert, UnitMonitor, type DockItem, type DockKey } from '../components/UnitMonitor';

const CODE: Record<string, string> = {
  profile: 'PRF', development: 'DEV', deadlines: 'DLN', teaching: 'TCH', research: 'RSC', extension: 'EXT', pd: 'CPD',
  recent_records: 'UPD', accomplishments: 'ACC', recent_cvs: 'CVS', captures: 'CAP', calendar: 'CAL', activity: 'SYN', sync: 'A00', magi: 'MAGI',
};

const STATUS_COLORS = ['var(--violet)', 'var(--violet-2)', 'var(--orange)', '#c9772a', 'var(--ok)', 'var(--text-3)', 'var(--red)', '#6a59b8'];
const RESEARCH_ORDER = ['idea', 'proposal', 'approved', 'data_collection', 'analysis', 'writing', 'completed', 'discontinued'];

function Stat({ v, k }: { v: number | string; k: string }) {
  return <div className="stat"><div className={`v ${v === 0 ? 'zero' : ''}`}>{v}</div><div className="k">{k}</div></div>;
}

function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children}</div>;
}

function SegBar({ data, order }: { data: Record<string, number>; order?: string[] }) {
  const keys = (order || Object.keys(data)).filter((k) => data[k]);
  const total = keys.reduce((s, k) => s + data[k], 0);
  if (!total) return null;
  return (
    <>
      <div className="segbar" role="img" aria-label={keys.map((k) => `${humanize(k)} ${data[k]}`).join(', ')}>
        {keys.map((k, i) => <span key={k} style={{ flex: data[k], background: STATUS_COLORS[(order ? order.indexOf(k) : i) % STATUS_COLORS.length] }} />)}
      </div>
      <div className="legend">
        {keys.map((k, i) => (
          <span key={k} className="faint" style={{ fontSize: 12 }}>
            <i style={{ background: STATUS_COLORS[(order ? order.indexOf(k) : i) % STATUS_COLORS.length] }} />{humanize(k)} <span className="num" style={{ color: 'var(--text-2)' }}>{data[k]}</span>
          </span>
        ))}
      </div>
    </>
  );
}

const VER_TAG: Record<string, [string, string]> = {
  self_reported: ['Self-reported', ''], user_confirmed: ['Confirmed', 'violet'], evidence_verified: ['Evidenced', 'ok'],
};

export function NexusPage() {
  const { openRecord, openCapture, toast } = useApp();
  const [data, setData] = useState<Nexus | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<DockKey | null>(null);
  const cal = useCalendar();

  const load = useCallback(() => {
    api.get<Nexus>('/nexus').then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); return onDataChanged(load); }, [load]);

  async function completeTask(id: number) {
    try {
      await api.patch(`/records/tasks/${id}`, { status: 'done' });
      dataChanged();
      toast('Task completed', 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  if (error) return <div className="page"><div className="alert">Could not load the Central Nexus: {error}</div></div>;
  if (!data) return <div className="page"><div className="skeleton" style={{ height: 40, width: 320 }} /><div className="skeleton mt-6" style={{ height: 240 }} /></div>;

  const p = data.profile;

  const render: Record<string, () => ReactNode> = {
    activity: () => data.command ? <SyncGraph a={data.command.activity} /> : null,
    sync: () => <SyncReport data={data} />,
    magi: () => data.command ? <div className="stack"><MagiPanel m={data.command.magi} /><ul className="list">{data.command.magi.map((m) => <li key={m.key}><span className="grow"><span className="t">{m.name} · {m.system}</span><span className="s">{m.detail}</span></span></li>)}</ul></div> : null,
    profile: () => (
      <div className="stack">
        <div className="between wrap" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <div className="display" style={{ fontSize: 46, overflowWrap: 'anywhere' }}>{p.full_name || 'Unnamed profile'}</div>
            <div className="muted mt-2">
              {[p.professional_title, p.academic_designation].filter(Boolean).join(' · ') || <span className="faint">No professional title recorded</span>}
            </div>
            {p.specialization && <div className="faint" style={{ fontSize: 13 }}>{p.specialization}</div>}
          </div>
          <Link to="/portfolio/profile" className="btn btn-sm"><Icon name="edit" />Edit profile</Link>
        </div>
        <div className="row trajectory" style={{ gap: 0, border: '1px solid var(--line)', alignItems: 'stretch' }}>
          <div style={{ flex: '1 1 220px', padding: 'var(--s-3) var(--s-4)', borderRight: '1px solid var(--line)' }}>
            <div className="label">Current position</div>
            <div className="mt-2" style={{ color: 'var(--text)' }}>{p.current_position || <span className="faint">Not recorded</span>}</div>
            <div className="faint" style={{ fontSize: 13 }}>{[p.current_office, p.current_institution].filter(Boolean).join(', ')}</div>
          </div>
          <div className="arrow" style={{ display: 'grid', placeItems: 'center', padding: '0 var(--s-3)', color: 'var(--orange)' }} aria-hidden><Icon name="right" size={18} /></div>
          <div style={{ flex: '1 1 220px', padding: 'var(--s-3) var(--s-4)', borderLeft: '1px solid var(--line)' }}>
            <div className="label" style={{ color: 'var(--orange)' }}>Next appointment target</div>
            <div className="mt-2" style={{ color: 'var(--text)' }}>{p.career_goal || <span className="faint">Not set</span>}</div>
            <div className="faint" style={{ fontSize: 13 }}>
              {p.current_appointment ? `Current appointment: ${p.current_appointment.academic_rank}` : 'No academic appointment recorded yet'}
            </div>
          </div>
        </div>
        <div>
          <div className="between"><span className="label">Profile completeness</span><span className="num muted">{p.completeness.filled}/{p.completeness.total}</span></div>
          <div className="meter ticks mt-2"><span style={{ width: `${(p.completeness.filled / p.completeness.total) * 100}%` }} /></div>
          {p.completeness.missing.length > 0 && (
            <div className="faint mt-2" style={{ fontSize: 12 }}>Missing: {p.completeness.missing.map(humanize).join(', ')}</div>
          )}
        </div>
      </div>
    ),

    development: () => {
      const d = data.development;
      const evidencePct = d.total_records ? Math.round((d.evidenced / d.total_records) * 100) : 0;
      return (
        <div className="stack">
          <div>
            <div className="between"><span className="label">Portfolio coverage</span><span className="num muted">{d.groups_covered}/{d.groups.length} areas</span></div>
            <div className="mt-2" style={{ display: 'grid', gridTemplateColumns: `repeat(${d.groups.length}, 1fr)`, gap: 3 }}>
              {d.groups.map((g) => (
                <span key={g.key} title={`${g.label}: ${g.count}`} style={{ height: 22, background: g.count ? 'var(--violet)' : 'var(--bg-3)', opacity: g.count ? 1 : 1 }} />
              ))}
            </div>
            <ul className="list mt-2" style={{ fontSize: 13 }}>
              {d.groups.map((g) => (
                <li key={g.key} style={{ padding: '3px 0', border: 0 }}>
                  <Link className="grow" to={`/portfolio/${g.key}`} style={{ color: g.count ? 'var(--text-2)' : 'var(--text-3)' }}>{g.label}</Link>
                  <span className="num" style={{ color: g.count ? 'var(--text)' : 'var(--text-3)' }}>{g.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="between"><span className="label">Evidence completeness</span><span className="num muted">{d.evidenced}/{d.total_records}</span></div>
            <div className="meter orange mt-2"><span style={{ width: `${evidencePct}%` }} /></div>
            <div className="faint mt-2" style={{ fontSize: 12 }}>
              {d.total_records === 0 ? 'No portfolio records yet.' : `${d.verification.self_reported || 0} self-reported · ${d.verification.user_confirmed || 0} confirmed · ${d.verification.evidence_verified || 0} evidenced`}
            </div>
          </div>
        </div>
      );
    },

    deadlines: () => (
      data.deadlines.items.length === 0 ? (
        <Empty title="No deadlines in the next 30 days.">
          {data.deadlines.undated_open > 0 ? `${data.deadlines.undated_open} open task(s) have no due date.` : 'Capture a task with a due date to track it here.'}
          <div><button className="btn btn-sm" onClick={openCapture}><Icon name="plus" />Add task</button></div>
        </Empty>
      ) : (
        <>
          <ul className="list">
            {data.deadlines.items.map((t) => (
              <li key={t.id}>
                <input type="checkbox" className="check" aria-label={`Mark “${t.title}” done`} onChange={() => completeTask(t.id)} />
                <button className="rowlink" onClick={() => openRecord('tasks', t.id)}>
                  <span className="t">{t.title}</span>
                  <span className="s">{humanize(t.module)}{t.is_deadline ? ' · hard deadline' : ''}</span>
                </button>
                <span className={`tag ${t.overdue ? 'red' : t.due_date && dueLabel(t.due_date) === 'Today' ? 'orange' : ''}`}>{t.due_date ? dueLabel(t.due_date) : ''}</span>
              </li>
            ))}
          </ul>
          {data.deadlines.undated_open > 0 && <div className="faint mt-2" style={{ fontSize: 12 }}>+ {data.deadlines.undated_open} open task(s) without a due date</div>}
        </>
      )
    ),

    teaching: () => {
      const t = data.teaching;
      return (
        <div className="stack">
          <div className="stat-row">
            <Stat v={t.courses} k="Courses" />
            <Stat v={t.active_assignments} k="Active loads" />
            <Stat v={t.syllabi} k="Syllabi" />
          </div>
          <div className="stat-row">
            <Stat v={t.materials} k="Materials" />
            <Stat v={t.assessments} k="Assessments" />
            <Stat v={t.rubrics + t.tos} k="Rubrics + TOS" />
          </div>
          {t.syllabi > 0 && <div className="faint" style={{ fontSize: 12 }}>{t.syllabi_approved} of {t.syllabi} syllabi approved</div>}
          {t.courses === 0 && <div className="faint" style={{ fontSize: 12 }}>No courses yet. <Link to="/academic">Open the Academic Workspace</Link> to register courses.</div>}
        </div>
      );
    },

    research: () => {
      const r = data.research;
      return (
        <div className="stack">
          <div className="stat-row">
            <Stat v={r.projects} k="Projects" />
            <Stat v={r.publications} k="Publications" />
            <Stat v={r.published} k="Published" />
            <Stat v={r.presentations} k="Presentations" />
          </div>
          {r.projects > 0 ? (
            <div><div className="label" style={{ marginBottom: 6 }}>Project pipeline</div><SegBar data={r.projects_by_status} order={RESEARCH_ORDER} /></div>
          ) : <div className="faint" style={{ fontSize: 12 }}>No research projects recorded yet.</div>}
        </div>
      );
    },

    extension: () => {
      const e = data.extension;
      return e.total === 0 ? <Empty title="No extension activities recorded.">Extension projects, community programs and trainings conducted will appear here.</Empty> : (
        <div className="stack">
          <SegBar data={e.by_status} order={['planned', 'ongoing', 'completed', 'cancelled']} />
          <ul className="list">
            {e.recent.map((x) => (
              <li key={x.id}>
                <button className="rowlink" onClick={() => openRecord('extension_projects', x.id)}>
                  <span className="t">{x.title}</span><span className="s">{fmtDate(x.start_date)}</span>
                </button>
                <span className="tag">{humanize(x.status)}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    },

    pd: () => {
      const d = data.pd;
      return (
        <div className="stack">
          <div className="stat-row">
            <Stat v={fmtNum(d.year_hours)} k={`Hours ${d.year}`} />
            <Stat v={fmtNum(d.year_cpd_units)} k={`CPD ${d.year}`} />
            <Stat v={d.total} k="All trainings" />
          </div>
          {d.recent.length === 0 ? <div className="faint" style={{ fontSize: 12 }}>No trainings, seminars or workshops recorded yet.</div> : (
            <ul className="list">
              {d.recent.map((x) => (
                <li key={x.id}>
                  <button className="rowlink" onClick={() => openRecord('trainings', x.id)}>
                    <span className="t">{x.title}</span>
                    <span className="s">{[x.organizer, fmtDate(x.start_date)].filter(Boolean).join(' · ')}</span>
                  </button>
                  {x.hours != null && <span className="num faint">{fmtNum(x.hours)}h</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    },



    recent_records: () => (
      data.recent_records.length === 0 ? <Empty title="No records yet.">Portfolio and academic records you add or edit will appear here.</Empty> : (
        <ul className="list">
          {data.recent_records.map((r) => (
            <li key={`${r.type}-${r.id}`}>
              <span className="tag" style={{ minWidth: 0 }}>{r.label}</span>
              <button className="rowlink" onClick={() => openRecord(r.type, r.id)}><span className="t">{r.title}</span></button>
              <span className="faint num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{r.is_new ? 'added' : 'edited'} {relTime(r.updated_at)}</span>
            </li>
          ))}
        </ul>
      )
    ),

    accomplishments: () => (
      data.accomplishments.length === 0 ? (
        <Empty title="No accomplishments recorded.">
          Capture one as it happens — it stays marked self-reported until evidence is linked.
          <div><button className="btn btn-sm" onClick={openCapture}><Icon name="plus" />Capture accomplishment</button></div>
        </Empty>
      ) : (
        <ul className="list">
          {data.accomplishments.map((a) => {
            const v = a.verification ? VER_TAG[a.verification] : ['Captured', ''];
            return (
              <li key={`${a.type}-${a.id}`}>
                <button className="rowlink" onClick={() => openRecord(a.type, a.id)}>
                  <span className="t">{a.title}</span><span className="s">{a.label} · {fmtDate(a.event_date)}</span>
                </button>
                <span className={`tag ${v[1]}`}>{v[0]}</span>
              </li>
            );
          })}
        </ul>
      )
    ),

    recent_cvs: () => (
      data.recent_cvs.exports.length === 0 ? (
        <Empty title="No CV documents generated yet.">
          {data.recent_cvs.profiles > 0 ? `${data.recent_cvs.profiles} CV profile(s) defined. ` : ''}
          CV Studio makes Word and PDF CVs from your portfolio; each one you export is listed here.
        </Empty>
      ) : (
        <ul className="list">
          {data.recent_cvs.exports.map((x) => (
            <li key={x.id}><span className="grow"><span className="t">{x.file_name}</span><span className="s">{x.profile} · {relTime(x.created_at)}</span></span><span className="tag">{x.format}</span></li>
          ))}
        </ul>
      )
    ),

    captures: () => (
      data.captures.length === 0 ? <Empty title="Nothing captured yet.">Press <span className="kbd">C</span> anywhere to capture an idea, research note or activity.</Empty> : (
        <ul className="list">
          {data.captures.map((c) => (
            <li key={c.id}>
              <span className={`tag ${c.kind === 'idea' ? 'violet' : c.kind === 'research_note' ? 'orange' : ''}`}>{humanize(c.kind)}</span>
              <button className="rowlink" onClick={() => openRecord('activities', c.id)}>
                <span className="t">{c.title}</span>
                {c.body && <span className="s">{c.body}</span>}
              </button>
              <span className="faint num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{relTime(c.created_at)}</span>
            </li>
          ))}
        </ul>
      )
    ),
  };

  const c = data.command;
  const due = data.deadlines.items;
  const dock: DockItem[] = [
    { key: 'magi', code: 'MAGI', label: 'MAGI', alert: c?.magi.some((m) => m.status === 'review') },
    { key: 'deadlines', code: 'DLN', label: 'Deadlines', badge: due.length, alert: due.some((t) => t.overdue) },
    { key: 'profile', code: 'PRF', label: 'Profile' },
    { key: 'activity', code: 'SYN', label: 'Activity', badge: c?.activity.this_week },
    { key: 'development', code: 'DEV', label: 'Portfolio' },
    { key: 'teaching', code: 'TCH', label: 'Teaching' },
    { key: 'research', code: 'RSC', label: 'Research' },
    { key: 'extension', code: 'EXT', label: 'Extension' },
    { key: 'pd', code: 'CPD', label: 'Training' },
    { key: 'recent_records', code: 'UPD', label: 'Updates' },
    { key: 'accomplishments', code: 'ACC', label: 'Awards' },
    { key: 'recent_cvs', code: 'CVS', label: 'CVs' },
    { key: 'captures', code: 'CAP', label: 'Insights', badge: data.captures.length },
  ];
  const TITLE: Record<string, string> = { magi: 'MAGI decision', calendar: 'Calendar', activity: 'Synchronization graph', sync: 'Synchronization report' };
  const linkArea = (k: string) => (k.startsWith('link-') ? c?.sync.areas.find((a) => a.key === k.slice(5)) : undefined);
  const titleOf = (k: string) => { const la = linkArea(k); return la ? `${la.label} synchronization` : TITLE[k] || data.widgets.find((w) => w.id === k)?.title || k; };

  if (!c) return <div className="page"><div className="alert">The unit monitor has no data yet.</div></div>;
  return (
    <div className="page nexus-page unit-page">
      <h1 className="sr-only">Central Nexus</h1>
      <UnitMonitor data={data} dock={dock} onOpen={setOpen} cal={cal} />
      {open && (
        <Overlay onClose={() => setOpen(null)} label={titleOf(open)}>
          <div className={`modal um-pop nexus-page ${open === 'activity' ? 'modal-wide' : ''} ${open.startsWith('link-') ? 'um-pop-alert' : ''}`} data-pop={open}>
            <header className="modal-head"><span className="code">{CODE[open] || linkArea(open)?.link}</span><h2>{titleOf(open)}</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setOpen(null)}><Icon name="close" /></button></header>
            <div className="modal-body">{linkArea(open) ? <SyncAlert a={linkArea(open)!} onOpen={setOpen} /> : render[open]?.()}</div>
          </div>
        </Overlay>
      )}
    </div>
  );
}

const AREA_LINK: Record<string, string> = { research: '/research', professional: '/portfolio', teaching: '/academic', extension: '/academic', cpd: '/portfolio/development' };

/** How each synchronization ratio is worked out, so the numbers can be trusted. */
function SyncReport({ data }: { data: Nexus }) {
  const s = data.command!.sync;
  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>
        The ratio is the average of the areas that have records. Each area is worked out from your own records only.
      </p>
      <ul className="list sync-report">
        {s.areas.map((a) => (
          <li key={a.key}>
            <span className="tag">{a.link}</span>
            <span className="grow"><span className="t">{a.label}</span><span className="s">{a.basis}</span></span>
            <span className="num" style={{ color: a.value == null ? 'var(--text-3)' : 'var(--text)' }}>{a.value == null ? 'No data' : `${a.value}%`}</span>
            <Link to={AREA_LINK[a.key] || '/'} className="btn btn-sm">Open</Link>
          </li>
        ))}
      </ul>
      <div className="faint" style={{ fontSize: 12 }}>
        Research: average stage of live projects (idea 10% … completed 100%). Professional: portfolio records with evidence and the
        recommended details. Teaching: active courses with an approved syllabus. Extension: completed activities count fully and ongoing
        ones at 60%. Development: training hours this year against {s.cpd_target} hours.
      </div>
    </div>
  );
}
