// System Check: looks over the whole installation (database, storage, backups, search, this window) and says, in
// plain words, what is wrong and what to do; offered repairs are one click and safe at any time.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { desktop } from '../lib/desktop';
import { fmtDateTime } from '../lib/format';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';

type Status = 'ok' | 'warn' | 'fail' | 'info';
interface Check { id: string; area: string; title: string; status: Status; detail: string; fix?: { action: string; label: string }; local?: () => void | Promise<void> }
interface Report { at: string; version: string; took_ms: number; status: Status; counts: Record<Status, number>; checks: Check[] }

const pl = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const STASH = 'synchronia-moodboard-unsaved';

const LAMP: Record<Status, string> = { ok: 'OK', warn: 'CHECK', fail: 'PROBLEM', info: 'NOTE' };
const ORDER: Status[] = ['fail', 'warn', 'info', 'ok'];

/** Checks only this window can make: unsaved moodboard changes kept on this computer, sounds, local storage, Capture. */
async function windowChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (id: string, title: string, status: Status, detail: string, extra: Partial<Check> = {}) => out.push({ area: 'This window', id, title, status, detail, ...extra });
  try {
    const k = '__synchronia_check'; localStorage.setItem(k, '1'); localStorage.removeItem(k);
    add('storage', 'Window storage', 'ok', 'Settings and unsaved typing can be kept on this computer.');
  } catch { add('storage', 'Window storage', 'warn', 'This window cannot keep anything on this computer, so typing that is not saved yet would be lost if the app closed.'); }
  try {
    const s = JSON.parse(localStorage.getItem(STASH) || '{}') as Record<string, { board: number }>;
    const boards = [...new Set(Object.values(s).map((e) => e.board))];
    // Changes kept for a board that was deleted since can never be saved: offer to let them go instead.
    let live: number[] | null = null;
    if (boards.length) { try { live = (await api.get<{ id: number }[]>('/moodboards')).map((b) => b.id); } catch { live = null; } }
    const gone = live ? boards.filter((b) => !live!.includes(b)) : [];
    const open = boards.filter((b) => !gone.includes(b));
    const n = Object.keys(s).length;
    if (open.length) add('unsaved', 'Unsaved moodboard changes', 'warn', `${pl(n, 'change')} on ${pl(boards.length, 'board')} ${n === 1 ? 'is' : 'are'} kept on this computer but not yet in the database. Opening the board saves ${n === 1 ? 'it' : 'them'}.`, { fix: { action: `open:${open[0]}`, label: open.length > 1 ? 'Open the first board' : 'Open the board' } });
    else if (gone.length) add('unsaved', 'Unsaved moodboard changes', 'info', `${pl(n, 'change')} kept on this computer belong to a board that has since been deleted, so ${n === 1 ? 'it' : 'they'} cannot be saved.`, { fix: { action: 'discard-unsaved', label: 'Let them go' } });
    else add('unsaved', 'Unsaved moodboard changes', 'ok', 'None; every change is in the database.');
  } catch { add('unsaved', 'Unsaved moodboard changes', 'info', 'Could not be read.'); }
  try {
    const names = ['battle-loop.flac', 'warning.flac', 'focus-loop.opus'];
    const gone = (await Promise.all(names.map(async (n) => ((await fetch(`/sounds/${n}`, { method: 'HEAD' })).ok ? null : n)))).filter(Boolean);
    add('sounds', 'Timer and alarm sounds', gone.length ? 'fail' : 'ok', gone.length ? `Missing: ${gone.join(', ')}. Reinstalling SYNCHRONIA puts them back.` : 'The alarm, warning and countdown music files are in place.');
  } catch { add('sounds', 'Timer and alarm sounds', 'fail', 'The sound files could not be reached.'); }
  try {
    const AC = window.AudioContext; const a = new AC(); const st = a.state; void a.close();
    add('audio', 'Sound output', 'ok', st === 'running' ? 'Sound can play.' : 'Ready; sound starts after your first click or key press.');
  } catch { add('audio', 'Sound output', 'warn', 'This computer reports no sound output. Check that a speaker or headphones are connected.'); }
  add('capture', 'Screenshot capture', desktop?.capture ? 'ok' : 'info', desktop?.capture ? 'Capture (Ctrl+Shift+S) can copy an area of the screen.' : 'Available in the SYNCHRONIA desktop app.');
  return out;
}

