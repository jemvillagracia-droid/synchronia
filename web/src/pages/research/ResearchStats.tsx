import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, onDataChanged } from '../../lib/api';

interface PerYear { per_year: { year: number; count: number }[]; undated: number; earlier: number }
interface Row { key?: string; label: string; count: number }
export interface Stats {
  year: number; years: number[];
  projects: { total: number; active: number; in_development: number; completed: number; discontinued: number; archived: number; by_stage: Row[]; started: PerYear };
  publications: PerYear & { total: number; published: number };
  presentations: PerYear & { total: number };
  submissions: { total: number; by_status: Row[]; decided: number; accepted: number; in_review: number };
  literature: { total: number; fully_coded: number; in_progress: number; not_started: number; themes: Row[] };
  validations: PerYear & { total: number; completed: number; ongoing: number; participants: number; by_type: Row[]; by_role: Row[]; lab: Record<string, number> };
  manuscripts: { total: number; by_status: Row[] };
  ethics: { approved: number; pending: number; expiring: number };
  funding: { applications: number; awarded: number; amounts: { currency: string; amount: number }[] };
  this_year: Record<'projects_started' | 'publications' | 'presentations' | 'validations', number>;
  last_year: Record<'projects_started' | 'publications' | 'presentations' | 'validations', number>;
}

const n = (x: number) => x.toLocaleString();
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

/** One measure as a list of labelled bars on a single scale; each value is printed beside its bar. */
function Bars({ rows, empty, to }: { rows: Row[]; empty: string; to?: (r: Row) => string }) {
  const shown = rows.filter((r) => r.count > 0);
  if (!shown.length) return <div className="faint" style={{ fontSize: 13 }}>{empty}</div>;
  const max = Math.max(...shown.map((r) => r.count));
  return (
    <div className="rs-bars">{shown.map((r) => {
      const body = (<><span className="rs-k">{r.label}</span><span className="rs-bar" aria-hidden><span style={{ width: `${(r.count / max) * 100}%` }} /></span><span className="rs-n num">{n(r.count)}</span></>);
      return to ? <Link key={r.key || r.label} className="rs-row" to={to(r)} title={`${r.label}: ${n(r.count)}`}>{body}</Link>
        : <div key={r.key || r.label} className="rs-row" title={`${r.label}: ${n(r.count)}`}>{body}</div>;
    })}</div>
  );
}

/**
 * Research statistics: what the records add up to, this year against last year, output per year, and where the
 * work stands. Every figure is a count of saved records; undated records are counted in the totals and named
 * separately instead of being placed in a year.
 */
