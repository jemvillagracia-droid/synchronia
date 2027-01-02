import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, dataChanged, onDataChanged } from '../../lib/api';
import { useApp } from '../../components/AppContext';
import { Icon } from '../../components/Icon';
import { Overlay } from '../../components/Overlay';
import { exportFile } from '../../lib/research';
import { ImportReferences } from './ImportReferences';
import { cleanPaste, copyReferences, loadStyles, setPreferredStyle, type StyleList } from '../../lib/references';

export interface MatrixColumn { key: string; label: string; list?: boolean; custom: boolean; visible: boolean; computed?: boolean }
type Coding = 'not_started' | 'in_progress' | 'fully_coded';
interface Lit { id: number; title: string; authors?: string; year?: string; theme?: string; apa: string; ref: string; ref_html: string; coding: Coding;
  custom_json: Record<string, string>; saved_refs_json: Record<string, string>; [k: string]: unknown }
interface LitList { items: Lit[]; themes: string[]; years: string[]; total: number; shown: number; counts: Record<Coding, number>; page: number; per: number; pages: number; columns: MatrixColumn[]; style: string }

const CODING: Record<Coding, string> = { not_started: 'Not started', in_progress: 'In progress', fully_coded: 'Fully coded' };
const split = (v: string) => v.split(/\s*(?:;|\n)\s*/).map((x) => x.trim()).filter(Boolean);
const valueOf = (l: Lit, c: MatrixColumn) => (c.key === 'reference' ? l.ref : String((c.custom ? l.custom_json?.[c.key] : l[c.key]) ?? ''));
const n = (x: number) => x.toLocaleString('en-US');

/**
 * Literature matrix: one row per source, one column per field. Any cell is edited in place (click, type, then
 * click away or press Ctrl+Enter; Escape cancels). Fields can be shown, hidden, renamed, reordered and added under
 * Manage fields; the coding status of a source follows the fields shown. Sources come a page at a time, so a
 * library of hundreds of thousands stays quick; counts and exports always cover every matching source.
 */
