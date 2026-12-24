import { useEffect, useState } from 'react';
import { api, dataChanged } from '../lib/api';
import { copyReferences, setPreferredStyle, cleanPaste, type SourceRefs, type StyleRef } from '../lib/references';
import { useApp } from './AppContext';
import { Icon } from './Icon';

/**
 * Every reference style for one source. Each is generated from the source's details; when a style needs
 * correcting (an unusual name, a translated title, a court ruling), the corrected text is saved for that style
 * and used everywhere — the matrix, reference lists and exports — until it is cleared.
 */
export function ReferencePanel({ id, version }: { id: number; version?: string }) {
  const { toast } = useApp();
  const [d, setD] = useState<SourceRefs | null>(null);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get<SourceRefs>(`/research/literature/${id}/references`).then(setD).catch((e) => toast(`References could not be loaded: ${(e as Error).message}`, 'error'));
  useEffect(() => { void load(); }, [id, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="skeleton" style={{ height: 80 }} />;
  const preferred = d.styles.find((s) => s.key === d.style) || d.styles[0];
  const list = open ? d.styles : [preferred, ...d.styles.filter((s) => s.saved && s.key !== preferred.key)];
  const savedCount = d.styles.filter((s) => s.saved).length;

  async function save(st: StyleRef, value: string) {
    setBusy(true);
    try {
      await api.put(`/research/literature/${id}/references`, { style: st.key, text: value });
      toast(value.trim() ? `${st.label} reference saved` : `Back to the generated ${st.label} reference`, 'ok');
      setEdit(null); await load(); dataChanged();
    } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'error'); }
    finally { setBusy(false); }
  }
  const copy = (st: StyleRef) => copyReferences([{ html: st.saved ? undefined : st.html, text: st.saved || st.generated }])
    .then(() => toast(`${st.label} reference copied`, 'ok'), () => toast('Could not copy to the clipboard', 'error'));

  return (
    <section className="refpanel" aria-label="References">
      <div className="between">
        <h3 className="label" style={{ margin: 0 }}>Reference</h3>
        <button className="linkbtn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Show fewer styles' : `All ${d.styles.length} styles${savedCount ? ` · ${savedCount} saved` : ''}`}</button>
      </div>
      <ul className="refpanel-list">
        {list.map((st) => (
          <li key={st.key} className={st.key === d.style ? 'is-preferred' : ''}>
            <div className="between refpanel-head">
              <span className="refpanel-style">{st.label}{st.key === d.style && <span className="tag violet">Your style</span>}{st.saved && <span className="tag">Saved by you</span>}</span>
              <span className="row" style={{ gap: 4 }}>
                <button className="icon-btn sm" onClick={() => copy(st)} aria-label={`Copy the ${st.label} reference`} title="Copy (keeps italics when pasted into Word)"><Icon name="copy" /></button>
                <button className="icon-btn sm" onClick={() => { setEdit(st.key); setText(st.saved || st.generated); }} aria-label={`Edit the ${st.label} reference`} title="Correct and save this style"><Icon name="edit" /></button>
                {st.key !== d.style && <button className="linkbtn" onClick={() => setPreferredStyle(st.key).then(load, (e) => toast((e as Error).message, 'error'))}>Use this style</button>}
              </span>
            </div>
            {edit === st.key ? (
              <div className="stack" style={{ gap: 6 }}>
                <textarea className="textarea" value={text} maxLength={4000} rows={4} autoFocus aria-label={`${st.label} reference`}
                  onChange={(e) => setText(e.target.value)} onPaste={(e) => cleanPaste(e, { oneLine: true })}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEdit(null); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(st, text); } }} />
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save(st, text)}>{busy ? 'Saving…' : 'Save reference'}</button>
                  {st.saved && <button className="btn btn-sm" disabled={busy} onClick={() => save(st, '')}>Use the generated one</button>}
                  <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                </div>
                <span className="faint" style={{ fontSize: 12 }}>Italics come from the source's details; a saved reference is used as plain text, exactly as written.</span>
              </div>
            ) : (
              <p className="refpanel-text">{st.saved ? st.saved : <span dangerouslySetInnerHTML={{ __html: st.html }} />}</p>
            )}
            {st.saved && edit !== st.key && st.saved !== st.generated && <details className="refpanel-gen"><summary>Generated version</summary><p className="refpanel-text faint" dangerouslySetInnerHTML={{ __html: st.html }} /></details>}
          </li>
        ))}
      </ul>
    </section>
  );
}
