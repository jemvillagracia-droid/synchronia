import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, dataChanged, onDataChanged } from '../../lib/api';
import { useApp } from '../../components/AppContext';
import { Icon } from '../../components/Icon';
import { Overlay } from '../../components/Overlay';
import { exportFile } from '../../lib/research';

export interface MatrixColumn { key: string; label: string; list?: boolean; custom: boolean; visible: boolean }
type Coding = 'not_started' | 'in_progress' | 'fully_coded';
interface Lit { id: number; title: string; authors?: string; year?: string; theme?: string; apa: string; coding: Coding; custom_json: Record<string, string>; [k: string]: unknown }
interface LitList { items: Lit[]; themes: string[]; years: string[]; total?: number; columns: MatrixColumn[] }

const CODING: Record<Coding, string> = { not_started: 'Not started', in_progress: 'In progress', fully_coded: 'Fully coded' };
const split = (v: string) => v.split(/\s*(?:;|\n)\s*/).map((x) => x.trim()).filter(Boolean);
const valueOf = (l: Lit, c: MatrixColumn) => String((c.custom ? l.custom_json?.[c.key] : l[c.key]) ?? '');

/**
 * Literature matrix: one row per source, one column per field. Any cell is edited in place (click, type, then
 * click away or press Ctrl+Enter; Escape cancels). Fields can be shown, hidden, renamed, reordered and added under
 * Manage fields; the coding status of a source follows the fields shown.
 */
