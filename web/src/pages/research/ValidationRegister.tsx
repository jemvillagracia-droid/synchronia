import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, onDataChanged } from '../../lib/api';
import { fmtDate, humanize } from '../../lib/format';
import { useApp } from '../../components/AppContext';
import { Icon } from '../../components/Icon';
import { exportFile } from '../../lib/research';

interface Validation {
  id: number; year: number; instrument: string; acronym?: string; developer?: string; construct?: string; language?: string; items_count?: number;
  validation_types?: string; role?: string; requested_by?: string; sample_size?: number; population?: string; reliability?: string; validity_evidence?: string;
  status: string; start_date?: string; end_date?: string; project_title?: string; lab_title?: string;
}
interface Register { years: { year: number; count: number }[]; total: number; year: number | null; items: Validation[] }

const ROLE: Record<string, string> = { lead_psychometrician: 'Lead psychometrician', co_validator: 'Co-validator', expert_validator: 'Expert validator', statistician: 'Statistician', translator: 'Translator', adviser: 'Adviser', other: 'Other' };
const tags = (v?: string) => (v || '').split(/\s*(?:;|\n)\s*/).map((x) => x.trim()).filter(Boolean);

/**
 * Instrument validation register: every instrument validated, filed by year. Each year has its own tab and its own
 * export, so a year's records can be filed, submitted or archived on their own.
 */
export function ValidationRegister() {
  const { openNew, openRecord, toast } = useApp();
  const [params, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const raw = params.get('year');
  const year: number | 'all' = raw === 'all' ? 'all' : raw && /^\d{4}$/.test(raw) ? Number(raw) : thisYear;
  const [r, setR] = useState<Register | null>(null);
  const load = useCallback(() => { api.get<Register>(`/research/validations?year=${year}`).then(setR).catch(() => {}); }, [year]);
  useEffect(() => { load(); return onDataChanged(load); }, [load]);
  const pick = (y: number | 'all') => { const n = new URLSearchParams(params); n.set('year', String(y)); setParams(n, { replace: true }); };
  const years = r?.years || [{ year: thisYear, count: 0 }];
  // A year typed in the address bar that has nothing yet still gets its own tab.
  const tabs = typeof year === 'number' && !years.some((y) => y.year === year) ? [...years, { year, count: 0 }].sort((a, b) => b.year - a.year) : years;
  const items = r?.items || [];
  const done = items.filter((v) => v.status === 'completed').length;
  const people = items.reduce((a, v) => a + (v.sample_size || 0), 0);
  const label = year === 'all' ? 'all years' : String(year);
  const exp = (format: 'xlsx' | 'docx') => exportFile('/research/validations/export', { format, ...(year === 'all' ? {} : { year }) }, toast);

  return (
    <div className="stack">
      <div className="row wrap">
        <button className="btn btn-primary" onClick={() => openNew('instrument_validations', { year: year === 'all' ? thisYear : year, status: 'completed' })}><Icon name="plus" />Record a validation</button>
        <span className="faint" style={{ fontSize: 13 }}>Every instrument you validated, filed by year. Results are recorded as reported; nothing is computed here.</span>
        <span style={{ flex: 1 }} />
        <button className="btn btn-sm" onClick={() => exp('xlsx')}><Icon name="download" />Export {label} to Excel</button>
        <button className="btn btn-sm" onClick={() => exp('docx')}><Icon name="download" />Export {label} to Word</button>
      </div>
      <div className="tabs vr-years" role="tablist" aria-label="Year">
        {tabs.map((y) => (
          <button key={y.year} role="tab" aria-selected={year === y.year} onClick={() => pick(y.year)}>{y.year} <span className="vr-count num">{y.count}</span></button>
        ))}
        <button role="tab" aria-selected={year === 'all'} onClick={() => pick('all')}>All years <span className="vr-count num">{r?.total ?? 0}</span></button>
      </div>
      {!r ? <div className="skeleton" style={{ height: 160 }} /> : (
        <>
          <div className="vr-summary" role="status">
            <span><b className="num">{items.length}</b> validation{items.length === 1 ? '' : 's'} in {label}</span>
            <span><b className="num">{done}</b> completed</span>
            <span><b className="num">{items.length - done}</b> planned or ongoing</span>
            {people > 0 && <span><b className="num">{people.toLocaleString()}</b> participants in all</span>}
          </div>
          {items.length === 0 ? <div className="empty">No validations recorded for {label}. Use <b>Record a validation</b> to add one.</div> : (
            <div className="table-wrap"><table className="table vr-table">
              <thead><tr>
                <th scope="col" style={{ width: 36 }}>No.</th><th scope="col">Instrument</th><th scope="col">Construct</th><th scope="col">Validation done</th>
                <th scope="col">My role</th><th scope="col">Sample</th><th scope="col">Reliability and validity</th><th scope="col">Status</th>
                {year === 'all' && <th scope="col">Year</th>}
              </tr></thead>
              <tbody>{items.map((v, i) => (
                <tr key={v.id}>
                  <td className="num faint">{i + 1}</td>
                  <td><button className="rowlink" onClick={() => openRecord('instrument_validations', v.id)}><span className="t">{v.instrument}{v.acronym ? ` (${v.acronym})` : ''}</span>
                    <span className="s">{[v.developer, v.language, v.items_count != null ? `${v.items_count} items` : ''].filter(Boolean).join(' · ')}</span></button></td>
                  <td>{v.construct || <span className="faint">—</span>}</td>
                  <td>{tags(v.validation_types).length ? <span className="vr-tags">{tags(v.validation_types).map((t, j) => <span key={j} className="tag">{t}</span>)}</span> : <span className="faint">—</span>}</td>
                  <td>{v.role ? ROLE[v.role] || humanize(v.role) : <span className="faint">—</span>}{v.requested_by && <div className="faint" style={{ fontSize: 12 }}>for {v.requested_by}</div>}</td>
                  <td>{v.sample_size != null ? <span className="num">N = {v.sample_size.toLocaleString()}</span> : null}{v.population && <div className="faint" style={{ fontSize: 12 }}>{v.population}</div>}{v.sample_size == null && !v.population && <span className="faint">—</span>}</td>
                  <td className="vr-results">{[v.reliability, v.validity_evidence].filter(Boolean).join(' · ') || <span className="faint">—</span>}</td>
                  <td><span className={`tag ${v.status === 'completed' ? 'ok' : v.status === 'discontinued' ? '' : 'orange'}`}>{humanize(v.status)}</span>
                    {v.end_date && <div className="faint num" style={{ fontSize: 12 }}>{fmtDate(v.end_date)}</div>}</td>
                  {year === 'all' && <td className="num">{v.year}</td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}
    </div>
  );
}
