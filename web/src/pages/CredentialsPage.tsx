// Professional Development › Credentials Tracker (DBM-CHED JC No. 3, s. 2022; Enhanced IG JC No. 01, s. 2026, Annex A).
// One table of every requirement: ticks, documents, N/A and notes on each row, which opens to the portfolio records
// claimed under it (document statuses, points, planned goals). The tracker runs in cycles that can be saved and reset,
// and a tracker workbook can be imported in one step.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, dataChanged, onDataChanged, uploadFile } from '../lib/api';
import { download } from '../lib/download';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { Overlay } from '../components/Overlay';

type DocStatus = 'secured' | 'missing' | 'pending' | 'na' | 'unset';
interface Doc { index: number; label: string; short: string; status: DocStatus }
interface Claim { claim_id: number; type: string; id: number | null; title: string; date: string | null; evidence: number; quantity: number; share?: number; several_authors?: boolean; note: string | null; status: 'claimed' | 'planned'; docs: Doc[]; missing?: boolean }
interface Suggestion { type: string; id: number; title: string; date: string | null; evidence: number; quantity: number; note: string | null }
interface Indicator { code: string; title: string; points: number | null; unit: 'each' | 'hour' | 'year' | 'rating'; shared?: boolean; evidence: string[]; evidence_short: string[]; claims: Claim[]; suggestions: Suggestion[]; estimated: number }
interface Criterion { code: string; title: string; max: number; bonus: boolean; estimated: number; indicators: Indicator[] }
interface Kra { code: string; title: string; max: number; estimated: number; criteria: Criterion[] }
interface Action { claim_id: number; indicator: string; kra: string; record: string; document: string; status: DocStatus; value: number }
interface Rating { id: number; academic_year: string; semester: 1 | 2 | 3; set_rating: number | null; sef_rating: number | null }
interface Ratings { rows: Rating[]; set_average: number | null; sef_average: number | null; set_count: number; sef_count: number; divide_by?: 6 | 9 | null }
interface Checklist {
  ratings?: Ratings;
  source: string; total: number; projected: number; note: string; kras: Kra[]; actions: Action[];
  counts: { claims: number; planned: number; suggestions: number; docs_total: number; docs_secured: number; docs_missing: number; docs_pending: number; docs_unchecked: number };
}
interface ImportRow { key: string; type: string; label: string; title: string; record: Record<string, unknown>; indicator: string | null; indicator_title: string | null; planned: boolean; docs: Record<string, string>; existing_id: number | null; remark: string | null; why: string | null; keep?: boolean }
interface ImportPlan { sheets: { sheet: string; kind: string; rows: ImportRow[] }[]; skipped: { sheet: string; why: string }[]; total: number }

const DOC_LABEL: Record<Exclude<DocStatus, 'unset'>, string> = { secured: 'Secured', missing: 'Missing', pending: 'Pending', na: 'N/A' };
const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));
const short = (code: string) => code.replace(/^[IV]+\./, '');

interface SimpleItem { code: string; title: string; points: number | null; unit: string; done: boolean; na: boolean; note: string; docs: { index: number; label: string; short: string; done: boolean }[] }
interface Simple { source: string; counts: { total: number; done: number; na: number; docs_total: number; docs_done: number }; kras: { code: string; title: string; max: number; criteria: { code: string; title: string; max: number; bonus: boolean; items: SimpleItem[] }[] }[] }
interface CycleSummary { ready: number; applicable: number; na: number; docs_done: number; docs_total: number; points: number; projected: number; claims: number; planned: number; kras: { code: string; title: string; max: number; estimated: number }[] }
interface Cycles { current: { label: string; started_at: string | null; summary: CycleSummary }; open: { id: number | null; label: string; active: boolean }[]; saved: { id: number; label: string; started_at: string | null; closed_at: string; summary: CycleSummary }[] }
interface SavedCycle { id: number; label: string; started_at: string | null; closed_at: string; summary: CycleSummary; simple: Simple; full: Checklist }
type Show = 'all' | 'todo' | 'done' | 'na' | 'records' | 'planned';
const SHOW: [Show, string][] = [['all', 'All'], ['todo', 'To do'], ['done', 'Done'], ['na', 'N/A'], ['records', 'With records'], ['planned', 'Planned goals']];
const day = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '');
/** The next cycle's name: the years move on by the length of the period ("Cycle 2023–2026" → "Cycle 2026–2029"); a single year by three, the circular's period. */
const nextName = (l: string) => {
  const ys = (l.match(/\d{4}/g) || []).map(Number);
  if (!ys.length) return `${l} (next)`;
  const by = ys.length > 1 ? Math.max(1, ys[ys.length - 1] - ys[0]) : 3;
  return l.replace(/\d{4}/g, (y) => String(Number(y) + by));
};
const ptsOf = (ind: Indicator, q: number, share = 100) => (ind.points == null ? 0 : ind.unit === 'rating' ? (ind.points * q) / 100 : (ind.points * q * share) / 100);

/**
 * The Credentials Tracker for DBM-CHED JC No. 3: one table of every Annex A requirement. Each row is ticked with its
 * documents (or marked N/A), and opens to the portfolio records claimed under it, their document statuses and points.
 * The tracker runs in cycles: saving a cycle keeps a full copy and resets what the next cycle should start without.
 */
