import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Overlay } from './Overlay';
import { Field } from './Field';
import { Icon } from './Icon';
import { api, ApiError, dataChanged } from '../lib/api';
import { humanize, localToday } from '../lib/format';
import { useApp } from './AppContext';
import { AutoText } from './AutoText';
import { useDirty, confirmDiscard } from '../lib/dirty';
import { useDraft, readDraft, clearDraft, draftAge, type Draft } from '../lib/drafts';

const KINDS = [
  { id: 'task', label: 'Task' },
  { id: 'activity', label: 'Activity' },
  { id: 'idea', label: 'Idea' },
  { id: 'research_note', label: 'Research Note' },
  { id: 'accomplishment', label: 'Accomplishment' },
  { id: 'moodboard', label: 'Moodboard' },
] as const;
type Kind = (typeof KINDS)[number]['id'];

const PLACEHOLDER: Record<Kind, string> = {
  task: 'e.g. Submit revised syllabus for EDUC 101',
  activity: 'e.g. Attended the department meeting on OBE',
  idea: 'e.g. Study on blended learning readiness',
  research_note: 'e.g. Survey items 4–7 need rewording after the pilot',
  accomplishment: 'e.g. Completed OBE syllabus workshop',
  moodboard: 'e.g. Use a timeline for the chapter 2 review',
};

const REPEATS = ['none', 'weekly', 'monthly', 'quarterly', 'every_semester', 'yearly'];
const TASK_MODULES = ['general', 'research', 'extension', 'development', 'portfolio', 'cv'];
const ACTIVITY_MODULES = ['general', 'research', 'extension', 'development', 'portfolio'];
const MODULE_LABEL: Record<string, string> = {
  general: 'General', teaching: 'Teaching', research: 'Research', extension: 'Extension', development: 'Faculty development',
  portfolio: 'Portfolio', cv: 'CV',
};

/** The moodboard of the place being worked on (a research project, course or syllabus), else the general board. */
export function moodboardContext(pathname: string): { type: string; id: number | null } {
  const m = /^\/(research\/projects|academic\/courses|academic\/syllabi)\/(\d+)/.exec(pathname);
  if (!m) return { type: 'general', id: null };
  return { type: { 'research/projects': 'research_projects', 'academic/courses': 'courses', 'academic/syllabi': 'syllabi' }[m[1]]!, id: Number(m[2]) };
}