export function ResearchStats() {
  const [s, setS] = useState<Stats | null>(null);
  const load = useCallback(() => { api.get<Stats>('/research/stats').then(setS).catch(() => {}); }, []);
  useEffect(() => { load(); return onDataChanged(load); }, [load]);
  if (!s) return <div className="skeleton" style={{ height: 320 }} />;
  const y = s.year; const vs = (k: keyof Stats['this_year']) => `${n(s.this_year[k])} in ${y} · ${n(s.last_year[k])} in ${y - 1}`;
  const series: [string, PerYear, string][] = [['Publications', s.publications, '/portfolio/research'], ['Presentations', s.presentations, '/portfolio/research'],
    ['Instruments validated', s.validations, '/research?tab=instruments&year=all'], ['Projects started', s.projects.started, '/research?tab=projects']];
  const undated = series.filter(([, p]) => p.undated).map(([l, p]) => `${n(p.undated)} ${l.toLowerCase()}`);
  const earlier = series.filter(([, p]) => p.earlier).map(([l, p]) => `${n(p.earlier)} ${l.toLowerCase()}`);
  const acceptance = s.submissions.decided ? Math.round((s.submissions.accepted / s.submissions.decided) * 100) : null;

  return (
    <section className="rs" aria-labelledby="rs-h">
      <div className="between wrap"><h2 id="rs-h" className="res-h" style={{ margin: 0 }}>Research statistics</h2>
        <span className="faint" style={{ fontSize: 12.5 }}>Counted from your saved records · {y}</span></div>
      <div className="stat-row rs-kpis">
        <Link className="stat" to="/research?tab=projects"><div className={`v ${s.projects.active ? '' : 'zero'}`}>{n(s.projects.active)}</div><div className="k">Active projects</div>
          <div className="rs-sub">{n(s.projects.in_development)} in development · {n(s.projects.completed)} completed</div></Link>
        <Link className="stat" to="/portfolio/research"><div className={`v ${s.publications.total ? '' : 'zero'}`}>{n(s.publications.total)}</div><div className="k">Publications</div><div className="rs-sub">{vs('publications')}</div></Link>
        <Link className="stat" to="/portfolio/research"><div className={`v ${s.presentations.total ? '' : 'zero'}`}>{n(s.presentations.total)}</div><div className="k">Presentations</div><div className="rs-sub">{vs('presentations')}</div></Link>
        <Link className="stat" to="/research?tab=instruments&year=all"><div className={`v ${s.validations.total ? '' : 'zero'}`}>{n(s.validations.total)}</div><div className="k">Instruments validated</div>
          <div className="rs-sub">{vs('validations')}{s.validations.participants ? ` · ${n(s.validations.participants)} participants` : ''}</div></Link>
        <Link className="stat" to="/research?tab=literature"><div className={`v ${s.literature.total ? '' : 'zero'}`}>{n(s.literature.total)}</div><div className="k">Sources reviewed</div>
          <div className="rs-sub">{n(s.literature.fully_coded)} fully coded · {n(s.literature.in_progress)} in progress</div></Link>
        <Link className="stat" to="/research?tab=dissemination"><div className={`v ${s.submissions.in_review ? '' : 'zero'}`}>{n(s.submissions.in_review)}</div><div className="k">Submissions in review</div>
          <div className="rs-sub">{acceptance === null ? 'No decisions yet' : `${n(s.submissions.accepted)} of ${plural(s.submissions.decided, 'decision')} accepted (${acceptance}%)`}</div></Link>
      </div>

      <section className="panel">
        <header className="panel-head"><span className="code">YR</span><h2>Output per year</h2></header>
        <div className="panel-body">
          <div className="table-wrap"><table className="table rs-years">
            <thead><tr><th scope="col">Year</th>{series.map(([l]) => <th key={l} scope="col">{l}</th>)}</tr></thead>
            <tbody>{s.years.map((yr, i) => (
              <tr key={yr} className={yr === y ? 'is-now' : ''}><th scope="row" className="num">{yr}</th>
                {series.map(([l, p]) => {
                  const c = p.per_year[i]?.count || 0; const max = Math.max(1, ...p.per_year.map((x) => x.count));
                  return <td key={l} title={`${l} in ${yr}: ${n(c)}`}><span className="rs-cell"><span className="rs-bar" aria-hidden><span style={{ width: `${(c / max) * 100}%` }} /></span><span className={`num ${c ? '' : 'faint'}`}>{n(c)}</span></span></td>;
                })}</tr>
            ))}</tbody>
          </table></div>
          {(undated.length > 0 || earlier.length > 0) && <p className="faint" style={{ margin: 'var(--s-2) 0 0', fontSize: 12.5 }}>
            {undated.length > 0 && <>Not in any year because they have no date: {undated.join(', ')}. </>}
            {earlier.length > 0 && <>Before {s.years[s.years.length - 1]}: {earlier.join(', ')}.</>}</p>}
        </div>
      </section>

      <div className="rs-grid">
        <section className="panel"><header className="panel-head"><span className="code">STG</span><h2>Projects by stage</h2></header>
          <div className="panel-body"><div className="rs-note num">{plural(s.projects.total, 'project')}{s.projects.archived ? ` · ${n(s.projects.archived)} archived` : ''}</div><Bars rows={s.projects.by_stage} empty="No research projects yet." to={(r) => `/research?tab=projects&stage=${encodeURIComponent(r.key || '')}`} /></div></section>
        <section className="panel"><header className="panel-head"><span className="code">SUB</span><h2>Submissions</h2></header>
          <div className="panel-body"><div className="rs-note num">{plural(s.submissions.total, 'submission')}</div><Bars rows={s.submissions.by_status} empty="No submissions tracked yet." to={() => '/research?tab=dissemination'} /></div></section>
        <section className="panel"><header className="panel-head"><span className="code">VAL</span><h2>Validation work</h2></header>
          <div className="panel-body stack" style={{ gap: 'var(--s-3)' }}><div className="rs-note num">{n(s.validations.completed)} completed · {n(s.validations.ongoing)} planned or ongoing</div>
            <div><div className="label rs-label">Validation done</div><Bars rows={s.validations.by_type} empty="Record validations in Instruments and validation." /></div>
            {s.validations.by_role.length > 0 && <div><div className="label rs-label">My role</div><Bars rows={s.validations.by_role} empty="" /></div>}
          </div></section>
        <section className="panel"><header className="panel-head"><span className="code">LIT</span><h2>Literature review</h2></header>
          <div className="panel-body stack" style={{ gap: 'var(--s-3)' }}><div className="rs-note num">{plural(s.literature.total, 'source')}</div>
            <Bars rows={[{ key: 'fully_coded', label: 'Fully coded', count: s.literature.fully_coded }, { key: 'in_progress', label: 'In progress', count: s.literature.in_progress }, { key: 'not_started', label: 'Not started', count: s.literature.not_started }]}
              empty="No references yet." to={() => '/research?tab=literature'} />
            {s.literature.themes.length > 0 && <div><div className="label rs-label">Top themes</div><Bars rows={s.literature.themes} empty="" /></div>}
          </div></section>
        <section className="panel"><header className="panel-head"><span className="code">DOC</span><h2>Manuscripts</h2></header>
          <div className="panel-body"><div className="rs-note num">{plural(s.manuscripts.total, 'manuscript')}</div><Bars rows={s.manuscripts.by_status} empty="No manuscripts tracked yet." to={() => '/research?tab=manuscripts'} /></div></section>
        <section className="panel"><header className="panel-head"><span className="code">ETH</span><h2>Ethics and funding</h2></header>
          <div className="panel-body">
            <dl className="dl rs-dl">
              <dt>Ethics approvals</dt><dd className="num">{n(s.ethics.approved)}</dd>
              <dt>Ethics reviews pending</dt><dd className="num">{n(s.ethics.pending)}</dd>
              <dt>Approvals expiring in 60 days</dt><dd className={`num ${s.ethics.expiring ? 'res-overdue' : ''}`}>{n(s.ethics.expiring)}</dd>
              <dt>Funding applications</dt><dd className="num">{n(s.funding.applications)}</dd>
              <dt>Grants awarded</dt><dd className="num">{n(s.funding.awarded)}{s.funding.amounts.length ? ` · ${s.funding.amounts.map((a) => `${a.currency} ${a.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`).join(', ')}` : ''}</dd>
            </dl>
          </div></section>
      </div>
    </section>
  );
}
