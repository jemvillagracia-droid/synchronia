import { useRef, useState } from 'react';
import { dataChanged, uploadFile } from '../../lib/api';
import { humanize } from '../../lib/format';
import { useApp } from '../../components/AppContext';
import { Icon } from '../../components/Icon';
import { Overlay } from '../../components/Overlay';

interface Row { title?: string; authors?: string; year?: string; source?: string; item_type: string; status: 'new' | 'existing' | 'repeated' | 'untitled' }
interface Result { format: string; total: number; added: number; existing: number; untitled: number; broken: number; failed: { title: string; error: string }[]; failed_count: number; rows?: Row[] }
const ACCEPT = { ext: /\.(ris|bib|bibtex|txt)$/i, refuse: 'is not a RIS or BibTeX file. In Zotero, Mendeley, EndNote, Scopus or Google Scholar, export as RIS (.ris) or BibTeX (.bib).', maxMb: 30 };
const n = (x: number) => x.toLocaleString('en-US');
const STATUS = { new: 'New', existing: 'Already here', repeated: 'Twice in the file', untitled: 'No title' };

/** References from a RIS or BibTeX file: shows what is new first, then adds it. With a project, they are linked to it too. */
export function ImportReferences({ projectId, label = 'Import RIS or BibTeX' }: { projectId?: number; label?: string }) {
  const { toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const url = (commit: boolean) => `/research/literature/import?${new URLSearchParams({ ...(commit ? { commit: '1' } : {}), ...(projectId ? { project_id: String(projectId) } : {}) })}`;
  async function read(f: File) {
    setBusy(true);
    try { setPlan(await uploadFile<Result>(url(false), f, ACCEPT)); setFile(f); }
    catch (e) { toast((e as Error).message, 'error'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  async function add() {
    if (!file) return;
    setBusy(true);
    try {
      const r = await uploadFile<Result>(url(true), file, ACCEPT);
      setPlan(null); dataChanged();
      toast(`Added ${n(r.added)} reference${r.added === 1 ? '' : 's'}${r.existing ? `; ${n(r.existing)} already here ${projectId ? 'now linked to this project' : 'left as they were'}` : ''}${r.failed_count ? `. ${n(r.failed_count)} could not be added (${r.failed[0].title.slice(0, 60)}: ${r.failed[0].error})` : ''}`, r.failed_count ? 'error' : 'ok');
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  const willDo = plan ? plan.added + (projectId ? plan.existing : 0) : 0;
  return (
    <>
      <input ref={input} type="file" accept=".ris,.bib,.bibtex,.txt" hidden aria-label="Reference file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
      <button className="btn" onClick={() => input.current?.click()} disabled={busy} title="Import a RIS or BibTeX file from Zotero, Mendeley, EndNote, Scopus or Google Scholar"><Icon name="upload" />{busy && !plan ? 'Reading…' : label}</button>
      {plan && (
        <Overlay onClose={() => setPlan(null)} label="Import references">
          <div className="modal modal-wide ref-import">
            <header className="modal-head"><span className="code">REF</span><h2>Import references</h2><button className="icon-btn" aria-label="Close" onClick={() => setPlan(null)}><Icon name="close" /></button></header>
            <div className="modal-body stack">
              <p style={{ margin: 0 }}><b>{n(plan.added)}</b> new, <b>{n(plan.existing)}</b> already in your library or repeated, from {n(plan.total)} in “{file?.name}” ({plan.format}).
                <span className="faint"> {projectId ? 'References you already have are linked to this project, not changed.' : 'References you already have are skipped, not changed.'}</span></p>
              {(plan.untitled > 0 || plan.broken > 0) && <div className="alert">{plan.untitled > 0 && `${n(plan.untitled)} without a title will be left out. `}{plan.broken > 0 && `${n(plan.broken)} could not be read and will be left out.`}</div>}
              <div className="ref-import-list"><table className="sc-table">
                <colgroup><col /><col style={{ width: '24%' }} /><col style={{ width: 64 }} /><col style={{ width: 140 }} /><col style={{ width: 130 }} /></colgroup>
                <thead><tr><th>Title</th><th>Authors</th><th>Year</th><th>Type</th><th>Status</th></tr></thead>
                <tbody>{plan.rows?.map((r, i) => (
                  <tr key={i} className={r.status === 'new' ? '' : 'na'}><td>{r.title || '—'}{r.source && <span className="faint" style={{ display: 'block', fontSize: 12.5 }}>{r.source}</span>}</td><td>{r.authors || '—'}</td><td className="num">{r.year || '—'}</td><td>{humanize(r.item_type)}</td><td>{STATUS[r.status]}</td></tr>
                ))}</tbody>
              </table></div>
              {plan.total > (plan.rows?.length || 0) && <span className="faint" style={{ fontSize: 13 }}>Showing the first {n(plan.rows?.length || 0)}.</span>}
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
                <button className="btn btn-primary" onClick={add} disabled={busy || !willDo}>{busy ? 'Adding…' : plan.added ? `Add ${n(plan.added)} reference${plan.added === 1 ? '' : 's'}` : willDo ? 'Link them to this project' : 'Nothing new to add'}</button>
              </div>
            </div>
          </div>
        </Overlay>
      )}
    </>
  );
}