export function QuickCapture({ onClose }: { onClose: () => void }) {
  const { toast } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const ctx = moodboardContext(location.pathname);
  // Text left unsaved by a crash or forced quit comes back on its own.
  const [restored, setRestored] = useState<Draft<{ kind: Kind; title: string; body: string; due: string; priority: string; module: string }> | null>(null);
  const [kind, setKind] = useState<Kind>('task');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [due, setDue] = useState('');
  const [eventDate, setEventDate] = useState(localToday());
  const [priority, setPriority] = useState('normal');
  const [module, setModule] = useState('general');
  const [isDeadline, setIsDeadline] = useState(false);
  const [repeats, setRepeats] = useState('none');
  const [keepOpen, setKeepOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const isTask = kind === 'task';
  // Typed text is never lost by Escape, the scrim or the Close button: closing asks first.
  const dirty = !!(title.trim() || body.trim());
  useDirty('gestalt-insight', dirty);
  const started = useRef(false); started.current = !!(title || body);
  // Text left unsaved by a crash or forced quit comes back on its own (unless typing has already started).
  useEffect(() => {
    void readDraft<{ kind: Kind; title: string; body: string; due: string; priority: string; module: string }>('gestalt').then((d) => {
      if (!d || started.current) return;
      const v = d.data;
      setKind(v.kind || 'task'); setTitle(v.title || ''); setBody(v.body || ''); setDue(v.due || ''); setPriority(v.priority || 'normal'); setModule(v.module || 'general'); setRestored(d);
    });
  }, []);
  useDraft('gestalt', dirty, () => ({ label: 'Gestalt', data: { kind, title, body, due, priority, module } }), [kind, title, body, due, priority, module]);
  const close = () => { if (dirty && !confirmDiscard()) return; clearDraft('gestalt'); onClose(); };
  const again = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.gi [data-autofocus]')?.focus());

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setErrors({}); setFormError('');
    try {
      if (kind === 'moodboard') {
        if (!title.trim() && !body.trim()) { setErrors({ title: 'Write the idea' }); return; }
        const b = await api.get<{ board: { id: number; title: string }; items: { x: number; y: number; h: number }[] }>(`/moodboards/for?type=${ctx.type}${ctx.id ? `&id=${ctx.id}` : ''}`);
        // A new row under everything already on the board, so the card never lands on top of another one.
        const left = b.items.length ? Math.min(...b.items.map((i) => i.x)) : 0;
        const bottom = b.items.length ? Math.max(...b.items.map((i) => i.y + (i.h || 0))) + 40 : 0;
        await api.post(`/moodboards/${b.board.id}/items`, { kind: 'note', text: [title.trim(), body.trim()].filter(Boolean).join('\n\n'), x: left, y: bottom, w: 240, h: 170, color: 'violet' });
        dataChanged();
        clearDraft('gestalt');
        toast(`Pinned to the moodboard “${b.board.title}”`, 'ok', [{ label: 'Open', run: () => navigate(`/moodboard/${b.board.id}`) }]);
        if (keepOpen) { setTitle(''); setBody(''); again(); } else onClose();
        return;
      }
      await api.post('/capture', isTask
        ? { kind, title, body, due_date: due || null, priority, module, is_deadline: isDeadline, repeats }
        : { kind, title, body, event_date: eventDate || null, module: module === 'cv' ? 'general' : module });
      dataChanged();
      clearDraft('gestalt');
      toast(`${KINDS.find((k) => k.id === kind)!.label} saved`, 'ok');
      if (keepOpen) { setTitle(''); setBody(''); setDue(''); setIsDeadline(false); setRepeats('none'); again(); }
      else onClose();
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.details || {}); if (!err.details) setFormError(err.message); }
      else setFormError('Could not reach SYNCHRONIA. Your entry was not saved.');
    } finally { setBusy(false); }
  }

  return (
    <Overlay onClose={close} label="Gestalt">
      <form className="modal gi" onSubmit={submit}>
        <div className="modal-head">
          <Icon name="bolt" size={18} />
          <h2>Gestalt</h2>
          <button type="button" className="icon-btn sm" onClick={close} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="modal-body">
          <div className="seg" role="group" aria-label="What kind of note?">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id}
                onClick={() => { setKind(k.id); if (k.id !== 'task' && module === 'cv') setModule('general'); }}>{k.label}</button>
            ))}
          </div>
          {restored && dirty && <div className="gi-restored" role="status">Your unsaved text from {draftAge(restored.at)} is back.</div>}
          {formError && <div className="alert">{formError}</div>}
          <Field label="Title" required error={errors.title}>
            <AutoText data-autofocus value={title} maxLength={500} onChange={setTitle}
              placeholder={PLACEHOLDER[kind]} />
          </Field>
          <Field label={isTask ? 'Notes' : 'Details'} error={errors.notes || errors.body}>
            <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
          </Field>
          {kind === 'moodboard' ? <div className="alert info">Pinned as a card on the moodboard of {ctx.type === 'general' ? 'general ideas' : 'the page you are working on'}. Arrange, colour and add pictures on the board itself.</div> : (
          <div className="form-grid">
            {isTask ? (
              <>
                <Field label="Due date" error={errors.due_date}>
                  <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
                </Field>
                <Field label="Priority" error={errors.priority}>
                  <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
                    {['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                  </select>
                </Field>
              </>
            ) : (
              <Field label="Event date" hint="When it happened — kept separate from when it was recorded." error={errors.event_date}>
                <input type="date" className="input" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              </Field>
            )}
            <Field label="Area" error={errors.module}>
              <select className="select" value={module} onChange={(e) => setModule(e.target.value)}>
                {(isTask ? TASK_MODULES : ACTIVITY_MODULES).map((m) => <option key={m} value={m}>{MODULE_LABEL[m]}</option>)}
              </select>
            </Field>
            {isTask && (
              <Field label="Repeats">
                <select className="select" value={repeats} onChange={(e) => setRepeats(e.target.value)}>
                  {REPEATS.map((r) => <option key={r} value={r}>{r === 'none' ? 'Does not repeat' : humanize(r)}</option>)}
                </select>
              </Field>
            )}
            {isTask && (
              <label className="checkline span-2">
                <input type="checkbox" className="check" checked={isDeadline} onChange={(e) => setIsDeadline(e.target.checked)} />
                Hard deadline
              </label>
            )}
          </div>)}
          {kind === 'accomplishment' && (
            <div className="alert info">Recorded as <strong>self-reported</strong>. It will not be treated as verified until you confirm it or link supporting evidence.</div>
          )}
        </div>
        <div className="modal-foot">
          <label className="checkline">
            <input type="checkbox" className="check" checked={keepOpen} onChange={(e) => setKeepOpen(e.target.checked)} />
            Add another
          </label>
          <div className="row">
            <span className="kbd hide-mobile">Ctrl ↵</span>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </form>
    </Overlay>
  );
}