export function LiteratureMatrix() {
  const { openNew, openRecord, toast } = useApp();
  const [q, setQ] = useState('');
  const [theme, setTheme] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<'' | Coding>('');
  const [d, setD] = useState<LitList | null>(null);
  const [manage, setManage] = useState(false);
  const load = useCallback(() => {
    api.get<LitList>(`/research/literature?${new URLSearchParams({ ...(q ? { q } : {}), ...(theme ? { theme } : {}), ...(year ? { year } : {}) })}`).then(setD).catch(() => {});
  }, [q, theme, year]);
  useEffect(() => { const t = window.setTimeout(load, 200); const off = onDataChanged(load); return () => { window.clearTimeout(t); off(); }; }, [load]);

  const shown = useMemo(() => (d ? d.columns.filter((c) => c.visible) : []), [d]);
  const counts = useMemo(() => { const c = { not_started: 0, in_progress: 0, fully_coded: 0 }; for (const l of d?.items || []) c[l.coding]++; return c; }, [d]);
  const rows = (d?.items || []).filter((l) => !status || l.coding === status);
  const total = d?.items.length || 0;

  /** Save one cell. The row is updated at once and its coding status worked out again from the fields shown. */
  async function save(l: Lit, c: MatrixColumn, value: string) {
    if (value === valueOf(l, c)) return;
    const body = c.custom ? { custom_json: { ...(l.custom_json || {}), [c.key]: value } } : { [c.key]: value || null };
    const next = (x: Lit): Lit => {
      const n = c.custom ? { ...x, custom_json: { ...(x.custom_json || {}), [c.key]: value } } : { ...x, [c.key]: value };
      const filled = shown.filter((s) => valueOf(n, s).trim()).length;
      return { ...n, coding: filled === 0 ? 'not_started' : filled === shown.length ? 'fully_coded' : 'in_progress' };
    };
    setD((p) => (p ? { ...p, items: p.items.map((x) => (x.id === l.id ? next(x) : x)) } : p));
    try { await api.patch(`/records/literature/${l.id}`, body); dataChanged(); }
    catch (e) { toast(`Not saved: ${(e as Error).message}`, 'error'); load(); }
  }
  const exp = (format: 'xlsx' | 'docx') => exportFile('/research/literature/matrix/export', { format, ...(status ? { status } : {}), ...(year ? { year } : {}) }, toast);

  return (
    <div className="stack">
      <div className="row wrap">
        <button className="btn btn-primary" onClick={() => openNew('literature', { item_type: 'journal_article', ...(year ? { year } : {}) })}><Icon name="plus" />Add reference</button>
        <input className="input" style={{ width: 'min(300px, 100%)' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, authors, findings, measures" aria-label="Search literature" />
        {d && d.themes.length > 0 && <select className="select" style={{ width: 'auto' }} value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme"><option value="">All themes</option>{d.themes.map((t) => <option key={t}>{t}</option>)}</select>}
        {d && d.years.length > 0 && <select className="select" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year published"><option value="">All years</option>{d.years.map((y) => <option key={y}>{y}</option>)}</select>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-sm" onClick={() => setManage(true)}><Icon name="settings" />Manage fields</button>
        <button className="btn btn-sm" onClick={() => exp('xlsx')}><Icon name="download" />Export to Excel</button>
        <button className="btn btn-sm" onClick={() => exp('docx')}><Icon name="download" />Export to Word</button>
      </div>
      <div className="row wrap lm-status">
        <span className="lm-progress-text"><b className="num">{counts.fully_coded}</b> of <b className="num">{total}</b> source{total === 1 ? '' : 's'} with every field filled</span>
        <span className="lm-progress" role="progressbar" aria-label="Sources fully coded" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counts.fully_coded}><span style={{ width: `${total ? (counts.fully_coded / total) * 100 : 0}%` }} /></span>
        <span style={{ flex: 1 }} />
        <div className="seg" role="radiogroup" aria-label="Coding status">
          {([['', `All ${total}`], ['in_progress', `In progress ${counts.in_progress}`], ['not_started', `Not started ${counts.not_started}`], ['fully_coded', `Fully coded ${counts.fully_coded}`]] as ['' | Coding, string][]).map(([k, label]) => (
            <button key={k || 'all'} role="radio" aria-checked={status === k} onClick={() => setStatus(k)}>{label}</button>
          ))}
        </div>
      </div>
      {d && (d.total ?? 0) > d.items.length && <p className="faint" style={{ margin: 0, fontSize: 13 }}>Showing the newest {d.items.length.toLocaleString()} of {(d.total ?? 0).toLocaleString()} references. Search, or choose a theme or year, to find the rest; the exports include every reference.</p>}
      {!d ? <div className="skeleton" style={{ height: 200 }} /> : d.items.length === 0 ? <div className="empty">No references yet. Add one, or add them from a project's Literature tab.</div>
        : rows.length === 0 ? <div className="empty">No source is {CODING[status as Coding].toLowerCase()}.</div> : (
        <div className="lm-wrap" tabIndex={0} aria-label="Literature matrix">
          <table className="lm">
            <thead><tr>
              <th className="lm-src" scope="col">Source</th>
              {shown.map((c, i) => <th key={c.key} scope="col" className={`lm-h lm-c${i % 4}`}>{c.label}</th>)}
              <th className="lm-add"><button className="icon-btn sm" onClick={() => setManage(true)} aria-label="Add or change fields" title="Add or change fields"><Icon name="plus" /></button></th>
            </tr></thead>
            <tbody>{rows.map((l) => (
              <tr key={l.id}>
                <th scope="row" className={`lm-src is-${l.coding}`}>
                  <button className="lm-title" onClick={() => openRecord('literature', l.id)}>{l.title}</button>
                  <div className="lm-meta">{[l.authors, l.year].filter(Boolean).join(' · ')}</div>
                  <div className="lm-coding">{CODING[l.coding]}</div>
                </th>
                {shown.map((c, i) => <Cell key={c.key} col={c} tone={i % 4} value={valueOf(l, c)} label={`${c.label} of ${l.title}`} onSave={(v) => save(l, c, v)} />)}
                <td className="lm-add" />
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="row wrap" style={{ gap: 'var(--s-2)' }}>
        <span className="faint" style={{ fontSize: 13 }}>Reference lists:</span>
        {['apa', 'ris', 'bibtex'].map((f) => <a key={f} className="btn btn-sm btn-ghost" href={`/api/research/literature/citations?format=${f}`} download><Icon name="download" />{f === 'apa' ? 'APA 7' : f.toUpperCase()}</a>)}
        <span className="faint" style={{ fontSize: 13 }}>Click a cell to edit it. Open a source by its title to link its PDF in the Evidence tab.</span>
      </div>
      {manage && d && <ManageFields columns={d.columns} onClose={() => setManage(false)} onSaved={(cols) => { setD({ ...d, columns: cols }); load(); }} />}
    </div>
  );
}

/** One matrix cell: shows its text (or tags for list fields); click to edit in place. */
function Cell({ col, value, tone, label, onSave }: { col: MatrixColumn; value: string; tone: number; label: string; onSave: (v: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!edit) setV(value); }, [value, edit]);
  useLayoutEffect(() => { const t = ta.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.max(80, t.scrollHeight)}px`; } }, [v, edit]);
  const done = (keep: boolean) => { setEdit(false); if (keep) onSave(v.replace(/\s+$/, '')); else setV(value); };
  return (
    <td className={`lm-cell lm-c${tone}${edit ? ' editing' : ''}`}>
      {edit ? (
        <textarea ref={ta} className="lm-input" value={v} autoFocus aria-label={label} maxLength={20000}
          placeholder={col.list ? 'One per line' : ''}
          onChange={(e) => setV(e.target.value)} onBlur={() => done(true)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(true); } }} />
      ) : (
        <button className="lm-view" onClick={() => setEdit(true)} aria-label={`Edit ${label}`}>
          {!value.trim() ? <span className="lm-empty">Add</span>
            : col.list ? <span className="lm-chips">{split(value).map((x, i) => <span key={i} className="lm-chip">{x}</span>)}</span>
            : <span className="lm-text">{value}</span>}
        </button>
      )}
    </td>
  );
}

/** Show, hide, rename and reorder the matrix fields, and add fields of your own. */
function ManageFields({ columns, onClose, onSaved }: { columns: MatrixColumn[]; onClose: () => void; onSaved: (c: MatrixColumn[]) => void }) {
  const { toast } = useApp();
  const [cols, setCols] = useState<MatrixColumn[]>(columns.map((c) => ({ ...c })));
  const [name, setName] = useState('');
  const [list, setList] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<MatrixColumn>) => setCols(cols.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, d: number) => { const n = [...cols]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); setCols(n); };
  function add() {
    const label = name.trim(); if (!label) return;
    setCols([...cols, { key: '', label, list, custom: true, visible: true }]); setName(''); setList(false);
  }
  async function save(reset = false) {
    setBusy(true);
    try { const r = await api.put<{ columns: MatrixColumn[] }>('/research/literature/matrix', { columns: reset ? null : cols }); onSaved(r.columns); toast(reset ? 'Matrix fields set back to the defaults' : 'Matrix fields saved', 'ok'); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); }
    finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose} label="Manage matrix fields">
      <div className="modal lm-manage">
        <div className="modal-head"><span className="label">Literature matrix · fields</span><span style={{ flex: 1 }} />
          <button className="icon-btn sm" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body stack">
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>Tick the fields to show as columns, in this order. A source counts as fully coded when every shown field is filled. Hiding a field keeps what was written in it.</p>
          <ol className="lm-fields">{cols.map((c, i) => (
            <li key={c.key || `new${i}`}>
              <input type="checkbox" checked={c.visible} onChange={(e) => set(i, { visible: e.target.checked })} aria-label={`Show ${c.label}`} />
              <input className="input" value={c.label} maxLength={60} onChange={(e) => set(i, { label: e.target.value })} aria-label={`Name of field ${i + 1}`} />
              <span className="faint lm-kind">{c.custom ? (c.list ? 'Your field · tags' : 'Your field') : 'Built in'}</span>
              <button className="icon-btn sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${c.label} up`}><Icon name="up" /></button>
              <button className="icon-btn sm" onClick={() => move(i, 1)} disabled={i === cols.length - 1} aria-label={`Move ${c.label} down`}><Icon name="down" /></button>
              {c.custom ? <button className="icon-btn sm" onClick={() => { if (!c.key || window.confirm(`Remove the field “${c.label}”? What was written in it stays with each source but is no longer shown.`)) setCols(cols.filter((_, j) => j !== i)); }} aria-label={`Remove ${c.label}`}><Icon name="trash" /></button> : <span className="lm-spacer" />}
            </li>
          ))}</ol>
          <div className="row wrap lm-newfield">
            <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="New field, e.g. Reliability reported" aria-label="New field name" />
            <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={list} onChange={(e) => setList(e.target.checked)} />Show as tags (one per line)</label>
            <button className="btn btn-sm" onClick={add} disabled={!name.trim()}><Icon name="plus" />Add field</button>
          </div>
        </div>
        <div className="modal-foot row">
          <button className="btn btn-ghost btn-sm" onClick={() => { if (window.confirm('Go back to the default fields? Your own fields are taken off the matrix; what was written in them is kept with each source.')) void save(true); }} disabled={busy}>Use the defaults</button>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : 'Save fields'}</button>
        </div>
      </div>
    </Overlay>
  );
}