export function LiteratureMatrix() {
  const { openNew, openRecord, toast } = useApp();
  const [q, setQ] = useState('');
  const [theme, setTheme] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<'' | Coding>('');
  const [page, setPage] = useState(1);
  const [d, setD] = useState<LitList | null>(null);
  const [manage, setManage] = useState(false);
  const [refs, setRefs] = useState(false);
  const [styles, setStyles] = useState<StyleList | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { loadStyles().then(setStyles).catch(() => {}); }, []);
  useEffect(() => { setPage(1); }, [q, theme, year, status]);
  const filters = useMemo(() => ({ ...(q ? { q } : {}), ...(theme ? { theme } : {}), ...(year ? { year } : {}), ...(status ? { status } : {}) }), [q, theme, year, status]);
  const load = useCallback(() => {
    api.get<LitList>(`/research/literature?${new URLSearchParams({ ...filters, page: String(page) })}`).then(setD).catch((e) => toast(`The matrix could not be loaded: ${(e as Error).message}`, 'error'));
  }, [filters, page, toast]);
  useEffect(() => { const t = window.setTimeout(load, 200); const off = onDataChanged(load); return () => { window.clearTimeout(t); off(); }; }, [load]);
  useEffect(() => { wrap.current?.scrollTo({ top: 0 }); }, [page]);

  const shown = useMemo(() => (d ? d.columns.filter((c) => c.visible) : []), [d]);
  const counts = d?.counts || { not_started: 0, in_progress: 0, fully_coded: 0 };
  const total = d?.total || 0;
  const rows = d?.items || [];
  const style = d?.style || styles?.style || 'apa7';
  const styleName = styles?.styles.find((s) => s.key === style)?.label || 'APA 7th';

  /** Save one cell. The row is updated at once and its coding status worked out again from the fields shown. */
  async function save(l: Lit, c: MatrixColumn, value: string) {
    if (value === valueOf(l, c)) return;
    if (c.key === 'reference') {
      try { await api.put(`/research/literature/${l.id}/references`, { style, text: value }); toast(value.trim() ? `${styleName} reference saved for this source` : `Back to the generated ${styleName} reference`, 'ok'); load(); }
      catch (e) { toast(`Not saved: ${(e as Error).message}`, 'error'); }
      return;
    }
    const body = c.custom ? { custom_json: { ...(l.custom_json || {}), [c.key]: value } } : { [c.key]: value || null };
    const next = (x: Lit): Lit => {
      const nx = c.custom ? { ...x, custom_json: { ...(x.custom_json || {}), [c.key]: value } } : { ...x, [c.key]: value };
      const coded = shown.filter((s) => !s.computed);
      const filled = coded.filter((s) => valueOf(nx, s).trim()).length;
      return { ...nx, coding: filled === 0 ? 'not_started' : filled === coded.length ? 'fully_coded' : 'in_progress' };
    };
    setD((p) => (p ? { ...p, items: p.items.map((x) => (x.id === l.id ? next(x) : x)) } : p));
    try { await api.patch(`/records/literature/${l.id}`, body); dataChanged(); }
    catch (e) { toast(`Not saved: ${(e as Error).message}`, 'error'); load(); }
  }
  const exp = (format: 'xlsx' | 'docx') => exportFile('/research/literature/matrix/export', { format, ...filters }, toast);
  async function chooseStyle(k: string) {
    try { await setPreferredStyle(k); setStyles(await loadStyles(true)); load(); toast(`References now in ${styles?.styles.find((s) => s.key === k)?.label || k}`, 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  const from = d && d.shown ? (d.page - 1) * d.per + 1 : 0;
  const to = d ? Math.min(d.shown, d.page * d.per) : 0;

  return (
    <div className="stack">
      <div className="row wrap">
        <button className="btn btn-primary" onClick={() => openNew('literature', { item_type: 'journal_article', ...(year ? { year } : {}) })}><Icon name="plus" />Add reference</button>
        <ImportReferences label="Import" />
        <input className="input" style={{ flex: '1 1 200px', width: 'auto', maxWidth: 300 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, authors, findings, measures, DOI" aria-label="Search literature" />
        {d && d.themes.length > 0 && <select className="select lm-themesel" style={{ width: 'auto' }} value={theme} title={theme || 'All themes'} onChange={(e) => setTheme(e.target.value)} aria-label="Theme"><option value="">All themes</option>{d.themes.map((t) => <option key={t}>{t}</option>)}</select>}
        {d && d.years.length > 0 && <select className="select" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year published"><option value="">All years</option>{d.years.map((y) => <option key={y}>{y}</option>)}</select>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-sm" onClick={() => setManage(true)}><Icon name="settings" />Manage fields</button>
        <button className="btn btn-sm" onClick={() => exp('xlsx')}><Icon name="download" />Export to Excel</button>
        <button className="btn btn-sm" onClick={() => exp('docx')}><Icon name="download" />Export to Word</button>
      </div>
      <div className="row wrap lm-status">
        <span className="lm-progress-text"><b className="num">{n(counts.fully_coded)}</b> of <b className="num">{n(total)}</b> source{total === 1 ? '' : 's'} with every field filled</span>
        <span className="lm-progress" role="progressbar" aria-label="Sources fully coded" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counts.fully_coded}><span style={{ width: `${total ? (counts.fully_coded / total) * 100 : 0}%` }} /></span>
        <span style={{ flex: 1 }} />
        <div className="seg" role="radiogroup" aria-label="Coding status">
          {([['', `All ${n(total)}`], ['in_progress', `In progress ${n(counts.in_progress)}`], ['not_started', `Not started ${n(counts.not_started)}`], ['fully_coded', `Fully coded ${n(counts.fully_coded)}`]] as ['' | Coding, string][]).map(([k, label]) => (
            <button key={k || 'all'} role="radio" aria-checked={status === k} onClick={() => setStatus(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="row wrap lm-refbar">
        <label className="row" style={{ gap: 8 }}><span className="faint" style={{ fontSize: 13 }}>Reference style</span>
          <select className="select" style={{ width: 'auto' }} value={style} onChange={(e) => void chooseStyle(e.target.value)} aria-label="Reference style">
            {groups(styles).map(([g, list]) => <optgroup key={g} label={g}>{list.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</optgroup>)}
          </select></label>
        <button className="btn btn-sm" onClick={() => setRefs(true)} disabled={!total}><Icon name="download" />Reference list…</button>
        <button className="btn btn-sm btn-ghost" disabled={!rows.length} onClick={() => copyReferences(rows.map((l) => ({ html: l.ref_html, text: l.ref }))).then(() => toast(`Copied ${n(rows.length)} reference${rows.length === 1 ? '' : 's'} (${styleName}). Paste into Word or Google Docs to keep the italics and hanging indent.`, 'ok'), () => toast('Could not copy to the clipboard', 'error'))}><Icon name="copy" />Copy this page's references</button>
        <span style={{ flex: 1 }} />
        {d && d.pages > 1 && <Pager page={d.page} pages={d.pages} onPage={setPage} />}
      </div>
      {!d ? <div className="skeleton" style={{ height: 200 }} /> : total === 0 && !q && !theme && !year ? <div className="empty">No references yet. Add one, or add them from a project's Literature tab.</div>
        : rows.length === 0 ? <div className="empty">{status ? `No source is ${CODING[status].toLowerCase()}.` : 'No source matches. Clear the search or filters.'}</div> : (
        <div className="lm-wrap" ref={wrap} tabIndex={0} aria-label="Literature matrix">
          <table className="lm lm-fixed" style={{ minWidth: 280 + 44 + shown.length * 210 + (shown.some((c) => c.key === 'reference') ? 130 : 0) }}>
            <thead><tr>
              <th className="lm-src" scope="col">Source</th>
              {shown.map((c, i) => <th key={c.key} scope="col" className={`lm-h lm-c${i % 4}${c.key === 'reference' ? ' lm-refh' : ''}`}>{c.key === 'reference' ? `Reference · ${styleName}` : c.label}</th>)}
              <th className="lm-add"><button className="icon-btn sm" onClick={() => setManage(true)} aria-label="Add or change fields" title="Add or change fields"><Icon name="plus" /></button></th>
            </tr></thead>
            <tbody>{rows.map((l) => (
              <tr key={l.id}>
                <th scope="row" className={`lm-src is-${l.coding}`}>
                  <button className="lm-title" onClick={() => openRecord('literature', l.id)}>{l.title}</button>
                  <div className="lm-meta">{[l.authors, l.year].filter(Boolean).join(' · ')}</div>
                  <div className="lm-coding">{CODING[l.coding]}</div>
                </th>
                {shown.map((c, i) => <Cell key={c.key} col={c} tone={i % 4} value={valueOf(l, c)} html={c.key === 'reference' ? l.ref_html : undefined}
                  saved={c.key === 'reference' && !!l.saved_refs_json?.[style]} label={`${c.key === 'reference' ? `${styleName} reference` : c.label} of ${l.title}`} onSave={(v) => save(l, c, v)} />)}
                <td className="lm-add" />
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="row wrap" style={{ gap: 'var(--s-2)' }}>
        {d && d.shown > 0 && <span className="faint num" style={{ fontSize: 13 }}>Showing {n(from)}–{n(to)} of {n(d.shown)}</span>}
        <span className="faint" style={{ fontSize: 13 }}>Click a cell to edit it; text pasted from a PDF is joined back into whole sentences. Open a source by its title to see every reference style or link its PDF.</span>
        <span style={{ flex: 1 }} />
        {d && d.pages > 1 && <Pager page={d.page} pages={d.pages} onPage={setPage} />}
      </div>
      {manage && d && <ManageFields columns={d.columns} onClose={() => setManage(false)} onSaved={(cols) => { setD({ ...d, columns: cols }); load(); }} />}
      {refs && styles && <ReferenceListDialog styles={styles} style={style} filters={filters} count={d?.shown || 0} onClose={() => setRefs(false)} />}
    </div>
  );
}

const groups = (s: StyleList | null) => {
  const m = new Map<string, StyleList['styles']>();
  for (const st of s?.styles || [{ key: 'apa7', label: 'APA 7th', group: 'Author–date' }]) { if (!m.has(st.group)) m.set(st.group, []); m.get(st.group)!.push(st); }
  return [...m.entries()];
};

/** First / previous / page number / next / last. The page number can be typed. */
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const [v, setV] = useState(String(page));
  useEffect(() => setV(String(page)), [page]);
  const go = (p: number) => onPage(Math.min(pages, Math.max(1, p)));
  return (
    <nav className="row lm-pager" aria-label="Matrix pages">
      <button className="icon-btn sm" onClick={() => go(1)} disabled={page <= 1} aria-label="First page" title="First page"><Icon name="first" /></button>
      <button className="icon-btn sm" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page" title="Previous page"><Icon name="left" /></button>
      <span className="faint" style={{ fontSize: 13 }}>Page</span>
      <input className="input num lm-pagein" value={v} inputMode="numeric" aria-label={`Page number, 1 to ${pages}`}
        onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onBlur={() => go(Number(v) || page)} onKeyDown={(e) => { if (e.key === 'Enter') go(Number(v) || page); }} />
      <span className="faint num" style={{ fontSize: 13 }}>of {n(pages)}</span>
      <button className="icon-btn sm" onClick={() => go(page + 1)} disabled={page >= pages} aria-label="Next page" title="Next page"><Icon name="right" /></button>
      <button className="icon-btn sm" onClick={() => go(pages)} disabled={page >= pages} aria-label="Last page" title="Last page"><Icon name="last" /></button>
    </nav>
  );
}

/** Download the reference list of every matching source: any style as text or Word, or a reference-manager file. */
function ReferenceListDialog({ styles, style, filters, count, onClose }: { styles: StyleList; style: string; filters: Record<string, string>; count: number; onClose: () => void }) {
  const { toast } = useApp();
  const [st, setSt] = useState(style);
  const [busy, setBusy] = useState(false);
  const qs = (format: string) => `/api/research/literature/citations?${new URLSearchParams({ ...filters, format })}`;
  const word = async () => { setBusy(true); try { await exportFile('/research/literature/references/export', { style: st, format: 'docx', ...filters }, toast); } finally { setBusy(false); } };
  const tooBig = count > 20000;
  return (
    <Overlay onClose={onClose} label="Reference list">
      <div className="modal lm-refs">
        <div className="modal-head"><span className="label">Reference list · {n(count)} source{count === 1 ? '' : 's'}</span><span style={{ flex: 1 }} />
          <button className="icon-btn sm" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body stack">
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>Every source that matches the current search and filters, sorted as the style requires (numbered styles are numbered in order). A reference you saved by hand for a style is used as written.</p>
          <label className="stack" style={{ gap: 6 }}><span className="label">Style</span>
            <select className="select" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Style of the list">
              {groups(styles).map(([g, list]) => <optgroup key={g} label={g}>{list.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</optgroup>)}
            </select></label>
          <div className="row wrap" style={{ gap: 'var(--s-2)' }}>
            <button className="btn btn-primary" onClick={word} disabled={busy || tooBig} title={tooBig ? 'A document can hold up to 20,000 references; use text or a reference-manager file' : undefined}><Icon name="download" />{busy ? 'Preparing…' : 'Word document'}</button>
            <a className="btn" href={qs(st)} download><Icon name="download" />Plain text</a>
          </div>
          {tooBig && <p className="faint" style={{ margin: 0, fontSize: 13 }}>Word documents hold up to 20,000 references. Narrow the list by year or theme, or use plain text or a reference-manager file, which have no limit.</p>}
          <span className="label" style={{ marginTop: 'var(--s-2)' }}>For reference managers</span>
          <div className="row wrap" style={{ gap: 'var(--s-2)' }}>
            {styles.exchange.map((x) => <a key={x.key} className="btn btn-sm" href={qs(x.key)} download><Icon name="download" />{x.label}</a>)}
          </div>
        </div>
        <div className="modal-foot row"><span style={{ flex: 1 }} /><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </Overlay>
  );
}

/** One matrix cell: shows its text (or tags for list fields); click to edit in place. */
const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const LINE = 13 * 1.45; // .lm-text line height in px
const CHIPS = 3;

/**
 * One matrix box. Every box has the same size, so rows line up however long the text is.
 * Text that does not fit ends with "More · N words"; clicking opens a larger editor that floats
 * over the matrix (the row never grows), holds the full text and scrolls.
 */
function Cell({ col, value, html, saved, tone, label, onSave }: { col: MatrixColumn; value: string; html?: string; saved?: boolean; tone: number; label: string; onSave: (v: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  const [more, setMore] = useState(false);
  const [box, setBox] = useState<React.CSSProperties | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const td = useRef<HTMLTableCellElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (!edit) setV(value); }, [value, edit]);
  const isRef = col.key === 'reference';
  const items = col.list ? split(value) : [];
  // Does the text run past five lines? (scrollHeight counts the hidden lines too.)
  useLayoutEffect(() => {
    const el = body.current;
    setMore(col.list ? items.length > CHIPS || (!!el && el.scrollHeight > el.clientHeight + 1) : !!el && el.scrollHeight > LINE * 5 + 2);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // Place the editor over the box: wide enough to read, kept inside the window, opening upwards near the bottom.
  const place = useCallback(() => {
    const c = td.current; if (!c) return;
    const r = c.getBoundingClientRect(); const W = Math.round(Math.max(r.width - 12, Math.min(560, innerWidth - 32)));
    let left = r.left + 6; if (left + W > innerWidth - 16) left = Math.max(16, r.right - 6 - W);
    const cap = Math.round(innerHeight * 0.6); const below = innerHeight - r.top - 6 - 16; const above = r.bottom - 6 - 16;
    setBox(below >= Math.min(cap, 320) || below >= above
      ? { left, top: Math.round(r.top + 6), width: W, maxHeight: Math.min(cap, Math.round(below)) }
      : { left, bottom: Math.round(innerHeight - r.bottom + 6), width: W, maxHeight: Math.min(cap, Math.round(above)) });
  }, []);
  useLayoutEffect(() => {
    if (!edit) { setBox(null); return; }
    place(); addEventListener('resize', place); addEventListener('scroll', place, true);
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [edit, place]);
  // The editor grows with its text, then scrolls (literature text has no length limit).
  useLayoutEffect(() => {
    const t = ta.current; if (!t || !box) return;
    const cap = Number(box.maxHeight) - 26; t.style.height = 'auto'; t.style.height = `${Math.max(Math.min(160, cap), Math.min(t.scrollHeight + 2, cap))}px`;
  }, [v, box]);
  const done = (keep: boolean) => { setEdit(false); if (keep) onSave(isRef ? v.replace(/\s+/g, ' ').trim() : v.replace(/\s+$/, '')); else setV(value); };
  const n = words(value);
  return (
    <td ref={td} className={`lm-cell lm-c${tone}${edit ? ' editing' : ''}${isRef ? ' lm-refcell' : ''}`}>
      <button className={`lm-view${more ? ' has-more' : ''}`} onClick={() => setEdit(true)} aria-label={`Edit ${label}`} aria-expanded={edit} tabIndex={edit ? -1 : 0}>
        {!value.trim() ? <span className="lm-empty">Add</span>
          : col.list ? <span ref={body} className="lm-chips">{items.slice(0, CHIPS).map((x, i) => <span key={i} className="lm-chip">{x}</span>)}</span>
          : html && !saved ? <span ref={body} className="lm-text lm-ref" dangerouslySetInnerHTML={{ __html: html }} />
          : <span ref={body} className={`lm-text${isRef ? ' lm-ref' : ''}`}>{value}</span>}
        {(more || saved) && <span className="lm-foot">
          {saved && <span className="lm-saved">Saved by you</span>}
          {more && <span className="lm-more">{col.list && items.length > CHIPS ? `+${items.length - CHIPS} more` : `More · ${n.toLocaleString('en-US')} words`}</span>}
        </span>}
      </button>
      {edit && box && createPortal(
        <div className={`lm-editor lm-c${tone}`} style={box}>
          <textarea ref={ta} className="lm-input" value={v} autoFocus aria-label={label}
            placeholder={col.list ? 'One per line' : isRef ? 'Leave empty to use the generated reference' : ''}
            onChange={(e) => setV(e.target.value)} onBlur={() => done(true)} onPaste={(e) => cleanPaste(e, { list: col.list, oneLine: isRef })}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(true); } }} />
          <div className="lm-editor-foot"><span>{col.label}</span><span className="num">{words(v).toLocaleString('en-US')} words · Click outside or Ctrl+Enter to save · Esc to cancel</span></div>
        </div>, document.body)}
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