export function CredentialsPage() {
  const { toast, openRecord } = useApp();
  const [c, setC] = useState<Checklist | null>(null);
  const [s, setS] = useState<Simple | null>(null);
  const [cyc, setCyc] = useState<Cycles | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('synchronia-jc-simple-open') || '{"I":true,"II":true,"III":true,"IV":true}'); } catch { return { I: true, II: true, III: true, IV: true }; } });
  const [rows, setRows] = useState<Record<string, boolean>>({});
  const [show, setShow] = useState<Show>('all');
  const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [saving, setSaving] = useState(false);
  const [past, setPast] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [opening, setOpening] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const load = useCallback(() => {
    const n = ++latest.current;
    Promise.all([api.get<Checklist>('/portfolio/jc'), api.get<Simple>('/portfolio/jc/simple'), api.get<Cycles>('/portfolio/jc/cycles')])
      .then(([a, b, y]) => { if (n === latest.current) { setC(a); setS(b); setCyc(y); } })
      .catch((e) => toast((e as Error).message, 'error'));
  }, [toast]);
  useEffect(() => { load(); return onDataChanged(load); }, [load]);
  const toggle = (k: string) => setOpen((o) => { const n = { ...o, [k]: !o[k] }; try { localStorage.setItem('synchronia-jc-simple-open', JSON.stringify(n)); } catch { /* this session only */ } return n; });
  const setAll = (v: boolean) => { const n: Record<string, boolean> = v ? { I: true, II: true, III: true, IV: true } : {}; setOpen(n); try { localStorage.setItem('synchronia-jc-simple-open', JSON.stringify(n)); } catch { /* this session only */ } };

  async function call(fn: () => Promise<unknown>, ok?: string) {
    try { await fn(); if (ok) toast(ok, 'ok'); dataChanged(); } catch (e) { toast((e as Error).message, 'error'); load(); }
  }
  /** A requirement's tick, documents, note or N/A: shown at once, then saved; the server's answer settles it. */
  function save(code: string, body: { done?: boolean; docs?: Record<number, boolean>; note?: string; na?: boolean }, local: (i: SimpleItem) => SimpleItem) {
    const map = (x: Simple, f: (i: SimpleItem) => SimpleItem) => recount({ ...x, kras: x.kras.map((k) => ({ ...k, criteria: k.criteria.map((cr) => ({ ...cr, items: cr.items.map((i) => (i.code === code ? f(i) : i)) })) })) });
    setS((x) => x && map(x, local));
    api.put<{ done: boolean; na: boolean; docs: boolean[]; note: string | null }>(`/portfolio/jc/simple/${encodeURIComponent(code)}`, body)
      .then((r) => { setS((x) => x && map(x, (i) => ({ ...i, done: r.done, na: !!r.na, note: r.note || '', docs: i.docs.map((d) => ({ ...d, done: r.docs[d.index] })) }))); api.get<Cycles>('/portfolio/jc/cycles').then(setCyc).catch(() => {}); })
      .catch((e) => { toast(`Not saved: ${(e as Error).message}`, 'error'); load(); });
  }
  /** One claimed record's document status: shown at once, then saved. */
  function setDoc(cl: Claim, d: Doc, status: DocStatus) {
    setC((x) => x && { ...x, kras: x.kras.map((k) => ({ ...k, criteria: k.criteria.map((cr) => ({ ...cr, indicators: cr.indicators.map((i) => ({ ...i, claims: i.claims.map((q) => (q.claim_id === cl.claim_id ? { ...q, docs: q.docs.map((y) => (y.index === d.index ? { ...y, status } : y)) } : q)) })) })) })) });
    void call(() => api.put(`/portfolio/jc/claims/${cl.claim_id}`, { docs: { [d.index]: status === 'unset' ? null : status } }));
  }
  async function exportAs(format: 'docx' | 'pdf' | 'xlsx', cycleId?: number) {
    setBusy(`${format}${cycleId ?? ''}`);
    try { const r = await api.post<{ download: string; file_name: string }>('/portfolio/jc/simple/export', { format, cycle_id: cycleId ?? null }); download(r.download, r.file_name); toast(`Exported ${r.file_name}`, 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(''); }
  }
  async function readTracker(f: File) {
    setBusy('import');
    try {
      const p = await uploadFile<ImportPlan>('/portfolio/jc/import/read', f, { ext: /\.xlsx$/i, refuse: 'is not an Excel workbook (.xlsx). Open it in Excel and use Save As → Excel Workbook.', maxMb: 30 });
      setPlan({ ...p, sheets: p.sheets.map((x) => ({ ...x, rows: x.rows.map((r) => ({ ...r, keep: true })) })) });
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(''); if (file.current) file.current.value = ''; }
  }
  async function claimAll() {
    if (!c) return;
    const all = c.kras.flatMap((k) => k.criteria.flatMap((cr) => cr.indicators.flatMap((i) => i.suggestions.map((x) => ({ indicator: i.code, type: x.type, id: x.id, quantity: x.quantity })))));
    if (!all.length) return;
    setBusy('claim');
    let n = 0;
    for (const x of all) { try { await api.post('/portfolio/jc/claims', x); n++; } catch { /* already claimed or no longer there */ } }
    setBusy(''); toast(`Claimed ${n} record${n === 1 ? '' : 's'} — check each one’s documents next`, 'ok'); dataChanged();
  }
  const inds = useMemo(() => new Map((c?.kras || []).flatMap((k) => k.criteria.flatMap((cr) => cr.indicators.map((i) => [i.code, i] as const)))), [c]);
  const crEst = useMemo(() => new Map((c?.kras || []).flatMap((k) => k.criteria.map((cr) => [cr.code, cr.estimated] as const))), [c]);
  const jump = (code: string, kra: string) => {
    if (!open[kra]) toggle(kra);
    setShow('all'); setRows((r) => ({ ...r, [code]: true }));
    window.setTimeout(() => document.getElementById(`req-${code}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  };

  const head = (
    <div className="page-head">
      <div>
        <div className="crumb"><span className="bar" /><span className="label">Professional Development · DBM-CHED Joint Circular (JC) No. 03, s. 2022</span></div>
        <h1 className="display">DBM-CHED Joint Circular (JC) No. 03, s. 2022</h1>
        <div className="sub">Credentials tracker for faculty position reclassification, following the Enhanced Implementing Guidelines (JC No. 01, s. 2026), Annex A. Every requirement is in one table: tick it and its documents, and open it to claim your portfolio records and see the points.</div>
      </div>
      <div className="actions">
        <input ref={file} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readTracker(f); }} />
        <button className="btn" onClick={() => file.current?.click()} disabled={busy === 'import'}><Icon name="upload" />{busy === 'import' ? 'Reading…' : 'Import tracker (Excel)'}</button>
        <button className="btn" onClick={() => exportAs('xlsx')} disabled={!!busy}><Icon name="download" />Excel</button>
        <button className="btn" onClick={() => exportAs('docx')} disabled={!!busy}><Icon name="download" />Word</button>
        <button className="btn" onClick={() => exportAs('pdf')} disabled={!!busy}><Icon name="download" />PDF</button>
      </div>
    </div>
  );
  if (!c || !s || !cyc) return <div className="page">{head}<div className="skeleton" style={{ height: 320 }} /></div>;
  const docsPct = c.counts.docs_total ? Math.round((c.counts.docs_secured / c.counts.docs_total) * 100) : 0;
  const readyPct = s.counts.total ? Math.round((s.counts.done / s.counts.total) * 100) : 0;
  const keep = (i: SimpleItem) => {
    const ind = inds.get(i.code);
    if (show === 'all') return true;
    if (show === 'na') return i.na;
    if (show === 'done') return i.done;
    if (show === 'todo') return !i.done && !i.na;
    if (show === 'records') return !!ind && (ind.claims.length > 0 || ind.suggestions.length > 0);
    return !!ind && ind.claims.some((x) => x.status === 'planned');
  };
  const markNa = (i: SimpleItem, na: boolean) => save(i.code, { na }, (x) => (na ? { ...x, na: true, done: false, docs: x.docs.map((dd) => ({ ...dd, done: false })) } : { ...x, na: false }));
  return (
    <div className="page jc-page">
      {head}

      {cyc.open.length > 1 && (
        <div className="jc-open"><span className="label">Open cycles</span>
          <div className="seg" role="group" aria-label="Open cycles">
            {cyc.open.map((o) => <button key={o.id ?? 'current'} aria-pressed={o.active} onClick={() => { if (!o.active) { setRows({}); setRenaming(false); void call(() => api.put('/portfolio/jc/cycles/switch', { id: o.id }), `Now showing “${o.label}”`); } }}>{o.label}</button>)}
          </div>
          <span className="faint">Each keeps its own ticks, records, notes and ratings.</span>
        </div>
      )}
      <section className="jc-cycle" aria-label="Tracker cycle">
        <span className="code">CYCLE</span>
        {renaming ? (
          <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('label'); void call(() => api.put('/portfolio/jc/cycles/current', { label: v }), 'Cycle renamed').then(() => setRenaming(false)); }}>
            <input name="label" className="input select-sm" defaultValue={cyc.current.label} aria-label="Name of this cycle" maxLength={120} autoFocus required />
            <button className="btn btn-sm btn-primary">Save</button><button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenaming(false)}>Cancel</button>
          </form>
        ) : (
          <span className="jc-cycle-name"><b>{cyc.current.label}</b><button className="icon-btn sm" aria-label="Rename this cycle" title="Rename this cycle" onClick={() => setRenaming(true)}><Icon name="edit" /></button></span>
        )}
        <span className="faint">{cyc.current.started_at ? `Started ${day(cyc.current.started_at)}` : 'Not started yet'} · saves as you go</span>
        <span className="grow" />
        {cyc.open.length < 3 && <button className="btn btn-sm" onClick={() => setOpening(true)}><Icon name="plus" />Open another cycle…</button>}
        <button className="btn btn-sm" onClick={() => setPast(true)} disabled={!cyc.saved.length}><Icon name="history" />Past cycles{cyc.saved.length ? ` (${cyc.saved.length})` : ''}</button>
        <button className="btn btn-sm btn-primary" onClick={() => setSaving(true)}><Icon name="check" />Save cycle and start the next…</button>
      </section>

      <div className="jc-summary">
        <div className="jc-total"><span className="label">Estimated points</span><b>{pts(c.total)}</b><span className="faint">of 400 · four KRAs × 100</span>
          {c.projected > 0 && <button className="jc-proj linkish" onClick={() => setShow('planned')}>+{pts(c.projected)} when planned goals are completed</button>}</div>
        <div className="jc-kras">
          {c.kras.map((k) => {
            const items = s.kras.find((x) => x.code === k.code)?.criteria.flatMap((cr) => cr.items).filter((i) => !i.na) || [];
            return (
              <button key={k.code} className="jc-kra-tile" onClick={() => { if (!open[k.code]) toggle(k.code); window.setTimeout(() => document.getElementById(`kra-${k.code}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }}>
                <span className="code">KRA {k.code}</span><span className="t">{k.title}</span>
                <span className="meter" aria-hidden><i style={{ width: `${Math.min(100, (k.estimated / k.max) * 100)}%` }} /></span>
                <span className="n"><b>{pts(k.estimated)}</b> / {k.max} · {items.filter((i) => i.done).length} of {items.length} ready</span>
              </button>
            );
          })}
        </div>
        <div className="jc-docs jc-ready">
          <span className="label">Requirements ready</span>
          <span className="sc-progress-n"><b>{s.counts.done}</b> of {s.counts.total} applicable{s.counts.na ? ` · ${s.counts.na} N/A` : ''} · {s.counts.docs_done} of {s.counts.docs_total} documents</span>
          <span className="meter" aria-hidden><i style={{ width: `${readyPct}%` }} /></span>
        </div>
        <div className="jc-docs">
          <span className="label">Documents of claimed records</span>
          <span className="sc-progress-n"><b>{c.counts.docs_secured}</b> {c.counts.docs_total ? `of ${c.counts.docs_total} secured (${docsPct}%) · ${c.counts.docs_missing} missing · ${c.counts.docs_pending} pending · ${c.counts.docs_unchecked} not yet checked` : 'secured · no records claimed yet'}</span>
          <span className="jc-docbar" aria-label={`${c.counts.docs_secured} of ${c.counts.docs_total} documents secured`}>
            {(['secured', 'pending', 'missing', 'unchecked'] as const).map((k) => { const n = c.counts[`docs_${k}` as const]; return n ? <i key={k} className={k} style={{ flexGrow: n }} /> : null; })}
          </span>
        </div>
      </div>

      {c.counts.suggestions > 0 && (
        <div className="alert info jc-sugg-bar">
          <span><b>{c.counts.suggestions}</b> record{c.counts.suggestions === 1 ? '' : 's'} in your portfolio {c.counts.suggestions === 1 ? 'matches a requirement and is' : 'match a requirement and are'} not claimed yet.</span>
          <span className="row" style={{ gap: 8 }}>
            <button className="btn btn-sm" onClick={() => setShow('records')}>Review them</button>
            <button className="btn btn-sm btn-primary" onClick={claimAll} disabled={busy === 'claim'}>{busy === 'claim' ? 'Claiming…' : 'Claim all'}</button>
          </span>
        </div>
      )}
      {c.actions.length > 0 && (
        <details className="panel jc-actions">
          <summary className="panel-head"><span className="code">NXT</span><h2>Documents to secure next</h2><span className="faint" style={{ marginLeft: 'auto' }}>{c.actions.length}</span></summary>
          <ul className="list">
            {c.actions.slice(0, 8).map((a, i) => (
              <li key={`${a.claim_id}-${i}`}>
                <span className={`jc-dot ${a.status}`} aria-hidden />
                <button className="rowlink grow" onClick={() => jump(a.indicator, a.kra)}><span className="t">{a.document}<span className="s">{a.record} · {a.indicator}</span></span></button>
                <span className={`tag ${a.status === 'missing' ? 'red' : ''}`}>{a.status === 'unset' ? 'not checked' : a.status}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="sc-head">
        <div className="seg" role="group" aria-label="Show">
          {SHOW.map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
        </div>
        <span className="row" style={{ gap: 8 }}>
          <button className="btn btn-sm btn-ghost" onClick={() => setAll(true)}>Expand all</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setAll(false)}>Collapse all</button>
        </span>
      </div>
      <div className="jc-legend" aria-hidden>
        <span><span className="jc-box secured"><Icon name="check" size={10} /></span> Secured</span><span><span className="jc-box" /> Not yet</span>
        <span><span className="jc-box pending">…</span> Pending</span><span><span className="jc-box missing">✕</span> Missing</span><span><span className="jc-box na">—</span> N/A</span>
        <span className="faint">Tick a requirement when you have it and its documents as you collect them. “Records” opens what you claim under it; a record’s boxes take right-click for pending, missing or N/A.</span>
      </div>
      <div className="jc-scroll">
        <table className="sc-table sc-one jc-one">
          <colgroup><col style={{ width: 44 }} /><col style={{ width: 70 }} /><col /><col style={{ width: 92 }} /><col style={{ width: 112 }} /><col style={{ width: 92 }} /><col style={{ width: "29%" }} /></colgroup>
          <thead><tr><th aria-label="Done" /><th>Code</th><th>Requirement</th><th>Points</th><th>Records</th><th>Estimate</th><th>Documents</th></tr></thead>
          {s.kras.map((k) => {
            const items = k.criteria.flatMap((cr) => cr.items).filter((i) => !i.na); const d = items.filter((i) => i.done).length;
            const est = c.kras.find((x) => x.code === k.code)?.estimated || 0;
            return (
              <tbody key={k.code} id={`kra-${k.code}`}>
                <tr className="sc-kra-row"><td colSpan={7}><div className="panel-head">
                  <button className="jc-head" aria-expanded={!!open[k.code]} onClick={() => toggle(k.code)}>
                    <span className="code">KRA {k.code}</span><h2>{k.title}</h2>
                    <span className="jc-score"><b>{d}</b> / {items.length} ready · <b>{pts(est)}</b> / {k.max} pts</span><Icon name={open[k.code] ? 'up' : 'down'} size={16} />
                  </button>
                </div></td></tr>
                {open[k.code] && k.criteria.map((cr) => {
                  const list = cr.items.filter(keep);
                  if (!list.length) return null;
                  return [
                    <tr key={cr.code} className="sc-crit-row"><td colSpan={7}>Criterion {cr.code.split('.').pop()} — {cr.title}<span className="faint"> · maximum {cr.max}{cr.bonus ? ' (bonus)' : ''} · estimated {pts(crEst.get(cr.code) || 0)}</span></td></tr>,
                    cr.code === 'I.A' && c.ratings ? <tr key="ratings" className="jc-detail"><td colSpan={7}><RatingsTable r={c.ratings} period={cyc.current.label} onCall={call} /></td></tr> : null,
                    ...list.flatMap((i) => {
                      const ind = inds.get(i.code);
                      const n = ind?.claims.length || 0; const sg = ind?.suggestions.length || 0;
                      const isOpen = !!rows[i.code];
                      return [
                        <tr key={i.code} id={`req-${i.code}`} className={`${i.na ? 'na' : i.done ? 'done' : ''} ${isOpen ? 'open' : ''}`}>
                          <td className="c"><input type="checkbox" className="check sc-main" checked={i.done} disabled={i.na} aria-label={`${i.title}: have it`}
                            onChange={(e) => save(i.code, { done: e.target.checked }, (x) => ({ ...x, done: e.target.checked, docs: x.docs.map((dd) => ({ ...dd, done: e.target.checked })) }))} /></td>
                          <td className="code">{short(i.code)}</td>
                          <td><span className="sc-title">{i.title}</span>
                            <input className="sc-note" defaultValue={i.note} key={`${i.code}:${i.note}`} placeholder="Add a note…" aria-label={`Note for ${i.title}`} maxLength={500}
                              onBlur={(e) => { if (e.target.value.trim() !== i.note) save(i.code, { note: e.target.value }, (x) => ({ ...x, note: e.target.value.trim() })); }} /></td>
                          <td className="pts">{i.points == null ? '—' : `${i.points}${i.unit === 'each' ? '' : i.unit === 'rating' ? ' × rating' : ` / ${i.unit}`}`}</td>
                          <td><button className={`jc-recs ${n ? 'has' : ''}`} aria-expanded={isOpen} aria-label={`Records for ${i.title}`} onClick={() => setRows((r) => ({ ...r, [i.code]: !r[i.code] }))}>
                            {n ? `${n} record${n === 1 ? '' : 's'}` : 'Records'}{sg ? <span className="jc-sugg-n" title="Suggested from your portfolio"> +{sg}</span> : null}<Icon name={isOpen ? 'up' : 'down'} size={12} />
                          </button></td>
                          <td className="num">{ind?.estimated ? <b>{pts(ind.estimated)}</b> : ''}</td>
                          <td><span className="sc-docs">
                            {i.na ? <span className="sc-na-label">Not applicable</span> : i.docs.map((dd) => (
                              <label key={dd.index} className={`sc-doc ${dd.done ? 'on' : ''}`} title={dd.label}>
                                <input type="checkbox" className="check" checked={dd.done}
                                  onChange={(e) => save(i.code, { docs: { [dd.index]: e.target.checked } }, (x) => { const docs = x.docs.map((y) => (y.index === dd.index ? { ...y, done: e.target.checked } : y)); return { ...x, docs, done: docs.every((y) => y.done) }; })} />
                                {dd.short}
                              </label>
                            ))}
                            <button type="button" className={`sc-na ${i.na ? 'on' : ''}`} aria-pressed={i.na}
                              title={i.na ? 'Count this requirement again' : 'This requirement does not apply to me'}
                              aria-label={i.na ? `${i.title}: mark applicable` : `${i.title}: not applicable`}
                              onClick={() => markNa(i, !i.na)}>{i.na ? 'Applies' : 'N/A'}</button>
                          </span></td>
                        </tr>,
                        isOpen && ind ? <tr key={`${i.code}-d`} className="jc-detail"><td colSpan={7}><ClaimsDetail ind={ind} rated={i.code === 'I.A.1' ? c.ratings?.set_average : i.code === 'I.A.2' ? c.ratings?.sef_average : null} onCall={call} onDoc={setDoc} openRecord={openRecord} /></td></tr> : null,
                      ];
                    }),
                  ];
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="faint" style={{ fontSize: 12 }}>{c.note} Source: {c.source}.</p>
      {plan && <ImportDialog plan={plan} setPlan={setPlan} onDone={() => { setPlan(null); dataChanged(); }} />}
      {opening && <OpenCycleDialog cyc={cyc} onClose={() => setOpening(false)} onDone={(l) => { setOpening(false); setRows({}); toast(`Opened “${l}”. Switch between cycles at the top.`, 'ok'); dataChanged(); }} />}
      {saving && <SaveCycleDialog cyc={cyc} onClose={() => setSaving(false)} onDone={(label) => { setSaving(false); setRows({}); toast(`Saved “${label}” under Past cycles.`, 'ok'); dataChanged(); }} />}
      {past && <PastCycles cyc={cyc} busy={busy} onExport={exportAs} onClose={() => setPast(false)} onChanged={() => dataChanged()} />}
    </div>
  );
}

/** A second evaluation period next to the current one, e.g. preparing 2026–2029 while applying for 2023–2026. */
function OpenCycleDialog({ cyc, onClose, onDone }: { cyc: Cycles; onClose: () => void; onDone: (label: string) => void }) {
  const { toast } = useApp();
  const [label, setLabel] = useState(() => nextName(cyc.open[cyc.open.length - 1].label));
  const [busy, setBusy] = useState(false);
  return (
    <Overlay onClose={onClose} label="Open another cycle">
      <div className="modal jc-cycle-dlg">
        <header className="modal-head"><span className="code">CYC</span><h2>Open another cycle</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        <form className="modal-body stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/portfolio/jc/cycles/open', { label }); onDone(label); } catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); } }}>
          <p className="muted" style={{ margin: 0 }}>It starts empty. “{cyc.current.label}” stays open exactly as it is, and you can switch between them any time.</p>
          <label className="field"><span className="label">Name of the new cycle</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} required data-autofocus /></label>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !label.trim()}>Open cycle</button>
          </div>
        </form>
      </div>
    </Overlay>
  );
}

function SaveCycleDialog({ cyc, onClose, onDone }: { cyc: Cycles; onClose: () => void; onDone: (label: string) => void }) {
  const { toast } = useApp();
  const [label, setLabel] = useState(cyc.current.label);
  const [next, setNext] = useState(() => nextName(cyc.current.label));
  const [reset, setReset] = useState({ ticks: true, claim_docs: true, notes: false, na: false, claims: false, ratings: false });
  const [busy, setBusy] = useState(false);
  const others = cyc.open.filter((o) => !o.active);
  const [goOn, setGoOn] = useState<number | null>(others[0]?.id ?? null);
  const sm = cyc.current.summary;
  const OPTS: [keyof typeof reset, string, string][] = [
    ['ticks', 'Untick every requirement and document', 'The checklist starts empty for the new cycle.'],
    ['claim_docs', 'Clear the document statuses of claimed records', 'Records stay claimed; their documents go back to “not checked”.'],
    ['claims', 'Remove the claimed records from the tracker', 'Your portfolio records are kept and are suggested again.'],
    ['ratings', 'Clear the SET and SEF ratings', 'The ratings per semester under KRA I start empty.'],
    ['notes', 'Clear the notes', 'Notes on each requirement.'],
    ['na', 'Clear the N/A marks', 'Every requirement counts again.'],
  ];
  async function go() {
    setBusy(true);
    try { await api.post('/portfolio/jc/cycles', goOn != null ? { label, continue_with: goOn } : { label, next_label: next, reset }); onDone(label); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose} label="Save cycle">
      <div className="modal jc-cycle-dlg">
        <header className="modal-head"><span className="code">CYC</span><h2>Save cycle and start the next</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        <form className="modal-body stack" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <p className="muted" style={{ margin: 0 }}>A complete copy of this cycle is kept first — {sm.ready} of {sm.applicable} requirements ready, {sm.claims} record{sm.claims === 1 ? '' : 's'} claimed, {pts(sm.points)} estimated points. You can open and export it any time under Past cycles.</p>
          <label className="field"><span className="label">Save this cycle as</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} required /></label>
          {others.length > 0 && <label className="field"><span className="label">After saving</span>
            <select className="select" value={goOn ?? ''} onChange={(e) => setGoOn(e.target.value ? Number(e.target.value) : null)}>
              {others.map((o) => <option key={o.id} value={o.id as number}>Close it and continue with “{o.label}”</option>)}
              <option value="">Start a new cycle from this one</option>
            </select></label>}
          {goOn == null && <><label className="field"><span className="label">Name of the next cycle</span><input className="input" value={next} onChange={(e) => setNext(e.target.value)} maxLength={120} required /></label>
          <fieldset className="jc-reset"><legend>Start the next cycle with</legend>
            {OPTS.map(([k, t, d]) => (
              <label key={k} className="checkline"><input type="checkbox" className="check" checked={reset[k]} onChange={(e) => setReset((r) => ({ ...r, [k]: e.target.checked }))} disabled={k === 'claim_docs' && reset.claims} />
                <span>{t}<span className="s">{d}</span></span></label>
            ))}
          </fieldset></>}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !label.trim() || (goOn == null && !next.trim())}>{busy ? 'Saving…' : goOn != null ? 'Save and continue' : 'Save cycle and start the next'}</button>
          </div>
        </form>
      </div>
    </Overlay>
  );
}

function PastCycles({ cyc, busy, onExport, onClose, onChanged }: { cyc: Cycles; busy: string; onExport: (f: 'docx' | 'pdf' | 'xlsx', id?: number) => void; onClose: () => void; onChanged: () => void }) {
  const { toast } = useApp();
  const [view, setView] = useState<SavedCycle | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const openCycle = (id: number) => api.get<SavedCycle>(`/portfolio/jc/cycles/${id}`).then(setView).catch((e) => toast((e as Error).message, 'error'));
  async function remove(id: number) {
    try { await api.del(`/portfolio/jc/cycles/${id}`); toast('Saved cycle deleted', 'ok'); setConfirm(null); setView(null); onChanged(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <Overlay onClose={onClose} label="Past cycles">
      <div className="modal modal-wide jc-past">
        <header className="modal-head"><span className="code">CYC</span><h2>{view ? view.label : 'Past cycles'}</h2>
          {view && <button className="btn btn-sm btn-ghost" onClick={() => setView(null)}>All cycles</button>}
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        <div className="modal-body stack">
          {!view ? (
            !cyc.saved.length ? <div className="empty"><strong>No saved cycles yet.</strong></div> : (
              <table className="sc-table jc-cycles">
                <thead><tr><th>Cycle</th><th>Period</th><th>Ready</th><th>Records</th><th>Points</th><th aria-label="Actions" /></tr></thead>
                <tbody>{cyc.saved.map((x) => (
                  <tr key={x.id}>
                    <td><button className="rowlink" onClick={() => openCycle(x.id)}><b>{x.label}</b></button></td>
                    <td className="faint">{x.started_at ? `${day(x.started_at)} – ` : 'Until '}{day(x.closed_at)}</td>
                    <td className="num">{x.summary.ready} / {x.summary.applicable}</td>
                    <td className="num">{x.summary.claims}{x.summary.planned ? ` + ${x.summary.planned} planned` : ''}</td>
                    <td className="num"><b>{pts(x.summary.points)}</b> / 400</td>
                    <td className="act"><span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <button className="btn btn-sm" onClick={() => openCycle(x.id)}>Open</button>
                      <button className="btn btn-sm" onClick={() => onExport('xlsx', x.id)} disabled={!!busy}>Excel</button>
                      <button className="btn btn-sm" onClick={() => onExport('docx', x.id)} disabled={!!busy}>Word</button>
                      <button className="btn btn-sm" onClick={() => onExport('pdf', x.id)} disabled={!!busy}>PDF</button>
                      {confirm === x.id ? <><button className="btn btn-sm btn-danger" onClick={() => remove(x.id)}>Delete it</button><button className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>Keep</button></>
                        : <button className="icon-btn sm" aria-label={`Delete the saved cycle “${x.label}”`} onClick={() => setConfirm(x.id)}><Icon name="trash" /></button>}
                    </span></td>
                  </tr>
                ))}</tbody>
              </table>
            )
          ) : (
            <>
              <div className="between wrap" style={{ gap: 8 }}>
                <span className="faint">{view.started_at ? `${day(view.started_at)} – ` : 'Saved '}{day(view.closed_at)} · {view.summary.ready} of {view.summary.applicable} ready · {view.summary.docs_done} of {view.summary.docs_total} documents · {pts(view.summary.points)} estimated points · read-only</span>
                <span className="row" style={{ gap: 6 }}>
                  <button className="btn btn-sm" onClick={() => onExport('xlsx', view.id)} disabled={!!busy}><Icon name="download" />Excel</button>
                  <button className="btn btn-sm" onClick={() => onExport('docx', view.id)} disabled={!!busy}><Icon name="download" />Word</button>
                  <button className="btn btn-sm" onClick={() => onExport('pdf', view.id)} disabled={!!busy}><Icon name="download" />PDF</button>
                </span>
              </div>
              <div className="jc-scroll"><SnapshotTable v={view} /></div>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}

/** A saved cycle as it stood: read-only, same columns as the tracker. */
function SnapshotTable({ v }: { v: SavedCycle }) {
  const inds = new Map(v.full.kras.flatMap((k) => k.criteria.flatMap((cr) => cr.indicators.map((i) => [i.code, i] as const))));
  return (
    <table className="sc-table sc-one jc-one jc-snap">
      <colgroup><col style={{ width: 40 }} /><col style={{ width: 70 }} /><col /><col style={{ width: "22%" }} /><col style={{ width: 92 }} /><col style={{ width: '26%' }} /></colgroup>
      <thead><tr><th aria-label="Done" /><th>Code</th><th>Requirement</th><th>Records claimed</th><th>Estimate</th><th>Documents</th></tr></thead>
      {v.simple.kras.map((k) => (
        <tbody key={k.code}>
          <tr className="sc-kra-row"><td colSpan={6}><div className="panel-head"><span className="jc-head"><span className="code">KRA {k.code}</span><h2>{k.title}</h2>
            <span className="jc-score"><b>{pts(v.full.kras.find((x) => x.code === k.code)?.estimated || 0)}</b> / {k.max} pts</span></span></div></td></tr>
          {k.criteria.flatMap((cr) => cr.items).map((i) => {
            const ind = inds.get(i.code);
            return (
              <tr key={i.code} className={i.na ? 'na' : i.done ? 'done' : ''}>
                <td className="c">{i.na ? '—' : i.done ? '☑' : '☐'}</td>
                <td className="code">{short(i.code)}</td>
                <td><span className="sc-title">{i.title}</span>{i.note && <span className="faint" style={{ display: 'block', fontSize: 12.5 }}>{i.note}</span>}</td>
                <td>{i.code === 'I.A.1' || i.code === 'I.A.2' ? (v.full.ratings?.rows || []).map((r) => { const n = i.code === 'I.A.1' ? r.set_rating : r.sef_rating; return n == null ? null : <span key={`r${r.id}`} style={{ display: 'block', fontSize: 13 }}>AY {r.academic_year} {SEM[r.semester]}: {pts(n)}</span>; }) : null}{ind?.claims.map((cl) => <span key={cl.claim_id} style={{ display: 'block', fontSize: 13 }}>{cl.title}{(cl.share ?? 100) !== 100 ? ` (my share ${pts(cl.share as number)}%)` : ''}{cl.status === 'planned' ? ' (planned)' : ''}</span>)}</td>
                <td className="num">{ind?.estimated ? pts(ind.estimated) : ''}</td>
                <td>{i.na ? <span className="sc-na-label">Not applicable</span> : <span className="sc-docs">{i.docs.map((d) => <span key={d.index} className={`sc-doc ${d.done ? 'on' : ''}`} title={d.label}>{d.done ? '☑' : '☐'} {d.short}</span>)}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

const SEM: Record<number, string> = { 1: '1st Semester', 2: '2nd Semester', 3: '3rd Term' };
/** KRA I, Criterion A: the student (SET) and supervisor (SEF) rating of each semester; their averages give the points. */
function RatingsTable({ r, period, onCall }: { r: Ratings; period: string; onCall: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const { toast } = useApp();
  const last = r.rows[r.rows.length - 1];
  const y0 = Number(/\d{4}/.exec(period)?.[0] ?? 2023);
  // The next semester after the last one entered; an empty table starts with the first year in the cycle's name.
  const next = last ? (last.semester === 1 ? { ay: last.academic_year, sem: 2 } : { ay: last.academic_year.replace(/\d{4}/g, (y) => String(Number(y) + 1)), sem: 1 }) : { ay: `${y0}-${y0 + 1}`, sem: 1 };
  const key = `${next.ay}/${next.sem}`;
  const cell = (row: Rating, k: 'set_rating' | 'sef_rating', name: string) => (
    <input className="input select-sm" inputMode="decimal" key={`${row.id}-${k}-${row[k]}`} defaultValue={row[k] ?? ''} placeholder="—" aria-label={`${name}, AY ${row.academic_year} ${SEM[row.semester]}`}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={(e) => { const el = e.currentTarget; const v = el.value.trim(); if (v === String(row[k] ?? '')) return;
        api.put('/portfolio/jc/ratings', { academic_year: row.academic_year, semester: row.semester, [k]: v }).then(() => dataChanged()).catch((x) => { el.value = String(row[k] ?? ''); toast((x as Error).message, 'error'); }); }} />
  );
  return (
    <form className="jc-ratings" aria-label="Ratings per semester" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      const ay = String(f.get('ay')).trim().replace(/\s*[–—-]\s*/, '-');
      if (r.rows.some((x) => x.academic_year === ay && String(x.semester) === f.get('sem'))) { toast('That semester is already in the table. Change its ratings there.', 'error'); return; }
      const form = e.currentTarget;
      api.put('/portfolio/jc/ratings', { academic_year: ay, semester: f.get('sem'), set_rating: f.get('set'), sef_rating: f.get('sef') })
        .then(() => { form.reset(); toast('Semester added', 'ok'); dataChanged(); }).catch((x) => toast((x as Error).message, 'error'));
    }}>
      <table>
        <caption>Ratings per semester <span className="faint">on the 100-point scale</span></caption>
        <colgroup><col style={{ width: 150 }} /><col style={{ width: 170 }} /><col style={{ width: 150 }} /><col style={{ width: 150 }} /><col style={{ width: 130 }} /></colgroup>
        <thead><tr><th>Academic year</th><th>Semester</th><th>Student (SET)</th><th>Supervisor (SEF)</th><th aria-label="Actions" /></tr></thead>
        <tbody>
          {r.rows.map((row) => (
            <tr key={row.id}><td>{row.academic_year}</td><td>{SEM[row.semester]}</td><td>{cell(row, 'set_rating', 'Student rating')}</td><td>{cell(row, 'sef_rating', 'Supervisor rating')}</td>
              <td><button type="button" className="icon-btn sm" aria-label={`Remove AY ${row.academic_year} ${SEM[row.semester]}`} onClick={() => onCall(() => api.del(`/portfolio/jc/ratings/${row.id}`), 'Semester removed')}><Icon name="close" /></button></td></tr>
          ))}
          <tr key={key} className="add">
            <td><input name="ay" className="input select-sm" defaultValue={next.ay} aria-label="Academic year" maxLength={12} required /></td>
            <td><select name="sem" className="select select-sm" defaultValue={next.sem} aria-label="Semester">{[1, 2, 3].map((n) => <option key={n} value={n}>{SEM[n]}</option>)}</select></td>
            <td><input name="set" className="input select-sm" inputMode="decimal" placeholder="e.g. 92.5" aria-label="New student rating" /></td>
            <td><input name="sef" className="input select-sm" inputMode="decimal" placeholder="e.g. 95" aria-label="New supervisor rating" /></td>
            <td><button className="btn btn-sm"><Icon name="plus" />Add</button></td>
          </tr>
        </tbody>
        {r.rows.length > 0 && <tfoot><tr><th colSpan={2}>Average</th>
          <td><b>{r.set_average == null ? '—' : pts(r.set_average)}</b>{r.set_average != null && <span className="faint"> = {pts(Math.round(r.set_average * 36) / 100)} of 36 pts</span>}</td>
          <td><b>{r.sef_average == null ? '—' : pts(r.sef_average)}</b>{r.sef_average != null && <span className="faint"> = {pts(Math.round(r.sef_average * 24) / 100)} of 24 pts</span>}</td><td /></tr></tfoot>}
      </table>
      <label className="jc-divide"><span>Divide the total by</span>
        <select className="select select-sm" value={r.divide_by ?? ''} onChange={(e) => { const v = e.target.value; void onCall(() => api.put('/portfolio/jc/ratings/divisor', { divide_by: v ? Number(v) : null }), 'Average updated'); }}>
          <option value="">the semesters with ratings</option><option value="6">6 semesters</option><option value="9">9 terms (trimestral)</option>
        </select>
        <span className="faint">The circular averages all 6 semesters (9 terms if trimestral). Newly appointed faculty are always divided by 6. Only semesters on approved study, sabbatical or maternity leave are left out.</span>
      </label>
    </form>
  );
}

function recount(x: Simple): Simple {
  const all = x.kras.flatMap((k) => k.criteria.flatMap((cr) => cr.items));
  const items = all.filter((i) => !i.na);
  return { ...x, counts: { total: items.length, na: all.length - items.length, done: items.filter((i) => i.done).length, docs_total: items.reduce((n, i) => n + i.docs.length, 0), docs_done: items.reduce((n, i) => n + i.docs.filter((d) => d.done).length, 0) } };
}

/**
 * A document checkbox. Click: secured ⇄ not yet. Right-click (or the keys P, N, M, Delete while focused): pending,
 * not applicable, missing, or clear.
 */
function DocBox({ status, label, onSet }: { status: DocStatus; label: string; onSet: (s: DocStatus) => void }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [menu]);
  const name = status === 'unset' ? 'not checked' : DOC_LABEL[status].toLowerCase();
  return (
    <span className="jc-boxwrap" ref={ref}>
      <button type="button" role="checkbox" aria-checked={status === 'secured' ? true : status === 'pending' ? 'mixed' : false}
        className={`jc-box ${status}`} aria-label={`${label}: ${name}`} title={`${label}\n${name} — click to ${status === 'secured' ? 'clear' : 'mark secured'}; right-click for pending, missing or N/A`}
        onClick={() => onSet(status === 'secured' ? 'unset' : 'secured')}
        onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}
        onKeyDown={(e) => {
          const k = e.key.toLowerCase();
          const map: Record<string, DocStatus> = { p: 'pending', n: 'na', m: 'missing', s: 'secured', delete: 'unset', backspace: 'unset' };
          if (map[k]) { e.preventDefault(); onSet(map[k]); }
          else if (k === 'contextmenu' || (e.shiftKey && k === 'f10')) { e.preventDefault(); setMenu(true); }
        }}>
        {status === 'secured' ? <Icon name="check" size={14} /> : status === 'na' ? '—' : status === 'pending' ? '…' : status === 'missing' ? '✕' : ''}
      </button>
      {menu && (
        <span className="jc-boxmenu" role="menu">
          {([['secured', 'Secured'], ['pending', 'Pending'], ['missing', 'Missing'], ['na', 'Not applicable'], ['unset', 'Clear']] as [DocStatus, string][]).map(([k, l]) => (
            <button key={k} role="menuitemradio" aria-checked={status === k} onClick={() => { onSet(k); setMenu(false); }}>{l}</button>
          ))}
        </span>
      )}
    </span>
  );
}

/** Under a requirement: its required documents, the records claimed under it with their document statuses and points, suggestions, and a claim without a record. */
function ClaimsDetail({ ind, rated, onCall, onDoc, openRecord }: { ind: Indicator; rated?: number | null; onCall: (fn: () => Promise<unknown>, ok?: string) => Promise<void>; onDoc: (c: Claim, d: Doc, s: DocStatus) => void; openRecord: (type: string, id: number) => void }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState(''); const [qty, setQty] = useState(''); const [planned, setPlanned] = useState(false);
  const has = ind.claims.length > 0;
  const qtyLabel = ind.unit === 'hour' ? 'Hours' : ind.unit === 'year' ? 'Years' : ind.unit === 'rating' ? 'Rating' : 'Count';
  return (
    <div className="jc-claims">
      {rated != null && <div className="faint" style={{ fontSize: 13 }}>Points come from the ratings per semester above (average {pts(rated)}). Records claimed here only track their documents.</div>}
      <div className="jc-req-wrap"><span className="label">Required documents</span><ol className="jc-req">{ind.evidence.map((e) => <li key={e}>{e}</li>)}</ol></div>
      {has ? (
        <div className="jc-scroll">
          <table className="jc-matrix">
            <thead>
              <tr>
                <th className="rec">Record claimed</th>
                {ind.unit !== 'each' && <th className="q">{qtyLabel}</th>}
                {ind.shared && <th className="q" title="Your percentage in the Certificate of Contribution; 100 when you are the only author">My share %</th>}
                {ind.evidence_short.map((h, i) => <th key={i} className="doc" title={ind.evidence[i]}>{h}</th>)}
                <th className="q">Pts</th><th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {ind.claims.map((cl) => {
                const done = cl.docs.filter((d) => d.status === 'secured' || d.status === 'na').length;
                return (
                  <tr key={cl.claim_id} className={cl.status}>
                    <td className="rec">
                      {cl.id && !cl.missing ? <button className="jc-reclink" onClick={() => openRecord(cl.type, cl.id as number)}>{cl.title}</button> : <span>{cl.title}</span>}
                      <span className="meta">{[cl.date, cl.status === 'planned' ? 'planned goal' : null, cl.missing ? 'record deleted' : null, cl.evidence ? `${cl.evidence} file${cl.evidence === 1 ? '' : 's'}` : null, `${done}/${cl.docs.length} documents`].filter(Boolean).join(' · ')}</span>
                      {ind.shared && cl.several_authors && (cl.share ?? 100) === 100 && <span className="meta jc-coauth">Has co-authors: enter your share</span>}
                      {cl.note && <span className="meta note">{cl.note}</span>}
                    </td>
                    {ind.unit !== 'each' && (
                      <td className="q"><input className="input select-sm" inputMode="decimal" defaultValue={cl.quantity} aria-label={`${qtyLabel} for ${cl.title}`}
                        onBlur={(e) => { const v = Number(e.target.value); if (v && v !== cl.quantity) void onCall(() => api.put(`/portfolio/jc/claims/${cl.claim_id}`, { quantity: v })); }} /></td>
                    )}
                    {ind.shared && (
                      <td className="q"><input className="input select-sm" inputMode="decimal" key={cl.share} defaultValue={cl.share ?? 100} aria-label={`My share in percent for ${cl.title}`}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        onBlur={(e) => { const el = e.currentTarget; const v = el.value.trim(); if (Number(v) === (cl.share ?? 100) && v) return; el.value = String(cl.share ?? 100); if (v) void onCall(() => api.put(`/portfolio/jc/claims/${cl.claim_id}`, { share: v })); }} /></td>
                    )}
                    {cl.docs.map((d) => <td key={d.index} className="doc"><DocBox status={d.status} label={`${d.label} — ${cl.title}`} onSet={(st) => onDoc(cl, d, st)} /></td>)}
                    <td className="q">{cl.status === 'planned' ? <span className="faint">+{pts(ptsOf(ind, cl.quantity, cl.share))}</span> : pts(ptsOf(ind, cl.quantity, cl.share))}</td>
                    <td className="act">
                      <button className="btn btn-sm btn-ghost" onClick={() => onCall(() => api.put(`/portfolio/jc/claims/${cl.claim_id}`, { status: cl.status === 'planned' ? 'claimed' : 'planned' }), cl.status === 'planned' ? 'Marked as earned' : 'Moved to planned goals')}>{cl.status === 'planned' ? 'Earned' : 'Planned'}</button>
                      <button className="icon-btn sm" aria-label={`Remove the claim “${cl.title}”`} onClick={() => onCall(() => api.del(`/portfolio/jc/claims/${cl.claim_id}`), 'Claim removed')}><Icon name="close" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="faint" style={{ fontSize: 13 }}>No records claimed under this requirement yet.</div>}
      {ind.suggestions.length > 0 && (
        <div className="jc-sugg">
          <span className="faint">From your portfolio:</span>
          {ind.suggestions.map((sg) => (
            <button key={`${sg.type}-${sg.id}`} className="chip" onClick={() => onCall(() => api.post('/portfolio/jc/claims', { indicator: ind.code, type: sg.type, id: sg.id, quantity: sg.quantity }), `Claimed “${sg.title}”`)} title={sg.note || undefined}>
              <Icon name="plus" />{sg.title}{sg.date ? ` · ${sg.date.slice(0, 4)}` : ''}
            </button>
          ))}
          {ind.suggestions.length > 1 && <button className="btn btn-sm" onClick={async () => { for (const sg of ind.suggestions) await api.post('/portfolio/jc/claims', { indicator: ind.code, type: sg.type, id: sg.id, quantity: sg.quantity }).catch(() => {}); await onCall(async () => {}, `Claimed ${ind.suggestions.length} records`); }}>Claim all {ind.suggestions.length}</button>}
        </div>
      )}
      {adding ? (
        <form className="jc-add" onSubmit={(e) => { e.preventDefault(); void onCall(() => api.post('/portfolio/jc/claims', { indicator: ind.code, type: 'note', note, quantity: qty || 1, status: planned ? 'planned' : 'claimed' }), 'Claim added').then(() => { setAdding(false); setNote(''); setQty(''); setPlanned(false); }); }}>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={ind.unit === 'rating' ? 'e.g. SET ratings AY 2023–2026 (average)' : 'What you are claiming (without a portfolio record)'} aria-label="What you are claiming" maxLength={500} required autoFocus />
          {ind.unit !== 'each' && <input className="input select-sm" style={{ width: 120 }} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} placeholder={qtyLabel} aria-label={qtyLabel} />}
          <label className="checkline"><input type="checkbox" className="check" checked={planned} onChange={(e) => setPlanned(e.target.checked)} />Planned goal</label>
          <button className="btn btn-primary btn-sm" disabled={!note.trim()}>Add claim</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      ) : (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-sm" onClick={() => setAdding(true)}><Icon name="plus" />Claim without a record</button>
          <span className="faint" style={{ fontSize: 12.5 }}>To claim a portfolio record, add it to the Professional Portfolio — it then appears under “From your portfolio”.</span>
        </div>
      )}
    </div>
  );
}

function ImportDialog({ plan, setPlan, onDone }: { plan: ImportPlan; setPlan: (p: ImportPlan | null) => void; onDone: () => void }) {
  const { toast } = useApp();
  const [saving, setSaving] = useState(false);
  const rows = useMemo(() => plan.sheets.flatMap((s) => s.rows), [plan]);
  const chosen = rows.filter((r) => r.keep);
  const set = (key: string, keep: boolean) => setPlan({ ...plan, sheets: plan.sheets.map((s) => ({ ...s, rows: s.rows.map((r) => (r.key === key ? { ...r, keep } : r)) })) });
  async function commit() {
    setSaving(true);
    try {
      const r = await api.post<{ created: number; reused: number; claimed: number; problems: { title?: string; error: string }[] }>('/portfolio/jc/import', { rows: chosen });
      toast(`Imported: ${r.created} new record${r.created === 1 ? '' : 's'}, ${r.reused} already in your portfolio, ${r.claimed} claim${r.claimed === 1 ? '' : 's'}${r.problems.length ? ` — ${r.problems.length} not imported (${r.problems[0].title || ''}: ${r.problems[0].error})` : ''}`, r.problems.length ? 'error' : 'ok');
      onDone();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setSaving(false); }
  }
  return (
    <Overlay onClose={() => setPlan(null)} label="Import credentials tracker">
      <div className="modal modal-wide jc-import">
        <header className="modal-head"><h2>Import credentials tracker</h2><button className="icon-btn" aria-label="Close" onClick={() => setPlan(null)}><Icon name="close" /></button></header>
        <div className="modal-body stack">
          <p className="muted" style={{ margin: 0 }}>Each row becomes a portfolio record (or reuses one with the same title), claimed under its DBM-CHED indicator with the document statuses from your sheet. Future and aspirational rows become planned goals. Untick anything you do not want.</p>
          {plan.sheets.filter((s) => s.rows.length).map((s) => (
            <div key={s.sheet}>
              <h3 className="jc-sheet">{s.sheet} <span className="faint">· {s.rows.length}</span></h3>
              <ul className="jc-imp-list">
                {s.rows.map((r) => (
                  <li key={r.key}>
                    <label className="checkline"><input type="checkbox" className="check" checked={!!r.keep} onChange={(e) => set(r.key, e.target.checked)} />
                      <span><b>{r.title}</b><span className="faint"> · {r.label}{r.existing_id ? ' (already in portfolio)' : ''}</span><br />
                        <span className="faint" style={{ fontSize: 12.5 }}>{r.indicator ? `${r.indicator} — ${r.indicator_title}` : r.why || 'Kept as a record; no indicator applies'}{r.planned ? ' · planned goal' : ''}{Object.keys(r.docs).length ? ` · ${Object.values(r.docs).filter((d) => d === 'secured').length} document(s) secured` : ''}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {plan.skipped.length > 0 && <p className="faint" style={{ fontSize: 12.5, margin: 0 }}>Not imported: {plan.skipped.map((s) => `${s.sheet} (${s.why})`).join('; ')}.</p>}
        </div>
        <footer className="modal-foot">
          <span className="faint">{chosen.length} of {rows.length} selected</span>
          <span className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
            <button className="btn btn-primary" data-autofocus disabled={!chosen.length || saving} onClick={commit}>{saving ? 'Importing…' : `Import ${chosen.length}`}</button>
          </span>
        </footer>
      </div>
    </Overlay>
  );
}
