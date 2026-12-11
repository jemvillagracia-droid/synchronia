import { flushSync } from 'react-dom';

/** The sixteen more card kinds of the moodboard (beyond notes, pictures, tables and the rest). Each is drawn here;
 *  the board handles moving, sizing, colour, copy and paste for all of them alike. */
export const EXTRA_KINDS = ['quote', 'callout', 'code', 'date', 'progress', 'rating', 'shape', 'sticker', 'frame', 'timeline', 'stat', 'cite', 'divider', 'matrix', 'palette', 'proscons'] as const;
export type ExtraKind = typeof EXTRA_KINDS[number];
export const SHAPES = ['round', 'rect', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud'] as const;
export type Shape = typeof SHAPES[number];
export const SHAPE_NAMES: Record<Shape, string> = { round: 'Rounded box', rect: 'Box', ellipse: 'Circle', diamond: 'Diamond', triangle: 'Triangle', hexagon: 'Hexagon', star: 'Star', cloud: 'Cloud' };
export const CALLOUT_ICONS = ['💡', '⚠️', '✅', '❗', '📌', 'ℹ️', '🔥', '⭐', '❓', '📝', '🎯', '🧪'];
export const STICKERS = ['⭐', '❤️', '👍', '🔥', '✅', '❌', '❓', '❗', '💡', '🎯', '📌', '🚀', '🎓', '📚', '🧪', '🧠', '📊', '🗓️', '⏰', '✏️', '🌱', '🌏', '🤝', '🎉'];

export interface XData {
  by?: string; icon?: string; lang?: string; wrap?: boolean; date?: string; time?: string; done?: boolean; value?: number | string; delta?: string;
  shape?: Shape; outline?: boolean; events?: { d: string; t: string; done?: boolean }[];
  au?: string; yr?: string; ti?: string; src?: string; doi?: string; style?: 'apa' | 'mla' | 'chicago';
  q?: string[]; ql?: string[]; ax?: string[]; colors?: string[]; pros?: string[]; cons?: string[]; l?: string[];
}
export interface XItem { id: number; kind: string; text: string | null; color: string | null; w: number; h: number; data: XData }
export interface XApi {
  /** Typing: shown at once, saved after a pause. */ later: (v: { text?: string | null; data?: XData; color?: string | null }) => void;
  /** A click: saved at once. */ patch: (v: { text?: string | null; data?: XData; color?: string | null }) => void;
  flush: () => void; select: () => void; toast: (m: string, k?: 'ok' | 'error') => void; hex: string; auto: boolean;
}

const DAY = 86400000;
const dayOf = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export function untilText(date: string, now = new Date()) {
  if (!date) return '';
  const n = Math.round((dayOf(date).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / DAY);
  if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}
/** A reference in the chosen style, as plain parts (the source is shown in italics). */
export function citeParts(d: XData): [string, string, string] {
  const au = (d.au || '').trim(); const yr = (d.yr || '').trim() || 'n.d.'; const ti = (d.ti || '').trim(); const src = (d.src || '').trim(); const doi = (d.doi || '').trim();
  const end = (s: string) => (s && !/[.?!]$/.test(s) ? `${s}.` : s);
  if (d.style === 'mla') return [`${end(au)} ${ti ? `“${end(ti)}” ` : ''}`, src, `${src ? ', ' : ''}${yr}.${doi ? ` ${doi}` : ''}`];
  if (d.style === 'chicago') return [`${end(au)} ${yr}. ${ti ? `“${end(ti)}” ` : ''}`, src, `${src ? '.' : ''}${doi ? ` ${doi}` : ''}`];
  return [`${au ? `${end(au)} ` : ''}(${yr}). ${ti ? `${end(ti)} ` : ''}`, src, `${src ? '.' : ''}${doi ? ` ${doi}` : ''}`];
}
export const citeText = (d: XData) => citeParts(d).join('').replace(/\s+/g, ' ').trim();

/** Shape outlines on a 100 × 100 grid (stretched to the card). */
const SHAPE_PATH: Record<Shape, string> = {
  round: 'M12 2H88Q98 2 98 12V88Q98 98 88 98H12Q2 98 2 88V12Q2 2 12 2Z', rect: 'M2 2H98V98H2Z', ellipse: 'M50 2A48 48 0 1 1 49.99 2Z',
  diamond: 'M50 2 98 50 50 98 2 50Z', triangle: 'M50 3 98 97H2Z', hexagon: 'M26 3H74L98 50 74 97H26L2 50Z',
  star: 'M50 3 62 37 98 38 69 59 80 95 50 74 20 95 31 59 2 38 38 37Z',
  cloud: 'M27 86C12 86 3 76 4 64 5 53 14 46 24 47 23 30 37 18 53 21 63 10 83 14 86 30 97 33 99 47 96 56 99 70 90 84 75 86Z',
};

export function ExtraCard({ it, x }: { it: XItem; x: XApi }) {
  const d = it.data || {};
  const field = (cls: string, v: string | undefined, ph: string, label: string, put: (s: string) => XData | { text: string }, auto = false) => (
    <input className={cls} defaultValue={v || ''} placeholder={ph} aria-label={label} autoFocus={auto && x.auto}
      onFocus={x.select} onChange={(e) => { const p = put(e.target.value); x.later('text' in p ? p as { text: string } : { data: { ...d, ...(p as XData) } }); }} onBlur={x.flush} />
  );
  const area = (cls: string, ph: string, label: string, extra?: Partial<React.TextareaHTMLAttributes<HTMLTextAreaElement>>) => (
    <textarea className={cls} defaultValue={it.text || ''} placeholder={ph} aria-label={label} autoFocus={x.auto} onFocus={x.select}
      onChange={(e) => x.later({ text: e.target.value })} onBlur={x.flush} {...extra} />
  );
  const title = (ph: string, label: string) => field('mb-x-title', it.text || '', ph, label, (s) => ({ text: s }), true);

  switch (it.kind as ExtraKind) {
    case 'quote': return <div className="mb-quote">
      <span className="mb-q-mark" aria-hidden>“</span>
      {area('mb-text mb-q-text', 'Write a quotation…', 'Quotation')}
      {field('mb-q-by', d.by, '— Who said it, or where it is from', 'Source of the quotation', (s) => ({ by: s }))}
    </div>;
    case 'callout': return <div className="mb-callout">
      <button type="button" className="mb-co-icon" title="Change the symbol" aria-label={`Symbol ${d.icon || '💡'}; click to change`}
        onClick={() => { const i = CALLOUT_ICONS.indexOf(d.icon || '💡'); x.patch({ data: { ...d, icon: CALLOUT_ICONS[(i + 1) % CALLOUT_ICONS.length] } }); }}>{d.icon || '💡'}</button>
      {area('mb-text', 'Something to stand out…', 'Callout')}
    </div>;
    case 'code': return <div className="mb-code">
      <div className="mb-code-head">
        {field('mb-code-lang', d.lang, 'Language', 'Programming language', (s) => ({ lang: s }))}
        <button type="button" className="linkbtn" onClick={() => x.patch({ data: { ...d, wrap: !d.wrap } })} aria-pressed={!!d.wrap}>{d.wrap ? 'No wrap' : 'Wrap'}</button>
        <button type="button" className="linkbtn" onClick={() => { void navigator.clipboard.writeText(it.text || '').then(() => x.toast('Code copied', 'ok')).catch(() => x.toast('Could not copy the code', 'error')); }}>Copy</button>
      </div>
      {area(`mb-code-t ${d.wrap ? 'wrap' : ''}`, '// code or a formula', 'Code', {
        spellCheck: false,
        onKeyDown: (e) => {
          if (e.key !== 'Tab' || e.shiftKey) return;
          e.preventDefault(); const t = e.currentTarget; const a = t.selectionStart; const b = t.selectionEnd;
          t.setRangeText('  ', a, b, 'end'); x.later({ text: t.value });
        },
      })}
    </div>;
    case 'date': {
      const dt = d.date ? dayOf(d.date) : null; const left = untilText(d.date || '');
      const late = !!dt && !d.done && dt.getTime() < new Date(new Date().toDateString()).getTime();
      return <div className={`mb-date ${d.done ? 'done' : ''} ${late ? 'late' : ''}`}>
        <div className="mb-date-cal" aria-hidden>
          <span className="m">{dt ? dt.toLocaleString(undefined, { month: 'short' }) : '—'}</span><b className="num">{dt ? dt.getDate() : '?'}</b><span className="w">{dt ? dt.toLocaleString(undefined, { weekday: 'short' }) : ''}</span>
        </div>
        <div className="mb-date-body">
          {title('Deadline or event', 'What happens on this date')}
          <div className="mb-date-row">
            <input type="date" value={d.date || ''} aria-label="Date" onFocus={x.select} onChange={(e) => x.patch({ data: { ...d, date: e.target.value } })} />
            <input type="time" value={d.time || ''} aria-label="Time (optional)" onFocus={x.select} onChange={(e) => x.patch({ data: { ...d, time: e.target.value } })} />
          </div>
          <div className="mb-date-row">
            <span className="mb-date-left">{d.done ? 'Done' : late ? `Overdue · ${left}` : left}</span>
            <label><input type="checkbox" checked={!!d.done} onChange={() => x.patch({ data: { ...d, done: !d.done } })} />Done</label>
          </div>
        </div>
      </div>;
    }
    case 'progress': {
      const v = Number(d.value) || 0;
      return <div className="mb-progress">
        <div className="mb-p-head">{title('What is in progress', 'Progress label')}<span className="num">{v}%</span></div>
        <div className="mb-pbar" aria-hidden><span style={{ width: `${v}%`, background: x.hex || undefined }} /></div>
        <input type="range" min={0} max={100} step={5} value={v} aria-label="Progress, per cent" onFocus={x.select}
          onChange={(e) => x.later({ data: { ...d, value: Number(e.target.value) } })} onPointerUp={x.flush} onKeyUp={x.flush} />
      </div>;
    }
    case 'rating': {
      const v = Number(d.value) || 0;
      return <div className="mb-rating">
        {title('What is rated', 'Rating label')}
        <div className="mb-stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={v === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={v >= n ? 'on' : v >= n - 0.5 ? 'half' : ''}
              title="Click for this many stars; click again for a half star less; Shift+click for a half"
              onClick={(e) => x.patch({ data: { ...d, value: e.shiftKey ? n - 0.5 : v === n ? n - 0.5 : v === n - 0.5 ? 0 : n } })}>★</button>
          ))}
          <span className="num faint">{v ? `${v} / 5` : 'Not rated'}</span>
        </div>
      </div>;
    }
    case 'shape': {
      const sh = d.shape || 'round'; const fill = x.hex || '#8a3ffc';
      return <div className="mb-shape">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={SHAPE_PATH[sh]} vectorEffect="non-scaling-stroke" style={{ fill: d.outline ? 'none' : `color-mix(in srgb, ${fill} 30%, var(--bg-1))`, stroke: fill, strokeWidth: 2 }} />
        </svg>
        {area('mb-text mb-shape-t', 'Text', `${SHAPE_NAMES[sh]} text`)}
      </div>;
    }
    case 'sticker': return <div className="mb-sticker" role="img" aria-label={`Sticker ${it.text || '⭐'}`}><span>{it.text || '⭐'}</span></div>;
    case 'frame': return <div className="mb-frame">{field('mb-frame-t', it.text || '', 'Section', 'Section name', (s) => ({ text: s }), true)}</div>;
    case 'divider': return <div className="mb-divider"><span style={{ background: x.hex || undefined }} />{field('mb-div-t', it.text || '', 'Label (optional)', 'Divider label', (s) => ({ text: s }))}<span style={{ background: x.hex || undefined }} /></div>;
    case 'stat': {
      const delta = (d.delta || '').trim();
      return <div className="mb-stat">
        {field('mb-stat-v num', String(d.value ?? ''), '87%', 'Figure', (s) => ({ value: s }), true)}
        {field('mb-stat-l', it.text || '', 'What it measures', 'What the figure measures', (s) => ({ text: s }))}
        {field(`mb-stat-d ${/^[+▲↑]/.test(delta) ? 'up' : /^[-−▼↓]/.test(delta) ? 'down' : ''}`, d.delta, 'Add a note (optional)', 'Change', (s) => ({ delta: s }))}
      </div>;
    }
    case 'cite': {
      const [a, src, b] = citeParts(d);
      return <div className="mb-cite">
        <div className="mb-cite-f">
          {field('', d.au, 'Author(s): Surname, A. A., & Surname, B.', 'Authors', (s) => ({ au: s }), true)}
          <div className="mb-cite-row">{field('num', d.yr, 'Year', 'Year', (s) => ({ yr: s }))}{field('', d.src, 'Journal, book or publisher', 'Source', (s) => ({ src: s }))}</div>
          {field('', d.ti, 'Title', 'Title', (s) => ({ ti: s }))}
          {field('', d.doi, 'DOI or web address', 'DOI or web address', (s) => ({ doi: s }))}
        </div>
        <div className="mb-cite-out">
          {d.au || d.ti || d.src ? <p>{a}{src && <i>{src}</i>}{b}</p> : <p className="faint mb-cite-hint">Fill in the author, year and title; the reference is written here, ready to copy.</p>}
          <div className="mb-cite-foot">
            {(['apa', 'mla', 'chicago'] as const).map((st) => <button key={st} type="button" className={`linkbtn ${(d.style || 'apa') === st ? 'on' : ''}`} aria-pressed={(d.style || 'apa') === st} onClick={() => x.patch({ data: { ...d, style: st } })}>{st === 'apa' ? 'APA 7' : st === 'mla' ? 'MLA 9' : 'Chicago'}</button>)}
            <button type="button" className="linkbtn" onClick={() => { void navigator.clipboard.writeText(citeText(d)).then(() => x.toast('Reference copied', 'ok')).catch(() => x.toast('Could not copy the reference', 'error')); }}>Copy</button>
          </div>
        </div>
      </div>;
    }
    case 'timeline': return <Timeline it={it} x={x} />;
    case 'matrix': {
      const q = d.q || ['', '', '', '']; const ql = d.ql || ['', '', '', ''];
      return <div className="mb-matrix">
        {title('2 × 2 matrix', 'Matrix title')}
        <div className="mb-mx-grid">
          {[0, 1, 2, 3].map((i) => <div key={i} className={`mb-mx-q q${i}`}>
            <input className="mb-mx-l" defaultValue={ql[i]} placeholder={['Top left', 'Top right', 'Bottom left', 'Bottom right'][i]} aria-label={`Quarter ${i + 1} name`} onFocus={x.select}
              onChange={(e) => x.later({ data: { ...d, q, ql: ql.map((v, j) => (j === i ? e.target.value : v)) } })} onBlur={x.flush} />
            <textarea defaultValue={q[i]} placeholder="…" aria-label={`Quarter ${i + 1}: ${ql[i] || 'notes'}`} onFocus={x.select}
              onChange={(e) => x.later({ data: { ...d, ql, q: q.map((v, j) => (j === i ? e.target.value : v)) } })} onBlur={x.flush} />
          </div>)}
        </div>
      </div>;
    }
    case 'palette': return <Palette it={it} x={x} />;
    case 'proscons': return <ProsCons it={it} x={x} />;
    default: return null;
  }
}