export function SystemCheckPage() {
  const { toast } = useApp();
  const navigate = useNavigate();
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<string | null>('run');
  const [error, setError] = useState<string | null>(null);

  const merge = useCallback(async (r: Report) => {
    const local = await windowChecks();
    const checks = [...r.checks, ...local];
    const counts = { ok: 0, warn: 0, fail: 0, info: 0 } as Record<Status, number>; for (const c of checks) counts[c.status]++;
    setReport({ ...r, checks, counts, status: counts.fail ? 'fail' : counts.warn ? 'warn' : 'ok' });
  }, []);
  const run = useCallback(async () => {
    setBusy('run'); setError(null);
    try { await merge(await api.get<Report>('/system/check')); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }, [merge]);
  useEffect(() => { void run(); }, [run]);

  async function fix(c: Check) {
    if (!c.fix) return;
    if (c.fix.action.startsWith('open:')) { navigate(`/moodboard/${c.fix.action.slice(5)}`); return; }
    if (c.fix.action === 'discard-unsaved') {
      try { localStorage.removeItem(STASH); } catch { /* storage blocked */ }
      toast('The changes for the deleted board were let go.', 'ok'); void run(); return;
    }
    setBusy(c.id);
    try {
      const r = await api.post<{ done: string; partial?: boolean; check: Report }>('/system/check/fix', { action: c.fix.action });
      toast(r.done, r.partial ? 'info' : 'ok'); await merge(r.check);
    } catch (e) { toast(`Not repaired: ${(e as Error).message}`, 'error'); }
    finally { setBusy(null); }
  }

  const areas = report ? [...new Set(report.checks.map((c) => c.area))] : [];
  const problems = report ? report.counts.fail + report.counts.warn : 0;
  return (
    <div className="page syscheck">
      <div className="page-head">
        <div>
          <div className="crumb"><span className="bar" /><span className="label">System · System Check</span></div>
          <h1 className="display">System Check</h1>
          <p className="sub">Looks over the database, storage, backups, search and this window for anything wrong, and tells you what to do. Nothing is changed unless you choose a repair.</p>
        </div>
        <div className="actions">
          <button className="btn btn-primary" onClick={() => void run()} disabled={!!busy}><Icon name="history" />{busy === 'run' ? 'Checking…' : 'Check again'}</button>
        </div>
      </div>

      {error && <p className="alert" role="alert">The check could not run: {error}</p>}
      {report && (
        <section className={`sc-summary s-${report.status}`} aria-live="polite">
          <span className="sc-lamp big" aria-hidden />
          <div>
            <strong>{report.status === 'ok' ? 'All systems nominal' : report.status === 'warn' ? `${problems} thing${problems > 1 ? 's' : ''} to look at` : `${report.counts.fail} problem${report.counts.fail > 1 ? 's' : ''} found`}</strong>
            <span className="faint">{report.checks.length} checks · {report.counts.ok} fine{report.counts.warn ? ` · ${report.counts.warn} to look at` : ''}{report.counts.fail ? ` · ${report.counts.fail} problem${report.counts.fail > 1 ? 's' : ''}` : ''} · checked {fmtDateTime(report.at)} · SYNCHRONIA {report.version}</span>
          </div>
        </section>
      )}
      {!report && busy && <div className="faint">Checking…</div>}

      <div className="sc-areas">
        {areas.map((a) => {
          const cs = report!.checks.filter((c) => c.area === a).sort((x, y) => ORDER.indexOf(x.status) - ORDER.indexOf(y.status));
          const worst = cs[0]?.status || 'ok';
          return (
            <section key={a} className="panel">
              <header className="panel-head"><span className={`sc-lamp s-${worst}`} aria-hidden /><h2>{a}</h2><span className="faint num">{cs.filter((c) => c.status === 'ok').length}/{cs.length}</span></header>
              <ul className="sc-list">
                {cs.map((c) => (
                  <li key={c.id} className={`sc-row s-${c.status}`}>
                    <span className={`sc-tag s-${c.status}`}>{LAMP[c.status]}</span>
                    <div className="sc-text"><strong>{c.title}</strong><span>{c.detail}</span></div>
                    {c.fix && <button className="btn btn-sm" onClick={() => void fix(c)} disabled={!!busy}>{busy === c.id ? 'Working…' : c.fix.label}</button>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {report && <p className="faint sc-foot">Backups, restore and the copy folder are in <Link to="/settings?tab=data">Settings › Backup and recovery</Link>. Nothing found here is sent anywhere.</p>}
    </div>
  );
}