/** Dated events along a line, earliest first if the dates are written as dates. */
/** Focuses item n of a list that may still be drawing (a row just added): waits a few frames for it to appear. */
export function focusWhen(list: () => ArrayLike<Element> | undefined, n: number, tries = 20): void {
  const l = list(); const want = n < 0 ? 0 : n;
  if ((!l || l.length <= want) && tries > 0) { requestAnimationFrame(() => focusWhen(list, n, tries - 1)); return; }
  if (!l?.length) return;
  const el = l[n < 0 ? l.length - 1 : Math.min(n, l.length - 1)] as HTMLInputElement | HTMLTextAreaElement;
  el.focus(); try { const e = el.value.length; el.setSelectionRange(e, e); } catch { /* not a text field */ }
}

function Timeline({ it, x }: { it: XItem; x: XApi }) {
  const d = it.data; const ev = d.events?.length ? d.events : [{ d: '', t: '' }];
  const set = (e: XData['events']) => x.later({ data: { ...d, events: e } });
  const focus = (n: number) => focusWhen(() => document.querySelectorAll(`[data-card="${it.id}"] .mb-tl-t`), Math.max(0, n));
  const sortable = ev.every((e) => !e.d || !Number.isNaN(Date.parse(e.d)));
  return <div className="mb-timeline">
    <div className="mb-x-head"><input className="mb-x-title" defaultValue={it.text || ''} placeholder="Timeline" aria-label="Timeline title" autoFocus={x.auto} onFocus={x.select} onChange={(e) => x.later({ text: e.target.value })} onBlur={x.flush} />
      {sortable && ev.length > 1 && <button type="button" className="linkbtn" onClick={() => x.patch({ data: { ...d, events: [...ev].sort((a, b) => (Date.parse(a.d) || Infinity) - (Date.parse(b.d) || Infinity)) } })}>Sort by date</button>}</div>
    <ol>{ev.map((e, i) => (
      <li key={i} className={e.done ? 'done' : ''}>
        <button type="button" className="mb-tl-dot" aria-label={e.done ? 'Mark as not yet' : 'Mark as done'} title={e.done ? 'Done; click to undo' : 'Click when done'} onClick={() => x.patch({ data: { ...d, events: ev.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) } })} />
        <input className="mb-tl-d num" value={e.d} placeholder="Date" aria-label={`Event ${i + 1} date`} onFocus={x.select} onChange={(v) => set(ev.map((y, j) => (j === i ? { ...y, d: v.target.value } : y)))} onBlur={x.flush} />
        <textarea className="mb-tl-t" rows={1} value={e.t} placeholder="What happens" aria-label={`Event ${i + 1}`} onFocus={x.select} onBlur={x.flush}
          onChange={(v) => set(ev.map((y, j) => (j === i ? { ...y, t: v.target.value.replace(/\n/g, ' ') } : y)))}
          onKeyDown={(k) => {
            if (k.key === 'Enter') { k.preventDefault(); const m = [...ev]; m.splice(i + 1, 0, { d: '', t: '' }); flushSync(() => set(m)); focus(i + 1); }
            else if (k.key === 'Backspace' && !e.t && !e.d && ev.length > 1) { k.preventDefault(); set(ev.filter((_, j) => j !== i)); focus(i - 1); }
          }} />
      </li>))}</ol>
    <button type="button" className="linkbtn mb-todo-add" onClick={() => { set([...ev, { d: '', t: '' }]); focus(ev.length); }}>+ Add an event</button>
  </div>;
}

/** A row of colours: click one to change it, × to remove, + to add (up to twelve). */
function Palette({ it, x }: { it: XItem; x: XApi }) {
  const d = it.data; const cs = d.colors?.length ? d.colors : [];
  return <div className="mb-palette">
    {field2(it, x)}
    <div className="mb-pal-row">
      {cs.map((c, i) => (
        <div key={i} className="mb-pal-c">
          <label style={{ background: c }} title="Change this colour"><input type="color" value={c} aria-label={`Colour ${i + 1}`} onFocus={x.select} onChange={(e) => x.later({ data: { ...d, colors: cs.map((y, j) => (j === i ? e.target.value : y)) } })} onBlur={x.flush} /></label>
          <button type="button" className="mb-hex num" title="Copy the colour code" onClick={() => { void navigator.clipboard.writeText(c.toUpperCase()).then(() => x.toast(`${c.toUpperCase()} copied`, 'ok')).catch(() => x.toast('Could not copy', 'error')); }}>{c.slice(1).toUpperCase()}</button>
          <button type="button" className="mb-pal-x" aria-label={`Remove colour ${i + 1}`} onClick={() => x.patch({ data: { ...d, colors: cs.filter((_, j) => j !== i) } })}>×</button>
        </div>
      ))}
      {cs.length < 12 && <button type="button" className="mb-pal-add" aria-label="Add a colour" title="Add a colour" onClick={() => x.patch({ data: { ...d, colors: [...cs, nextColour(cs)] } })}>+</button>}
    </div>
  </div>;
}
const field2 = (it: XItem, x: XApi) => <input className="mb-x-title" defaultValue={it.text || ''} placeholder="Palette" aria-label="Palette name" onFocus={x.select} onChange={(e) => x.later({ text: e.target.value })} onBlur={x.flush} />;
/** A new colour that goes with the last one (the hue turned a little). */
function nextColour(cs: string[]) {
  const last = cs[cs.length - 1] || '#8a3ffc';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(last.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2; const dd = mx - mn;
  const s = dd ? dd / (1 - Math.abs(2 * l - 1)) : 0.6;
  let h = !dd ? 270 : mx === r ? 60 * (((g - b) / dd) % 6) : mx === g ? 60 * ((b - r) / dd + 2) : 60 * ((r - g) / dd + 4);
  h = (h + 36 + 360) % 360;
  const k = (n: number) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Two lists side by side: for and against (the headings can be renamed, e.g. Keep / Change). */
function ProsCons({ it, x }: { it: XItem; x: XApi }) {
  const d = it.data; const l = d.l?.length === 2 ? d.l : ['Pros', 'Cons'];
  const lists = ['pros', 'cons'] as const;
  const focus = (side: number, n: number) => focusWhen(() => document.querySelectorAll(`[data-card="${it.id}"] .mb-pc-side`)[side]?.querySelectorAll('.mb-pc-t'), Math.max(0, n));
  return <div className="mb-proscons">
    <input className="mb-x-title" defaultValue={it.text || ''} placeholder="Pros and cons" aria-label="Title" autoFocus={x.auto} onFocus={x.select} onChange={(e) => x.later({ text: e.target.value })} onBlur={x.flush} />
    <div className="mb-pc-cols">
      {lists.map((k, side) => {
        const xs = d[k]?.length ? d[k]! : [''];
        const set = (v: string[]) => x.later({ data: { ...d, pros: d.pros || [''], cons: d.cons || [''], [k]: v } });
        return <div key={k} className={`mb-pc-side ${k}`}>
          <input className="mb-pc-h" defaultValue={l[side]} aria-label={`Heading of the ${side ? 'second' : 'first'} list`} onFocus={x.select} onChange={(e) => x.later({ data: { ...d, l: l.map((v, j) => (j === side ? e.target.value : v)) } })} onBlur={x.flush} />
          <ul>{xs.map((v, i) => <li key={i}><span aria-hidden>{side ? '−' : '+'}</span>
            <textarea className="mb-pc-t" rows={1} value={v} placeholder={side ? 'A reason against' : 'A reason for'} aria-label={`${l[side]} ${i + 1}`} onFocus={x.select} onBlur={x.flush}
              onChange={(e) => set(xs.map((y, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : y)))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); const m = [...xs]; m.splice(i + 1, 0, ''); flushSync(() => set(m)); focus(side, i + 1); }
                else if (e.key === 'Backspace' && !v && xs.length > 1) { e.preventDefault(); set(xs.filter((_, j) => j !== i)); focus(side, i - 1); }
              }} /></li>)}</ul>
        </div>;
      })}
    </div>
  </div>;
}
