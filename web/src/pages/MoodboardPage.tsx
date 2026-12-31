import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, dataChanged } from '../lib/api';
import { relTime } from '../lib/format';
import { storePicture } from '../lib/docImages';
import { desktop } from '../lib/desktop';
import { useApp } from '../components/AppContext';
import { TEMPLATES, previewBoxes, type Template } from '../lib/mbTemplates';
import { Icon } from '../components/Icon';
import { askText } from '../components/AskText';
import { Overlay } from '../components/Overlay';
import { ExtraCard, focusWhen, EXTRA_KINDS, SHAPES, SHAPE_NAMES, STICKERS, citeText, type ExtraKind, type XData, type Shape } from '../components/MbCards';
import { TableGrid, tableOf, tableData, tableFit, tableEdit, tableCursor, tableTSV, tableWords, parseTSV, tablePut, T_MAX, type Table, type TableOp } from '../components/MbTable';

type Kind = 'note' | 'image' | 'link' | 'heading' | 'todo' | 'column' | 'board' | 'swatch' | 'line' | 'sketch' | 'table' | 'comment' | ExtraKind;
interface Todo { t: string; done: boolean }
interface Stroke { d: string; c: string; w: number }
interface Data extends XData {
  items?: Todo[]; hideDone?: boolean;
  dx?: number; dy?: number; arrow?: boolean; start?: boolean; dash?: 'dash' | 'dot'; width?: number; bend?: number; from?: number; to?: number; from_ref?: string; to_ref?: string;
  paths?: Stroke[]; vw?: number; vh?: number; board_id?: number | null;
  rows?: string[][]; nr?: number; nc?: number; cells?: Record<string, string>; cw?: Record<number, number>; head?: boolean; caption?: boolean; resolved?: boolean; ar?: number;
}
interface Item { id: number; kind: Kind; x: number; y: number; w: number; h: number; z: number; color: string | null; text: string | null; image_src: string | null; url: string | null; parent_id: number | null; data: Data }
interface Board { id: number; title: string; context_type: string; context_id: number | null; items?: number; updated_at: string }
type CardData = Omit<Item, 'id' | 'z' | 'parent_id'> & { ref?: string; parent_ref?: string };
type Box = { x: number; y: number; w: number; h: number };

const COLORS = ['violet', 'yellow', 'pink', 'green', 'blue', 'teal', 'orange', 'red', 'brown', 'grey', 'white'];
const LINE_HEX: Record<string, string> = { violet: '#a56eff', yellow: '#f3c623', pink: '#e0559b', green: '#3ec98d', blue: '#3d7fe6', teal: '#2bb7b3', orange: '#ff7a1a', red: '#ff4d5e', brown: '#b07a52', grey: '#8d8d99', white: '#f2f2f5' };
const isHex = (c?: string | null) => !!c && /^#[0-9a-f]{6}$/i.test(c);
/** The colour a card's name stands for, as a code (for lines, heading text and the custom colour picker). */
const hexOf = (c?: string | null) => (isHex(c) ? c! : LINE_HEX[c || ''] || '');
/** Cards that take a colour, and how: a background tint, or the colour of the text or the line. */
const TINTABLE: Kind[] = ['note', 'column', 'line', 'heading', 'todo', 'table', 'comment', 'quote', 'callout', 'date', 'progress', 'rating', 'shape', 'frame', 'timeline', 'stat', 'cite', 'divider', 'matrix', 'proscons'];
/** Cards whose colour is drawn by the card itself (a shape's fill, a divider's line, a progress bar), not as a background. */
const OWN_COLOUR: Kind[] = ['swatch', 'heading', 'shape', 'divider', 'progress', 'sticker', 'palette'];
const LINE_WIDTHS = [1.5, 2.5, 4, 7];
/** Cards that grow taller while their words are written. */
const GROWS: Kind[] = ['note', 'heading', 'comment', 'todo', 'link', 'quote', 'callout', 'code', 'timeline', 'proscons'];
const PENS = ['#e8e8ee', '#a56eff', '#f3c623', '#e0559b', '#3ec98d', '#3d7fe6', '#ff4d5e'];
const CONTEXT: Record<string, string> = { general: 'General', custom: 'Infinite board', research_projects: 'Research project', courses: 'Course', syllabi: 'Syllabus' };
const FREE = ['general', 'custom'];
export const BOARD_LIMIT = 30;
const CLIP_TYPE = 'application/x-synchronia-cards';
const TOOL_TYPE = 'application/x-synchronia-tool';
/** Marks a tool used by clicking the rail (no point given): the card goes to the nearest free place. */
const CLICKED = { x: NaN, y: NaN };
const COL_HEAD = 46; const COL_PAD = 10; const COL_GAP = 8;

/** The tools of the rail, in order. Each makes one kind of card where it is dropped (or in the middle when clicked). */
const TOOLS = [
  { id: 'note', label: 'Note', key: 'N', icon: 'note', group: 'Write', tip: 'A sticky note for an idea' },
  { id: 'text', label: 'Text', key: 'T', icon: 'text', group: 'Write', tip: 'Plain text, no background' },
  { id: 'heading', label: 'Heading', key: 'H', icon: 'heading', group: 'Write', tip: 'A large title to label part of the board' },
  { id: 'quote', label: 'Quote', key: 'Q', icon: 'quote', group: 'Write', tip: 'A quotation with who said it' },
  { id: 'callout', label: 'Callout', key: 'Shift+N', icon: 'callout', group: 'Write', tip: 'A highlighted remark with a symbol (tip, warning, done…)' },
  { id: 'code', label: 'Code', key: 'X', icon: 'code', group: 'Write', tip: 'Code or a formula in a fixed-width font' },
  { id: 'comment', label: 'Comment', key: 'M', icon: 'comment', group: 'Write', tip: 'A comment to mark something to check or change' },
  { id: 'cite', label: 'Reference', key: 'Shift+L', icon: 'book', group: 'Write', tip: 'A source written as an APA, MLA or Chicago reference' },
  { id: 'todo', label: 'To-do', key: 'K', icon: 'todo', group: 'Plan', tip: 'A checklist' },
  { id: 'table', label: 'Table', key: 'E', icon: 'table', group: 'Plan', tip: 'A spreadsheet-like grid, up to 10,000 rows and 10,000 columns' },
  { id: 'date', label: 'Date', key: 'J', icon: 'calendar', group: 'Plan', tip: 'A deadline or event, with the days left' },
  { id: 'timeline', label: 'Timeline', key: 'V', icon: 'timeline', group: 'Plan', tip: 'Dated steps along a line' },
  { id: 'progress', label: 'Progress', key: 'Shift+K', icon: 'progress', group: 'Plan', tip: 'A progress bar, 0 to 100%' },
  { id: 'stat', label: 'Number', key: 'Y', icon: 'stat', group: 'Plan', tip: 'A key number with what it measures and how it changed' },
  { id: 'rating', label: 'Rating', key: 'R', icon: 'star', group: 'Plan', tip: 'Zero to five stars' },
  { id: 'matrix', label: 'Matrix', key: 'Shift+E', icon: 'matrix', group: 'Plan', tip: 'Four quarters, such as a SWOT or urgent/important grid' },
  { id: 'proscons', label: 'Pros/cons', key: 'Shift+U', icon: 'proscons', group: 'Plan', tip: 'Two lists side by side: for and against' },
  { id: 'link', label: 'Link', key: 'L', icon: 'link', group: 'Media', tip: 'A web address' },
  { id: 'picture', label: 'Picture', key: 'P', icon: 'image', group: 'Media', tip: 'Upload pictures (or paste and drop them)' },
  { id: 'figure', label: 'Figure', key: 'I', icon: 'figure', group: 'Media', tip: 'A picture with a title underneath, like an encyclopedia picture' },
  { id: 'swatch', label: 'Colour', key: 'W', icon: 'swatch', group: 'Media', tip: 'A colour swatch for a palette' },
  { id: 'palette', label: 'Palette', key: 'Shift+W', icon: 'palette', group: 'Media', tip: 'A row of up to twelve colours' },
  { id: 'sticker', label: 'Sticker', key: 'O', icon: 'sticker', group: 'Media', tip: 'A large symbol to mark or decorate' },
  { id: 'sketch', label: 'Sketch', key: 'D', icon: 'pen', group: 'Media', tip: 'Draw by hand' },
  { id: 'column', label: 'Column', key: 'U', icon: 'column', group: 'Arrange', tip: 'Holds cards in a tidy stack; drag cards in and out' },
  { id: 'frame', label: 'Section', key: 'Z', icon: 'frame', group: 'Arrange', tip: 'A named area behind cards; moving it moves the cards inside' },
  { id: 'board', label: 'Board', key: 'B', icon: 'boards', group: 'Arrange', tip: 'A card that opens another board' },
  { id: 'line', label: 'Line', key: 'A', icon: 'arrow', group: 'Arrange', tip: 'A line or arrow; drag its ends onto cards to join them' },
  { id: 'shape', label: 'Shape', key: 'S', icon: 'shape', group: 'Arrange', tip: 'A box, circle, diamond, star or cloud with text' },
  { id: 'divider', label: 'Divider', key: 'Shift+H', icon: 'divider', group: 'Arrange', tip: 'A line across, with an optional label' },
] as const;
type ToolId = typeof TOOLS[number]['id'];
const PRESETS: Record<Exclude<ToolId, 'picture' | 'link' | 'figure'>, Partial<Item> & { kind: Kind }> = {
  note: { kind: 'note', text: '', color: 'violet', w: 240, h: 160 },
  text: { kind: 'note', text: '', color: 'clear', w: 320, h: 90 },
  heading: { kind: 'heading', text: '', w: 420, h: 64 },
  todo: { kind: 'todo', text: '', w: 260, h: 200, data: { items: [{ t: '', done: false }] } },
  column: { kind: 'column', text: '', w: 280, h: 140 },
  board: { kind: 'board', w: 220, h: 150, data: { board_id: null } },
  swatch: { kind: 'swatch', color: '#8a3ffc', text: '', w: 140, h: 160 },
  line: { kind: 'line', w: 220, h: 20, data: { dx: 220, dy: 0, arrow: true } },
  sketch: { kind: 'sketch', w: 320, h: 240, data: { paths: [], vw: 320, vh: 240 } },
  table: { kind: 'table', text: '', w: 400, h: 150, data: { nr: 3, nc: 3, cells: {}, head: true } },
  comment: { kind: 'comment', text: '', color: 'yellow', w: 240, h: 120 },
  quote: { kind: 'quote', text: '', color: 'clear', w: 320, h: 150, data: {} },
  callout: { kind: 'callout', text: '', color: 'blue', w: 300, h: 100, data: { icon: '💡' } },
  code: { kind: 'code', text: '', w: 380, h: 200, data: {} },
  cite: { kind: 'cite', text: '', w: 360, h: 260, data: { style: 'apa' } },
  date: { kind: 'date', text: '', color: 'violet', w: 310, h: 124, data: { date: '' } },
  timeline: { kind: 'timeline', text: '', w: 320, h: 230, data: { events: [{ d: '', t: '' }] } },
  progress: { kind: 'progress', text: '', color: 'green', w: 280, h: 100, data: { value: 0 } },
  stat: { kind: 'stat', text: '', color: 'violet', w: 220, h: 140, data: { value: '' } },
  rating: { kind: 'rating', text: '', w: 240, h: 96, data: { value: 0 } },
  matrix: { kind: 'matrix', text: 'SWOT', w: 460, h: 340, data: { q: ['', '', '', ''], ql: ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'] } },
  proscons: { kind: 'proscons', text: '', w: 420, h: 220, data: { pros: [''], cons: [''] } },
  palette: { kind: 'palette', text: '', w: 360, h: 140, data: { colors: ['#8a3ffc', '#d02670', '#ff832b', '#f1c21b', '#24a148'] } },
  sticker: { kind: 'sticker', text: '⭐', w: 110, h: 110 },
  frame: { kind: 'frame', text: '', color: 'violet', w: 640, h: 420 },
  shape: { kind: 'shape', text: '', color: 'violet', w: 200, h: 140, data: { shape: 'round' } },
  divider: { kind: 'divider', text: '', color: 'violet', w: 600, h: 44 },
};
const CAPTION_H = 54;
/** A card as plain words: for copying as text, search and the list of removed cards. */
function cardText(c: Pick<Item, 'kind' | 'text' | 'url' | 'color' | 'data'>, sep = ' · '): string {
  const d = c.data || {}; const j = (xs: (string | undefined | null | false)[]) => xs.filter(Boolean).join(sep);
  switch (c.kind) {
    case 'todo': return j([c.text, ...(d.items || []).map((i) => `${i.done ? '☑' : '☐'} ${i.t}`)]);
    case 'table': return j([c.text, sep === '\n' ? tableTSV(tableOf(d)) : tableWords(d)]);
    case 'swatch': return j([c.text, c.color?.toUpperCase()]);
    case 'sketch': return `${(d.paths || []).length} strokes`;
    case 'quote': return j([c.text && `“${c.text}”`, d.by && `— ${d.by}`]);
    case 'callout': return j([d.icon, c.text]);
    case 'date': return j([c.text, d.date, d.time, d.done && 'done']);
    case 'progress': return j([c.text, `${Number(d.value) || 0}%`]);
    case 'rating': return j([c.text, `${Number(d.value) || 0} / 5 stars`]);
    case 'stat': return j([d.value as string, c.text, d.delta]);
    case 'cite': return citeText(d);
    case 'timeline': return j([c.text, ...(d.events || []).map((e) => `${e.done ? '✓ ' : ''}${e.d}${e.d && e.t ? ' — ' : ''}${e.t}`)]);
    case 'matrix': return j([c.text, ...(d.q || []).map((q, i) => (d.ql?.[i] || q ? `${d.ql?.[i] || ''}: ${q}` : ''))]);
    case 'palette': return j([c.text, ...(d.colors || []).map((x) => x.toUpperCase())]);
    case 'proscons': return j([c.text, ...(d.pros || []).filter(Boolean).map((x) => `+ ${x}`), ...(d.cons || []).filter(Boolean).map((x) => `− ${x}`)]);
    default: return c.text || c.url || (c.kind === 'image' ? 'Picture' : '');
  }
}
/** A picture's width ÷ height: saved when it was added, or read from the picture itself for older ones. */
const pictureRatio = (it: Item) => {
  if (it.data.ar && it.data.ar > 0) return it.data.ar;
  const img = document.querySelector(`[data-card="${it.id}"] img`) as HTMLImageElement | null;
  return img && img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
};

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const norm = (it: Omit<Item, 'data'> & { data: unknown }): Item => {
  let d: unknown = it.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
  return { ...it, parent_id: it.parent_id ?? null, data: (d && typeof d === 'object' ? d : {}) as Data };
};

/** A safety copy of every change not yet confirmed by the database, kept on this computer. If the app closes, crashes
 *  or loses power before a change is saved, it is sent again the next time the board opens. */
const STASH = 'synchronia-moodboard-unsaved';
type Stash = Record<string, { board: number; v: Record<string, unknown> }>;
const readStash = (): Stash => { try { return JSON.parse(localStorage.getItem(STASH) || '{}') || {}; } catch { return {}; } };
const writeStash = (s: Stash) => { try { if (Object.keys(s).length) localStorage.setItem(STASH, JSON.stringify(s)); else localStorage.removeItem(STASH); } catch { /* storage full or blocked: the server copy still applies */ } };
function stashPut(board: number, item: number, v: Partial<Item>) { const s = readStash(); s[item] = { board, v: { ...s[item]?.v, ...v } }; writeStash(s); }
function stashDone(item: number, v: Partial<Item>) {
  const s = readStash(); const e = s[item]; if (!e) return;
  for (const [k, x] of Object.entries(v)) if (JSON.stringify(e.v[k]) === JSON.stringify(x)) delete e.v[k]; // only if nothing newer was typed since
  if (!Object.keys(e.v).length) delete s[item];
  writeStash(s);
}
const stashDrop = (ids: number[]) => { const s = readStash(); for (const i of ids) delete s[i]; writeStash(s); };

/** Cards copied in SYNCHRONIA: kept here as well as on the clipboard, so they paste on any board as cards. */
let cardClip: { text: string; cards: CardData[] } | null = null;

async function makeBoard(navigate: ((to: string) => void) | null, toast: (m: string, k?: 'ok' | 'error') => void) {
  const title = await askText('Name of the new infinite board', '', `You can keep up to ${BOARD_LIMIT} infinite boards, the General board included.`);
  if (title === null) return null;
  try { const b = await api.post<Board>('/moodboards', { title }); dataChanged(); toast(`Board “${b.title}” created`, 'ok'); navigate?.(`/moodboard/${b.id}`); return b; }
  catch (e) { toast((e as Error).message, 'error'); return null; }
}

/** A new board with a template's cards on it. */
async function makeFromTemplate(t: Template, navigate: (to: string) => void, toast: (m: string, k?: 'ok' | 'error') => void) {
  const title = await askText('Name of the new board', t.title, `Starts with the “${t.title}” cards; change anything afterwards.`);
  if (title === null) return;
  let b: Board | null = null;
  try {
    b = await api.post<Board>('/moodboards', { title: title.trim() || t.title });
    await api.post(`/moodboards/${b.id}/items/batch`, { items: t.cards });
    try { localStorage.removeItem(`moodboard-view-${b.id}`); } catch { /* ignore */ }
    dataChanged(); toast(`Board “${b.title}” created from a template`, 'ok'); navigate(`/moodboard/${b.id}?fit=1`);
  } catch (e) { toast((e as Error).message, 'error'); if (b) navigate(`/moodboard/${b.id}`); }
}
const PREVIEW_HEX: Record<string, string> = { violet: '#a56eff', yellow: '#f3c623', pink: '#e0559b', green: '#3ec98d', blue: '#3d7fe6', teal: '#2bb7b3', orange: '#ff7a1a', red: '#ff4d5e', brown: '#b07a52', grey: '#8d8d99', white: '#f2f2f5' };
/** Choose a template: grouped, searchable, each with a small drawing of its layout. */
function TemplatePicker({ onClose, full }: { onClose: () => void; full: boolean }) {
  const navigate = useNavigate(); const { toast } = useApp();
  const [q, setQ] = useState(''); const [group, setGroup] = useState<string>('All');
  const groups = ['All', ...Array.from(new Set(TEMPLATES.map((t) => t.group)))];
  const list = TEMPLATES.filter((t) => (group === 'All' || t.group === group) && (!q.trim() || `${t.title} ${t.desc} ${t.group}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <Overlay onClose={onClose} label="Start from a template">
      <div className="modal mb-tpl" role="document">
        <div className="mb-tpl-head">
          <h2>Start from a template <span className="faint num">{TEMPLATES.length}</span></h2>
          <input className="input" type="search" placeholder="Search templates" aria-label="Search templates" value={q} onChange={(e) => setQ(e.target.value)} data-autofocus />
          <button className="btn btn-sm" onClick={onClose}>Close</button>
        </div>
        <div className="tabs mb-tpl-tabs" role="tablist">{groups.map((g) => <button key={g} role="tab" aria-selected={group === g} className={`tab ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>{g}</button>)}</div>
        {full && <p className="faint" style={{ margin: 0 }}>All {BOARD_LIMIT} infinite boards are in use. Delete one to make another.</p>}
        <div className="mb-tpl-grid">
          {list.map((t) => (
            <button key={t.id} type="button" className="mb-tpl-card" disabled={full} onClick={() => { onClose(); void makeFromTemplate(t, navigate, toast); }}>
              <svg viewBox="0 0 220 120" aria-hidden>{previewBoxes(t).map((b, i) => (
                <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={b.kind === 'shape' || b.kind === 'sticker' ? 6 : 1.5}
                  fill={b.kind === 'frame' || b.kind === 'column' ? 'none' : b.kind === 'heading' ? 'currentColor' : `${PREVIEW_HEX[b.color || ''] || '#6f6a85'}${b.kind === 'heading' ? '' : '55'}`}
                  stroke={PREVIEW_HEX[b.color || ''] || '#6f6a85'} strokeWidth={b.kind === 'column' || b.kind === 'frame' ? 1 : 0.6} strokeDasharray={b.kind === 'frame' ? '3 2' : undefined} opacity={b.kind === 'heading' ? 0.55 : 1} />))}</svg>
              <span className="t">{t.title}</span><span className="d">{t.desc}</span><span className="g">{t.group} · {t.cards.filter((c) => c.kind !== 'line').length} cards</span>
            </button>
          ))}
          {!list.length && <div className="empty">No template matches “{q}”.</div>}
        </div>
      </div>
    </Overlay>
  );
}

/** All boards: up to thirty infinite boards (General plus New board), and one board per project, course or syllabus. */
export function MoodboardList() {
  const navigate = useNavigate();
  const { toast } = useApp();
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [deleted, setDeleted] = useState<(Board & { deleted_at: string })[]>([]);
  const [picking, setPicking] = useState(false);
  const load = () => { api.get<Board[]>('/moodboards').then(setBoards).catch(() => setBoards([])); api.get<(Board & { deleted_at: string })[]>('/moodboards/deleted').then(setDeleted).catch(() => setDeleted([])); };
  useEffect(load, []);
  async function bringBack(b: Board) {
    try { await api.post(`/moodboards/${b.id}/restore`, {}); dataChanged(); toast(`Board “${b.title}” is back`, 'ok'); load(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  const free = (boards || []).filter((b) => FREE.includes(b.context_type));
  const hasGeneral = free.some((b) => b.context_type === 'general');
  const used = free.length + (hasGeneral ? 0 : 1);
  const full = used >= BOARD_LIMIT;
  const card = (b: Board) => (
    <Link key={b.id} className="res-card" to={`/moodboard/${b.id}`}><span className="res-stage">{CONTEXT[b.context_type] || b.context_type}</span><span className="t">{b.title}</span>
      <span className="faint" style={{ fontSize: 12.5 }}>{b.items} card{b.items === 1 ? '' : 's'} · updated {relTime(b.updated_at)}</span></Link>
  );
  return (
    <div className="page">
      <div className="page-head"><div>
        <div className="crumb"><span className="bar" /><span className="label">Command Center · Idea Moodboard</span></div>
        <h1 className="display">Idea Moodboard</h1>
        <div className="sub">Endless boards with thirty kinds of card: notes, tables, timelines, references, pictures, shapes, sketches and more. Start blank or from one of the templates; drag tools from the rail, right-click for more, and copy cards between boards.</div>
      </div>
        <div className="actions">
          <button className="btn" onClick={async () => { const d = await api.get<{ board: Board }>('/moodboards/for?type=general'); navigate(`/moodboard/${d.board.id}`); }}><Icon name="bolt" />Open the General board</button>
          <button className="btn btn-primary" disabled={full} title={full ? `All ${BOARD_LIMIT} infinite boards are in use. Delete one to make another.` : undefined} onClick={() => makeBoard(navigate, toast)}><Icon name="plus" />New board</button>
          <button className="btn" disabled={full} onClick={() => setPicking(true)}><Icon name="boards" />From a template</button>
        </div>
      </div>
      {picking && <TemplatePicker full={full} onClose={() => setPicking(false)} />}
      {!boards ? <div className="skeleton" style={{ height: 160 }} /> : (
        <div className="stack">
          <section className="stack" style={{ gap: 'var(--s-2)' }}>
            <h2 className="res-h">Infinite boards <span className="faint num" style={{ fontSize: 13 }}>{used} of {BOARD_LIMIT}</span></h2>
            {full && <p className="faint" style={{ margin: 0, fontSize: 13 }}>All {BOARD_LIMIT} infinite boards are in use. Open one and choose Delete board to make room.</p>}
            {free.length === 0 ? <div className="empty">No boards yet. Open the General board, or make a new one.</div> : <div className="res-grid">{free.map(card)}</div>}
          </section>
          {deleted.length > 0 && (
            <section className="stack" style={{ gap: 'var(--s-2)' }}>
              <h2 className="res-h">Deleted boards <span className="faint" style={{ fontSize: 13 }}>kept with their cards</span></h2>
              <ul className="mb-removed">{deleted.map((b) => (
                <li key={b.id}><span className="ic"><Icon name="boards" size={18} /></span>
                  <span className="t"><b>{b.title}</b><span>{b.items} card{b.items === 1 ? '' : 's'}</span><small className="faint">deleted {relTime(b.deleted_at)}</small></span>
                  <button className="btn btn-sm" disabled={full} title={full ? `All ${BOARD_LIMIT} infinite boards are in use. Delete one first.` : undefined} onClick={() => bringBack(b)}><Icon name="restore" />Bring back</button></li>))}</ul>
            </section>
          )}
          {boards.some((b) => !FREE.includes(b.context_type)) && (
            <section className="stack" style={{ gap: 'var(--s-2)' }}>
              <h2 className="res-h">Project and course boards</h2>
              <div className="res-grid">{boards.filter((b) => !FREE.includes(b.context_type)).map(card)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

type Menu = { cx: number; cy: number; at: { x: number; y: number }; card: number | null };
type SaveState = 'saved' | 'saving' | 'error';
type Drag = { mode: 'pan' | 'move' | 'size' | 'start' | 'end' | 'bend' | 'connect'; id?: number; sx: number; sy: number; ox: number; oy: number; ow?: number; oh?: number; ex?: number; ey?: number; origins?: Map<number, { x: number; y: number }>; moved?: boolean; free?: boolean };

/** How a line is drawn: its two ends (on the edge of the cards it joins, when joined), the bend's control point,
 *  and the middle of the curve (where the bend handle sits). */
export interface LineGeo { x1: number; y1: number; x2: number; y2: number; cx: number; cy: number; mx: number; my: number; nx: number; ny: number }
const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
/** Where a line from the middle of a card toward a point leaves the card (a few pixels out, so the arrow head shows). */
function edgePoint(b: Box, to: { x: number; y: number }) {
  const c = centre(b); const dx = to.x - c.x; const dy = to.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min(dx ? (b.w / 2 + 5) / Math.abs(dx) : Infinity, dy ? (b.h / 2 + 5) / Math.abs(dy) : Infinity);
  return t >= 1 ? c : { x: c.x + dx * t, y: c.y + dy * t };
}
function lineGeo(it: Item, pos: Map<number, Box>): LineGeo {
  const d = it.data;
  const a0 = { x: it.x, y: it.y }; const b0 = { x: it.x + (d.dx ?? 200), y: it.y + (d.dy ?? 0) };
  const fa = d.from != null ? pos.get(d.from) : undefined; const fb = d.to != null ? pos.get(d.to) : undefined;
  const ca = fa ? centre(fa) : a0; const cb = fb ? centre(fb) : b0;
  const a = fa ? edgePoint(fa, cb) : a0; const b = fb ? edgePoint(fb, ca) : b0;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1; const nx = -(b.y - a.y) / len; const ny = (b.x - a.x) / len;
  const bend = d.bend || 0; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const mx = m.x + nx * bend; const my = m.y + ny * bend;
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, cx: 2 * mx - m.x, cy: 2 * my - m.y, mx, my, nx, ny };
}

/** Where each card is drawn: free cards where they were put, cards in a column stacked inside it, lines between
 *  the cards they join. */
function layout(items: Item[], loose: Set<number>) {
  const pos = new Map<number, Box>();
  const lines = new Map<number, LineGeo>();
  const kids = new Map<number, Item[]>();
  const ids = new Set(items.map((x) => x.id));
  const inside = (it: Item) => it.parent_id != null && !loose.has(it.id) && ids.has(it.parent_id);
  for (const it of items) if (inside(it)) { const l = kids.get(it.parent_id!) || []; l.push(it); kids.set(it.parent_id!, l); }
  for (const it of items) {
    if (inside(it) || it.kind === 'line') continue;
    if (it.kind !== 'column') { pos.set(it.id, { x: it.x, y: it.y, w: it.w, h: it.h }); continue; }
    let y = it.y + COL_HEAD;
    for (const k of (kids.get(it.id) || []).sort((a, b) => a.y - b.y || a.id - b.id)) {
      const w = it.w - COL_PAD * 2;
      const h = k.kind === 'image' && k.data.ar ? Math.round(w / k.data.ar + (k.data.caption ? CAPTION_H : 0)) : k.h; // a picture in a column keeps its shape
      pos.set(k.id, { x: it.x + COL_PAD, y, w, h }); y += h + COL_GAP;
    }
    pos.set(it.id, { x: it.x, y: it.y, w: it.w, h: Math.max(it.h, y - it.y + COL_PAD + 34) });
  }
  for (const it of items) {
    if (it.kind !== 'line') continue;
    const g = lineGeo(it, pos); lines.set(it.id, g);
    const xs = [g.x1, g.x2, g.mx]; const ys = [g.y1, g.y2, g.my];
    const x = Math.min(...xs); const y = Math.min(...ys);
    pos.set(it.id, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
  }
  return { pos, kids, lines };
}

/** Things a card needs from its board, read when the person acts (so cards can skip re-drawing while others move). */
interface CardCtx {
  sel: number[]; setSel: (ids: number[]) => void;
  later: (id: number, v: Partial<Item>) => void; flush: (id?: number) => void; patch: (it: Item | number, v: Partial<Item>) => Promise<void>;
  down: (e: React.PointerEvent, mode: Drag['mode'], it?: Item) => void;
  removeMany: (list: Item[]) => void; openBoard: (it: Item) => void; setDrawing: (id: number | null) => void; view: (it: Item) => void;
  drawDown: (e: React.PointerEvent, it: Item) => void; drawMove: (e: React.PointerEvent, it: Item) => void; drawUp: (it: Item) => void; undoStroke: (it: Item) => void;
  setPen: React.Dispatch<React.SetStateAction<{ c: string; w: number }>>;
  linkBoard: (it: Item) => void; toast: (m: string, k?: 'ok' | 'error') => void; tableGrow: (id: number, t: Table) => void;
}
type Ctx = React.MutableRefObject<CardCtx>;

const colorClass = (it: Item) => (OWN_COLOUR.includes(it.kind) ? 'mb-c-none' : isHex(it.color) ? 'mb-c-custom' : `mb-c-${it.color || 'none'}`);

/** One card. Drawn again only when its own content, place or state changes, so moving one card among hundreds stays smooth. */
const CardView = memo(function CardView({ it, x, y, w, h, z, selected, sole, inCol, lifted, dragging, drop, target, drawing, live, pen, kidCount, boards, boardId, full, ctx }: {
  it: Item; x: number; y: number; w: number; h: number; z: number; selected: boolean; sole: boolean; inCol: boolean; lifted: boolean; dragging: boolean; drop: boolean; target: boolean;
  drawing: boolean; live: string; pen: { c: string; w: number } | null; kidCount: number; boards: Board[]; boardId: number; full: boolean; ctx: Ctx;
}) {
  const c = ctx.current;
  const auto = !it.text && sole;
  const self = useRef<HTMLDivElement>(null);
  // While writing, a card grows so its words are never hidden (it never shrinks by itself; drag the corner for that).
  useLayoutEffect(() => {
    if (!selected || !GROWS.includes(it.kind)) return;
    const el = self.current?.querySelector('.mb-todo, .mb-timeline, .mb-pc-cols, .mb-code-t, textarea.mb-text, .mb-cap') as HTMLElement | null; if (!el) return;
    const extra = el.scrollHeight - el.clientHeight;
    if (extra > 2) ctx.current.later(it.id, { h: Math.min(2400, Math.round(h + extra)) });
  }, [it.text, it.data, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const text = (cls: string, ph: string, label: string, rows?: number) => <textarea className={cls} defaultValue={it.text || ''} placeholder={ph} aria-label={label} rows={rows}
    onFocus={() => ctx.current.setSel([it.id])} onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} autoFocus={auto} />;
  const body = () => {
    switch (it.kind) {
      case 'note': return text('mb-text', it.color === 'clear' ? 'Write text…' : 'Write an idea…', it.color === 'clear' ? 'Text' : 'Idea');
      case 'heading': return <textarea className="mb-text mb-heading" defaultValue={it.text || ''} placeholder="Heading" aria-label="Heading" rows={1} style={{ color: hexOf(it.color) || undefined }}
        onFocus={() => ctx.current.setSel([it.id])} onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} autoFocus={auto} />;
      case 'comment': return <div className={`mb-comment ${it.data.resolved ? 'resolved' : ''}`}>
        <div className="mb-cm-head"><Icon name="comment" size={13} /><span>Comment</span>
          <label title="Mark as dealt with"><input type="checkbox" checked={!!it.data.resolved} onChange={() => ctx.current.patch(it, { data: { ...it.data, resolved: !it.data.resolved } })} />Resolved</label></div>
        {text('mb-text', 'Write a comment…', 'Comment')}
      </div>;
      case 'image': {
        if (!it.image_src) return null;
        const img = <img src={it.image_src} alt={it.text || 'Picture'} draggable={false} decoding="async" />;
        if (!it.data.caption) return img;
        return <figure className="mb-figure"><div className="mb-fig-img">{img}</div>
          <figcaption><textarea className="mb-cap" defaultValue={it.text || ''} placeholder="Title of the picture" aria-label="Picture title" rows={2}
            onFocus={() => ctx.current.setSel([it.id])} onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} /></figcaption></figure>;
      }
      case 'link': return it.url ? <div className="mb-link">
        <div className="mb-link-top"><Icon name="link" size={14} /><span className="mb-host">{host(it.url)}</span></div>
        <a href={it.url} target="_blank" rel="noreferrer noopener" title={it.url}>{it.url}</a>
        <textarea className="mb-text small" defaultValue={it.text || ''} placeholder="Why it matters…" aria-label="Note about the link" onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} /></div> : null;
      case 'todo': {
        const xs = it.data.items || []; const done = xs.filter((t) => t.done).length; const hide = !!it.data.hideDone;
        const set = (n: Todo[]) => ctx.current.later(it.id, { data: { ...it.data, items: n } });
        const tick = (i: number) => ctx.current.patch(it, { data: { ...it.data, items: xs.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) } });
        const focusTask = (n: number) => focusWhen(() => document.querySelectorAll(`[data-card="${it.id}"] .mb-todo-t`), n);
        const shown = xs.map((t, i) => [t, i] as const).filter(([t]) => !hide || !t.done);
        return <div className="mb-todo">
          <div className="mb-todo-head">
            <input className="mb-todo-title" defaultValue={it.text || ''} placeholder="To-do list" aria-label="To-do list title" onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} />
            {xs.length > 0 && <span className="faint num">{done}/{xs.length}</span>}
          </div>
          {xs.length > 0 && <div className="mb-todo-bar" aria-hidden><span style={{ width: `${(done / xs.length) * 100}%` }} /></div>}
          <ul>{shown.map(([t, i], n) => (
            <li key={i} className={t.done ? 'done' : ''}>
              <input type="checkbox" checked={t.done} aria-label={`Done: ${t.t || 'task'}`} onChange={() => tick(i)} />
              <textarea className="mb-todo-t" rows={1} value={t.t} placeholder="Task" aria-label={`Task ${i + 1}`} autoFocus={i === xs.length - 1 && !t.t && sole}
                onChange={(e) => set(xs.map((y, j) => (j === i ? { ...y, t: e.target.value.replace(/\n/g, ' ') } : y)))} onBlur={() => ctx.current.flush(it.id)}
                onKeyDown={(e) => {
                  const swap = (d: number) => { const j = i + d; if (j < 0 || j >= xs.length) return; const m = [...xs]; [m[i], m[j]] = [m[j], m[i]]; set(m); focusTask(n + d); };
                  if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); swap(-1); }
                  else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); swap(1); }
                  else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void tick(i); }
                  else if (e.key === 'Enter') { e.preventDefault(); const m = [...xs]; m.splice(i + 1, 0, { t: '', done: false }); flushSync(() => set(m)); focusTask(n + 1); }
                  else if (e.key === 'Backspace' && !t.t && xs.length > 1) { e.preventDefault(); set(xs.filter((_, j) => j !== i)); focusTask(n - 1); }
                  else if (e.key === 'ArrowDown') { e.preventDefault(); focusTask(n + 1); }
                  else if (e.key === 'ArrowUp' && n > 0) { e.preventDefault(); focusTask(n - 1); }
                }} />
              <button type="button" className="mb-todo-x" aria-label={`Remove task ${i + 1}`} title="Remove this task" onClick={() => { const m = xs.filter((_, j) => j !== i); ctx.current.patch(it, { data: { ...it.data, items: m.length ? m : [{ t: '', done: false }] } }); }}>×</button>
            </li>))}</ul>
          <div className="mb-todo-foot">
            <button type="button" className="linkbtn mb-todo-add" onClick={() => { set([...xs, { t: '', done: false }]); focusTask(-1); }}>+ Add a task</button>
            {done > 0 && <button type="button" className="linkbtn mb-todo-add" onClick={() => ctx.current.patch(it, { data: { ...it.data, hideDone: !hide } })}>{hide ? `Show ${done} done` : 'Hide done'}</button>}
          </div>
        </div>;
      }
      case 'table': return <div className="mb-table-wrap">
        <input className="mb-table-title" defaultValue={it.text || ''} placeholder="Table" aria-label="Table title" onFocus={() => ctx.current.setSel([it.id])} onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} />
        <TableGrid id={it.id} data={it.data} autoFocus={auto && !Object.keys(it.data.cells || {}).length && !it.data.rows?.length}
          onSave={(d, later) => (later ? ctx.current.later(it.id, { data: d }) : void ctx.current.patch(it.id, { data: d }))}
          onGrow={(t) => ctx.current.tableGrow(it.id, t)} onFocus={() => { if (!ctx.current.sel.includes(it.id) || ctx.current.sel.length > 1) ctx.current.setSel([it.id]); }} />
      </div>;
      case 'column': return <div className="mb-col-head"><input defaultValue={it.text || ''} placeholder="Column" aria-label="Column title" onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} autoFocus={auto} />
        <span className="faint num" title={`${kidCount} card${kidCount === 1 ? '' : 's'}`}>{kidCount}</span>{kidCount === 0 && <div className="mb-col-empty">Drag cards here</div>}</div>;
      case 'board': {
        const tgt = boards.find((b) => b.id === it.data.board_id);
        if (it.data.board_id && !tgt && boards.length) return <div className="mb-board pick"><Icon name="boards" size={26} /><span className="faint">The linked board was deleted.</span><button type="button" className="linkbtn" onClick={() => ctx.current.patch(it, { data: { board_id: null } })}>Link another board</button></div>;
        return tgt ? (
          <button type="button" className="mb-board" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ctx.current.openBoard(it); } }} title="Double-click to open">
            <Icon name="boards" size={30} /><span className="t">{tgt.title}</span><span className="faint" style={{ fontSize: 12 }}>{tgt.items} card{tgt.items === 1 ? '' : 's'} · double-click to open</span>
          </button>
        ) : (
          <div className="mb-board pick">
            <Icon name="boards" size={26} />
            <select className="select" value="" aria-label="Board to open from this card" onChange={(e) => { if (e.target.value) void ctx.current.patch(it, { data: { board_id: Number(e.target.value) } }); }}>
              <option value="">Choose a board…</option>
              {boards.filter((b) => b.id !== boardId).map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
            <button type="button" className="linkbtn" disabled={full} title={full ? `All ${BOARD_LIMIT} infinite boards are in use` : undefined} onClick={() => ctx.current.linkBoard(it)}>or make a new board</button>
          </div>
        );
      }
      case 'swatch': return <div className="mb-swatch">
        <label className="chip" style={{ background: it.color || '#8a3ffc' }} title="Change the colour"><input type="color" value={it.color || '#8a3ffc'} aria-label="Swatch colour" onChange={(e) => ctx.current.later(it.id, { color: e.target.value })} onBlur={() => ctx.current.flush(it.id)} /></label>
        <input className="mb-sw-name" defaultValue={it.text || ''} placeholder="Name" aria-label="Colour name" onChange={(e) => ctx.current.later(it.id, { text: e.target.value })} onBlur={() => ctx.current.flush(it.id)} />
        <button type="button" className="mb-hex num" title="Copy the colour code" onClick={() => { void navigator.clipboard.writeText((it.color || '').toUpperCase()).then(() => ctx.current.toast(`${(it.color || '').toUpperCase()} copied`, 'ok')).catch(() => ctx.current.toast('Could not copy the colour code', 'error')); }}>{(it.color || '').toUpperCase()}</button>
      </div>;
      case 'sketch': return <>
        <svg className={`mb-sketch ${drawing ? 'on' : ''}`} viewBox={`0 0 ${it.data.vw || 320} ${it.data.vh || 240}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={drawing ? 'Sketch: drawing' : 'Sketch'}
          onPointerDown={(e) => ctx.current.drawDown(e, it)} onPointerMove={(e) => ctx.current.drawMove(e, it)} onPointerUp={() => ctx.current.drawUp(it)} onPointerCancel={() => ctx.current.drawUp(it)}>
          {(it.data.paths || []).map((p, i) => <path key={i} d={p.d} stroke={p.c} strokeWidth={p.w} fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
          {drawing && live && pen && <path d={live} stroke={pen.c} strokeWidth={pen.w} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        {!drawing && !(it.data.paths || []).length && <div className="mb-sketch-hint">Double-click to draw</div>}
      </>;
      default: return (EXTRA_KINDS as readonly string[]).includes(it.kind) ? <ExtraCard it={it} x={{
        later: (v) => ctx.current.later(it.id, v as Partial<Item>), patch: (v) => void ctx.current.patch(it.id, v as Partial<Item>), flush: () => ctx.current.flush(it.id),
        select: () => { if (!ctx.current.sel.includes(it.id)) ctx.current.setSel([it.id]); }, toast: ctx.current.toast, hex: hexOf(it.color), auto,
      }} /> : null;
    }
  };
  const cls = ['mb-card', `k-${it.kind}`, colorClass(it), it.kind === 'image' && it.data.caption ? 'k-figure' : '', selected ? 'sel' : '', inCol ? 'in-col' : '', lifted ? 'lifted' : '', dragging ? 'dragging' : '', drop ? 'drop' : '', target ? 'link-target' : '', drawing ? 'drawing' : '', it.kind === 'comment' && it.data.resolved ? 'resolved' : ''].filter(Boolean).join(' ');
  return (
    <div ref={self} data-card={it.id} className={cls} style={{ left: x, top: y, width: w, height: h, zIndex: z, ...(isHex(it.color) && it.kind !== 'swatch' ? { '--mbc': it.color } as React.CSSProperties : null) }}
      onDoubleClick={(e) => { if (it.kind === 'sketch') { e.stopPropagation(); c.setDrawing(it.id); } else if (it.kind === 'board' && it.data.board_id) { e.stopPropagation(); c.openBoard(it); } else if (it.kind === 'image' && it.image_src && !(e.target as HTMLElement).closest('figcaption')) { e.stopPropagation(); c.view(it); } }}
      onPointerDown={(e) => { if ((e.target as HTMLElement).closest('textarea, input, a, button, select, label, .mb-sketch.on, .mb-grid')) { if (!ctx.current.sel.includes(it.id)) ctx.current.setSel([it.id]); e.stopPropagation(); return; } ctx.current.down(e, 'move', it); }}>
      <div className="mb-grip" title="Drag to move">
        <button type="button" className="mb-x" aria-label="Remove card" onClick={() => void ctx.current.removeMany([it])}>×</button>
      </div>
      {body()}
      <span className="mb-size" onPointerDown={(e) => ctx.current.down(e, 'size', it)} aria-hidden />
    </div>
  );
});

/** A line or arrow: straight or bent, solid, dashed or dotted, with a head at either end; its ends can join cards. */
const LineView = memo(function LineView({ it, x1, y1, x2, y2, cx, cy, mx, my, z, selected, joinedA, joinedB, ctx }: {
  it: Item; x1: number; y1: number; x2: number; y2: number; cx: number; cy: number; mx: number; my: number; z: number; selected: boolean; joinedA: boolean; joinedB: boolean; ctx: Ctx;
}) {
  const sw = it.data.width ?? 2.5; const pad = 16 + sw * 2;
  const ox = Math.min(x1, x2, mx) - pad; const oy = Math.min(y1, y2, my) - pad;
  const W = Math.max(x1, x2, mx) - ox + pad; const H = Math.max(y1, y2, my) - oy + pad;
  const L = (v: number, o: number) => Math.round((v - o) * 10) / 10;
  const bent = !!it.data.bend;
  const d = bent ? `M${L(x1, ox)} ${L(y1, oy)} Q${L(cx, ox)} ${L(cy, oy)} ${L(x2, ox)} ${L(y2, oy)}` : `M${L(x1, ox)} ${L(y1, oy)} L${L(x2, ox)} ${L(y2, oy)}`;
  const color = hexOf(it.color) || 'var(--text-2)';
  const head = 6 + sw * 2.2;
  const dash = it.data.dash === 'dash' ? `${sw * 3.2} ${sw * 2.4}` : it.data.dash === 'dot' ? `0.01 ${sw * 2.4}` : undefined;
  const label = `${it.data.arrow || it.data.start ? 'Arrow' : 'Line'}${joinedA || joinedB ? ' joining cards' : ''}`;
  return (
    <div data-card={it.id} className={`mb-line ${selected ? 'sel' : ''}`} style={{ left: ox, top: oy, width: W, height: H, zIndex: z }}>
      <svg width={W} height={H} aria-label={label} role="img">
        <defs><marker id={`ah${it.id}`} viewBox="0 0 10 10" refX="7" refY="5" markerUnits="userSpaceOnUse" markerWidth={head} markerHeight={head} orient="auto-start-reverse"><path d="M0 0.5 10 5 0 9.5z" style={{ fill: color }} /></marker></defs>
        <path d={d} className="hit" fill="none" style={{ strokeWidth: Math.max(16, sw + 12) }} onPointerDown={(e) => ctx.current.down(e, 'move', it)} />
        <path d={d} fill="none" style={{ stroke: color }} strokeWidth={sw} strokeLinecap="round" strokeDasharray={dash} markerEnd={it.data.arrow ? `url(#ah${it.id})` : undefined} markerStart={it.data.start ? `url(#ah${it.id})` : undefined} pointerEvents="none" />
      </svg>
      {selected && <>
        <span className={`mb-end ${joinedA ? 'joined' : ''}`} style={{ left: x1 - ox - 6, top: y1 - oy - 6 }} onPointerDown={(e) => ctx.current.down(e, 'start', it)} title="Drag onto a card to join it" aria-hidden />
        <span className={`mb-end ${joinedB ? 'joined' : ''}`} style={{ left: x2 - ox - 6, top: y2 - oy - 6 }} onPointerDown={(e) => ctx.current.down(e, 'end', it)} title="Drag onto a card to join it" aria-hidden />
        <span className="mb-bend" style={{ left: mx - ox - 6, top: my - oy - 6 }} onPointerDown={(e) => ctx.current.down(e, 'bend', it)}
          onDoubleClick={(e) => { e.stopPropagation(); void ctx.current.patch(it, { data: { ...it.data, bend: 0 } }); }} title="Drag to bend the line; double-click to straighten" aria-hidden />
      </>}
    </div>
  );
});

/** The board's colours, a text-only choice for notes and headings, and any other colour. */
function ColorChoice({ list, onPick, onAny, onAnyDone, menu }: { list: Item[]; onPick: (c: string) => void; onAny: (hex: string) => void; onAnyDone: () => void; menu?: boolean }) {
  const all = (c: string) => list.length > 0 && list.every((n) => n.color === c);
  const clear = list.every((n) => n.kind === 'note' || n.kind === 'heading');
  const custom = list.length > 0 && list.every((n) => isHex(n.color)) ? list[0].color! : '';
  const role = menu ? 'menuitemradio' : 'radio';
  return (
    <div className={menu ? 'mi-colors' : 'mb-colors'} role={menu ? 'group' : 'radiogroup'} aria-label="Colour">
      {[...COLORS, ...(clear ? ['clear'] : [])].map((c) => (
        <button key={c} type="button" role={role} aria-checked={all(c)} aria-label={c === 'clear' ? 'Text only (no background)' : `Colour ${c}`} title={c === 'clear' ? 'Text only' : c}
          className={`mb-sw mb-c-${c} ${all(c) ? 'on' : ''}`} style={c === 'clear' ? undefined : { background: LINE_HEX[c] }} onClick={() => onPick(c)} />))}
      <label className={`mb-sw mb-sw-any ${custom ? 'on' : ''}`} title="Any colour" style={custom ? { background: custom } : undefined}>
        <input type="color" value={custom || hexOf(list[0]?.color) || '#8a3ffc'} aria-label="Any colour" onChange={(e) => onAny(e.target.value)} onBlur={onAnyDone} />
      </label>
    </div>
  );
}

const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
type View = { x: number; y: number; s: number };
const readView = (id?: string): View => { try { const v = JSON.parse(localStorage.getItem(`moodboard-view-${id}`) || ''); if (Number.isFinite(v.x) && Number.isFinite(v.y) && v.s > 0) return v; } catch { /* none kept */ } return { x: 40, y: 40, s: 1 }; };

/** One board: an endless canvas with a tool rail (click or drag a tool onto the board), right-click menus,
 *  columns that hold cards, lines that join cards, multi-select, copy and paste between boards, and saving as you go.
 *  Panning and zooming move the board directly (no re-drawing of cards), and cards are drawn again only when they change. */
export function MoodboardPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useApp();
  const [board, setBoard] = useState<Board | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState('');
  const [sel, setSel] = useState<number[]>([]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [viewing, setViewing] = useState<Item | null>(null);
  const [picking, setPicking] = useState(false);
  const [save, setSave] = useState<SaveState>('saved');
  const [loose, setLoose] = useState<Set<number>>(new Set()); // cards being dragged out of (or into) a column
  const [dragging, setDragging] = useState<Set<number>>(new Set());
  const [dropCol, setDropCol] = useState<number | null>(null);
  const [linkTarget, setLinkTarget] = useState<number | null>(null);
  const [wire, setWire] = useState<{ from: number; x: number; y: number } | null>(null);
  const [drawing, setDrawing] = useState<number | null>(null);
  const [pen, setPen] = useState({ c: PENS[0], w: 3 });
  const [live, setLive] = useState<string>('');
  const [binOpen, setBinOpen] = useState(false);
  const viewRef = useRef<View>(readView(id));
  const [, setViewTick] = useState(0);
  const view = viewRef.current;
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const fileAt = useRef<{ x: number; y: number; parent?: number | null; caption?: boolean } | null>(null);
  const pasteAt = useRef<{ x: number; y: number } | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const pasteRun = useRef(0);
  const clickRun = useRef(0);
  const drag = useRef<Drag | null>(null);
  const dropRef = useRef<number | null>(null);
  const linkRef = useRef<number | null>(null);
  const toolDrag = useRef<{ tool: ToolId; sx: number; sy: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ tool: ToolId; x: number; y: number } | null>(null);
  const stroke = useRef<{ id: number; pts: number[][] } | null>(null);
  const itemsRef = useRef(items); itemsRef.current = items;
  const { pos, kids, lines } = useMemo(() => layout(items, loose), [items, loose]);
  const posRef = useRef(pos); posRef.current = pos;
  const linesRef = useRef(lines); linesRef.current = lines;

  // ── The view: panning and zooming write straight to the board's transform on the next frame; the page catches up
  //    (zoom figure, saved place) once the movement settles. Fit and the zoom keys glide; a flung pan coasts to a stop.
  const paintFrame = useRef(0); const settle = useRef(0); const glide = useRef(0);
  const paint = () => {
    paintFrame.current = 0; const v = viewRef.current;
    if (layer.current) layer.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    const st = stage.current; if (st) { st.style.backgroundPosition = `${v.x}px ${v.y}px`; st.style.backgroundSize = `${28 * v.s}px ${28 * v.s}px`; }
  };
  const setView = useCallback((next: View | ((v: View) => View)) => {
    viewRef.current = typeof next === 'function' ? next(viewRef.current) : next;
    if (!paintFrame.current) paintFrame.current = requestAnimationFrame(paint);
    stage.current?.classList.add('moving');
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      stage.current?.classList.remove('moving'); setViewTick((t) => t + 1);
      try { localStorage.setItem(`moodboard-view-${id}`, JSON.stringify(viewRef.current)); } catch { /* ignore */ }
    }, 180);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopGlide = () => { cancelAnimationFrame(glide.current); glide.current = 0; };
  /** Move the view smoothly to where `at(k)` says, k going from 0 to 1 (eased), in about a quarter of a second. */
  const glideTo = (at: (k: number) => View, ms = 260) => {
    stopGlide();
    if (reducedMotion()) { setView(at(1)); return; }
    const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setView(at(1 - Math.pow(1 - k, 3))); glide.current = k < 1 ? requestAnimationFrame(step) : 0; };
    glide.current = requestAnimationFrame(step);
  };
  useEffect(() => () => { stopGlide(); cancelAnimationFrame(paintFrame.current); window.clearTimeout(settle.current); }, []);

  // ── Saving: every change is sent at once (typing after a short pause), one request at a time per card, kept for Retry on failure.
  const chains = useRef(new Map<number, Promise<void>>());
  const failed = useRef(new Map<number, Partial<Item>>());
  const timers = useRef(new Map<number, { t: number; v: Partial<Item> }>());
  const inFlight = useRef(0);
  const refreshSave = () => setSave(failed.current.size ? 'error' : inFlight.current || timers.current.size ? 'saving' : 'saved');
  const send = useCallback((itemId: number, v: Partial<Item>) => {
    inFlight.current++; refreshSave();
    stashPut(Number(id), itemId, v);
    const run = (chains.current.get(itemId) || Promise.resolve()).then(async () => {
      try {
        await api.patch(`/moodboards/items/${itemId}`, v);
        stashDone(itemId, v);
        const f = failed.current.get(itemId);
        if (f) { for (const k of Object.keys(v)) delete (f as Record<string, unknown>)[k]; if (!Object.keys(f).length) failed.current.delete(itemId); }
      } catch (e) {
        if ((e as { status?: number }).status === 404) { failed.current.delete(itemId); stashDrop([itemId]); return; } // the card was removed meanwhile
        failed.current.set(itemId, { ...failed.current.get(itemId), ...v });
        toast(`Not saved: ${(e as Error).message}. Use Retry or Ctrl+S.`, 'error');
      } finally { inFlight.current--; refreshSave(); }
    });
    chains.current.set(itemId, run);
    return run;
  }, [toast]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = useCallback((it: Item | number, v: Partial<Item>) => { const k = typeof it === 'number' ? it : it.id; setItems((xs) => xs.map((x) => (x.id === k ? { ...x, ...v } : x))); return send(k, v); }, [send]);
  const flush = useCallback((itemId?: number) => {
    for (const [k, p] of [...timers.current]) { if (itemId != null && k !== itemId) continue; window.clearTimeout(p.t); timers.current.delete(k); void send(k, p.v); }
    refreshSave();
  }, [send]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Typing: shown at once, saved after a short pause (or when leaving the field, the board or the window). */
  const later = (itemId: number, v: Partial<Item>) => {
    setItems((xs) => xs.map((x) => (x.id === itemId ? { ...x, ...v } : x)));
    const old = timers.current.get(itemId); if (old) window.clearTimeout(old.t);
    timers.current.set(itemId, { v: { ...old?.v, ...v }, t: window.setTimeout(() => flush(itemId), 500) }); refreshSave();
    stashPut(Number(id), itemId, v); // kept on this computer at once, before the pause
  };
  const saveAll = useCallback(async (announce = false) => {
    flush();
    for (const [k, v] of [...failed.current]) { failed.current.delete(k); void send(k, v); }
    await Promise.all([...chains.current.values()]);
    if (announce) toast(failed.current.size ? 'Some changes are still not saved' : 'Board saved', failed.current.size ? 'error' : 'ok');
  }, [flush, send, toast]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (timers.current.size) flush();
      if (inFlight.current || failed.current.size) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', before);
    return () => { window.removeEventListener('beforeunload', before); flush(); };
  }, [flush]);

  const loadBoards = () => api.get<Board[]>('/moodboards').then(setBoards).catch(() => {});
  const reload = () => api.get<{ board: Board; items: Item[] }>(`/moodboards/${id}`).then((d) => { setBoard(d.board); setItems(d.items.map(norm)); });
  useEffect(() => {
    setBoard(null); setSel([]); setMenu(null); setError(''); setDrawing(null); setLoose(new Set()); setDragging(new Set()); setWire(null);
    stopGlide(); viewRef.current = readView(id); setViewTick((t) => t + 1);
    const pending = Object.entries(readStash()).filter(([, e]) => e.board === Number(id));
    (async () => {
      if (pending.length) {
        let n = 0;
        for (const [k, e] of pending) {
          try { await api.patch(`/moodboards/items/${k}`, e.v); n++; stashDone(Number(k), e.v as Partial<Item>); }
          catch (err) { if ((err as { status?: number }).status === 404) stashDrop([Number(k)]); }
        }
        if (n) toast(`Recovered ${n} change${n === 1 ? '' : 's'} that had not been saved before the app closed`, 'ok');
      }
      await reload();
    })().catch((e) => setError(e.message));
    void loadBoards();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toBoard = (cx: number, cy: number) => { const r = stage.current!.getBoundingClientRect(); const v = viewRef.current; return { x: (cx - r.left - v.x) / v.s, y: (cy - r.top - v.y) / v.s }; };
  const center = () => { const r = stage.current!.getBoundingClientRect(); const n = (clickRun.current++ % 8) * 22; return toBoard(r.left + r.width / 2 - 120 + n, r.top + r.height / 2 - 80 + n); };
  /** The nearest empty place to the middle of the view for a new card of this size, so clicked tools never cover other cards. */
  const freeSpot = (w: number, h: number) => {
    const r = stage.current!.getBoundingClientRect(); const c = toBoard(r.left + r.width / 2, r.top + r.height / 2);
    const boxes = [...posRef.current.values()]; const gap = 16;
    const clear = (x: number, y: number) => boxes.every((b) => x + w + gap <= b.x || b.x + b.w + gap <= x || y + h + gap <= b.y || b.y + b.h + gap <= y);
    const x0 = Math.round(c.x - w / 2); const y0 = Math.round(c.y - h / 2);
    for (let ring = 0; ring < 30; ring++) {
      const d = ring * 40;
      for (const [dx, dy] of ring === 0 ? [[0, 0]] : [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d], [d * 2, 0], [-d * 2, 0]]) if (clear(x0 + dx, y0 + dy)) return { x: x0 + dx, y: y0 + dy };
    }
    return center();
  };
  const here = () => pasteAt.current || pointer.current || center();
  const zAt = (it: Item) => (it.parent_id != null && !loose.has(it.id) ? (itemsRef.current.find((c) => c.id === it.parent_id)?.z ?? 0) + 1 : it.z);
  /** The column under a point of the board (not counting the cards being moved). */
  const columnAt = (p: { x: number; y: number }, skip: Set<number> = new Set()) => {
    const cols = itemsRef.current.filter((c) => c.kind === 'column' && !skip.has(c.id)).sort((a, b) => b.z - a.z);
    return cols.find((c) => { const b = posRef.current.get(c.id); return b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }) || null;
  };
  /** The top card under a point (lines aside), for joining a line to it. */
  const cardAt = (p: { x: number; y: number }, skip: number | null) => {
    const xs = itemsRef.current.filter((c) => c.kind !== 'line' && c.id !== skip).sort((a, b) => zAt(b) - zAt(a));
    return xs.find((c) => { const b = posRef.current.get(c.id); return b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }) || null;
  };
  const endOf = (col: number) => Math.max(0, ...itemsRef.current.filter((x) => x.parent_id === col).map((x) => x.y + 10));

  async function add(v: Partial<Item> & { kind: Kind }) {
    try {
      const it = norm(await api.post<Item>(`/moodboards/${id}/items`, { w: 240, h: v.kind === 'image' ? 200 : 160, ...v }));
      setItems((xs) => [...xs, it]); setSel([it.id]); dataChanged(); return it;
    } catch (e) { toast((e as Error).message, 'error'); return null; }
  }
  async function addMany(cards: CardData[]) {
    try {
      const made = (await api.post<Item[]>(`/moodboards/${id}/items/batch`, { items: cards })).map(norm);
      setItems((xs) => [...xs, ...made]); setSel(made.filter((m) => m.parent_id == null).map((m) => m.id)); dataChanged(); return made;
    } catch (e) { toast((e as Error).message, 'error'); return []; }
  }
  async function addPictures(files: File[], at?: { x: number; y: number; parent?: number | null; caption?: boolean }) {
    let p: { x: number; y: number; parent?: number | null; caption?: boolean } = at || center();
    const pics = files.filter((x) => x.type.startsWith('image/'));
    if (!pics.length && files.length) { toast('Only pictures can be dropped on the board', 'error'); return; }
    for (const f of pics) {
      try {
        const s = await storePicture(f, f.name); const w = Math.max(160, Math.min(360, s.width || 280)); const h = s.width && s.height ? Math.round((w * s.height) / s.width) : 220;
        await add({ kind: 'image', image_src: s.src, text: f.name.replace(/\.[a-z0-9]+$/i, ''), x: p.x, y: p.parent ? endOf(p.parent) : p.y, w, h: h + (p.caption ? CAPTION_H : 0), parent_id: p.parent ?? null, data: { ...(s.width && s.height ? { ar: s.width / s.height } : null), ...(p.caption ? { caption: true } : null) } });
        p = { ...p, x: p.x + 30, y: p.y + 30 };
      } catch (e) { toast((e as Error).message, 'error'); }
    }
  }
  const addLink = async (at: { x: number; y: number }, parent: number | null = null) => {
    let u = await askText('Link address', 'https://');
    if (u === null) return;
    u = u.trim(); if (/^www\./i.test(u)) u = `https://${u}`;
    if (!/^https?:\/\/\S+\.\S+/i.test(u)) { toast('Give a full web address, such as https://example.org', 'error'); return; }
    void add({ kind: 'link', url: u, x: at.x, y: parent ? endOf(parent) : at.y, parent_id: parent });
  };
  /** Use a tool at a point of the board (inside a column when dropped on one). */
  async function applyTool(tool: ToolId, at: { x: number; y: number }, viaDrop = false) {
    const col = viaDrop && !['column', 'line'].includes(tool) ? columnAt(at) : null;
    const parent = col ? col.id : null;
    if (at === CLICKED && (tool === 'picture' || tool === 'figure' || tool === 'link')) at = freeSpot(tool === 'link' ? 240 : 300, tool === 'link' ? 160 : 220);
    if (tool === 'picture' || tool === 'figure') { fileAt.current = { ...at, parent, caption: tool === 'figure' }; file.current?.click(); return; }
    if (tool === 'link') { void addLink(at, parent); return; }
    const pre = PRESETS[tool];
    const spot = at === CLICKED ? freeSpot(pre.w ?? 240, tool === 'line' ? 30 : pre.h ?? 160) : at;
    const p = { x: Math.round(spot.x - (viaDrop ? 20 : 0)), y: parent ? endOf(parent) : Math.round(spot.y - (viaDrop ? 20 : 0)), parent_id: parent };
    const made = await add({ ...pre, ...p });
    if (made && tool === 'sketch') setDrawing(made.id);
    if (made && tool === 'frame') { const low = Math.min(0, ...itemsRef.current.filter((x) => x.id !== made.id).map((x) => x.z)); void patch(made.id, { z: low - 1 }); } // behind the cards it holds
  }

  const selectedItems = () => itemsRef.current.filter((x) => sel.includes(x.id));
  /** A line as it is drawn now: its ends where they show (so a copy without the joined cards keeps its place). */
  const lineNow = (it: Item): Pick<Item, 'x' | 'y'> & { data: Data } => {
    const g = linesRef.current.get(it.id); if (!g) return it;
    return { x: Math.round(g.x1), y: Math.round(g.y1), data: { ...it.data, dx: Math.round(g.x2 - g.x1), dy: Math.round(g.y2 - g.y1) } };
  };
  const card = (it: Item, extra?: Partial<CardData>): CardData => {
    const b = posRef.current.get(it.id); const v = { ...it, ...timers.current.get(it.id)?.v };
    return { kind: v.kind, x: b?.x ?? v.x, y: b?.y ?? v.y, w: b?.w ?? v.w, h: v.h, color: v.color, text: v.text, image_src: v.image_src, url: v.url, data: v.data, ref: `c${it.id}`, ...extra };
  };
  /** The chosen cards as data: a chosen column brings its cards along; a line keeps joining the cards copied with it. */
  const cardsOf = (list: Item[]): CardData[] => {
    const out: CardData[] = []; const ids = new Set(list.map((x) => x.id));
    for (const it of list) if (it.kind === 'column') for (const k of itemsRef.current) if (k.parent_id === it.id) ids.add(k.id);
    for (const it of list) {
      if (it.parent_id != null && list.some((c) => c.id === it.parent_id)) continue;
      if (it.kind === 'column') {
        out.push({ ...card(it), h: it.h });
        for (const k of itemsRef.current.filter((x) => x.parent_id === it.id).sort((a, b) => a.y - b.y)) out.push({ ...card(k), w: k.w, y: k.y, parent_ref: `c${it.id}` });
      } else if (it.kind === 'line') {
        const n = lineNow(it); const d: Data = { ...n.data };
        for (const k of ['from', 'to'] as const) { const t = d[k]; delete d[k]; if (t != null && ids.has(t)) d[`${k}_ref`] = `c${t}`; }
        out.push({ ...card(it), x: n.x, y: n.y, w: it.w, data: d });
      } else out.push(card(it));
    }
    return out;
  };
  async function removeMany(list: Item[]) {
    if (!list.length) return;
    const ids = list.map((x) => x.id);
    const homes = itemsRef.current.filter((x) => x.parent_id != null && ids.includes(x.parent_id) && !ids.includes(x.id)).map((x) => ({ id: x.id, parent_id: x.parent_id, y: x.y }));
    // Lines joined to a removed card stay where they show (and join it again if it is brought back).
    for (const l of itemsRef.current) if (l.kind === 'line' && !ids.includes(l.id) && ((l.data.from != null && ids.includes(l.data.from)) || (l.data.to != null && ids.includes(l.data.to)))) { const n = lineNow(l); void patch(l, { x: n.x, y: n.y, data: n.data }); }
    // Unsaved typing in a removed card is saved first, so Undo or Recently removed brings back the latest text.
    const unsaved = list.map((it) => [it.id, { ...failed.current.get(it.id), ...timers.current.get(it.id)?.v }] as const).filter(([, v]) => Object.keys(v).length);
    for (const k of ids) { const t = timers.current.get(k); if (t) { window.clearTimeout(t.t); timers.current.delete(k); } failed.current.delete(k); }
    setItems((xs) => xs.filter((x) => !ids.includes(x.id))); setSel([]); refreshSave();
    for (const [k, v] of unsaved) await api.patch(`/moodboards/items/${k}`, v).catch(() => {});
    stashDrop(ids);
    if (drawing != null && ids.includes(drawing)) setDrawing(null);
    try {
      for (const k of ids) await api.del(`/moodboards/items/${k}`);
      if (homes.length) await reload();
      dataChanged();
      toast(list.length === 1 ? 'Card removed' : `${list.length} cards removed`, 'ok', [{ label: 'Undo', run: () => { void (async () => {
        await api.post('/moodboards/items/restore', { ids });
        for (const h of homes) await api.patch(`/moodboards/items/${h.id}`, { parent_id: h.parent_id, y: h.y });
        await reload(); setSel(ids); dataChanged();
      })().catch((e) => toast((e as Error).message, 'error')); } }]);
    } catch (e) { toast((e as Error).message, 'error'); void reload(); }
  }
  // Paste cards: the group keeps its layout, placed where asked (repeated pastes step down and right).
  async function pasteCards(cards: CardData[], at: { x: number; y: number }) {
    if (!cards.length) return;
    const top = cards.filter((c) => c.parent_ref == null);
    const minX = Math.min(...top.map((c) => c.x)); const minY = Math.min(...top.map((c) => c.y));
    const step = 24 * pasteRun.current++;
    await addMany(cards.map((c) => (c.parent_ref != null ? c : { ...c, x: Math.round(at.x + c.x - minX + step), y: Math.round(at.y + c.y - minY + step) })));
  }
  const duplicate = () => { const list = selectedItems(); if (!list.length) return; void addMany(cardsOf(list).map((c) => (c.parent_ref != null ? c : { ...c, x: c.x + 24, y: c.y + 24 }))); };
  const toFront = () => { let top = Math.max(0, ...itemsRef.current.map((x) => x.z)); for (const it of selectedItems()) void patch(it, { z: ++top }); };
  const toBack = () => { let low = Math.min(0, ...itemsRef.current.map((x) => x.z)); for (const it of [...selectedItems()].reverse()) void patch(it, { z: --low }); };
  const takeOut = (it: Item) => { const b = posRef.current.get(it.id); const col = itemsRef.current.find((c) => c.id === it.parent_id); void patch(it, { parent_id: null, x: Math.round(col ? col.x + col.w + 24 : b?.x ?? it.x), y: Math.round(b?.y ?? it.y), w: Math.round(b?.w ?? it.w) }); };
  const editText = (it: Item) => {
    setMenu(null);
    if (it.kind === 'sketch') { setDrawing(it.id); return; }
    window.setTimeout(() => (document.querySelector(`[data-card="${it.id}"] textarea, [data-card="${it.id}"] input:not([type=checkbox]):not([type=color]), [data-card="${it.id}"] select`) as HTMLElement | null)?.focus(), 0);
  };
  const openBoard = (it: Item) => { if (it.data.board_id) navigate(`/moodboard/${it.data.board_id}`); else editText(it); };
  /** Change the chosen tables: add or take away a row or column, or turn the header row on or off. */
  /** A table card grows with its table (to a comfortable size, then the table scrolls inside it). */
  const tableGrow = (cardId: number, t: Table) => {
    const it = itemsRef.current.find((x) => x.id === cardId); if (!it) return;
    const f = tableFit(t); const v: Partial<Item> = {};
    if (it.parent_id == null && f.w > it.w) v.w = f.w;
    if (f.h > it.h) v.h = f.h;
    if (Object.keys(v).length) void patch(it.id, v);
  };
  const latestTable = (it: Item) => tableOf((timers.current.get(it.id)?.v.data as Data | undefined) || it.data);
  const tableOp = (op: TableOp) => {
    for (const it of selectedItems().filter((x) => x.kind === 'table')) {
      const t = latestTable(it); flush(it.id);
      const cur = tableCursor.get(it.id) || { r0: t.nr - 1, c0: t.nc - 1, r1: t.nr - 1, c1: t.nc - 1 };
      const n = tableEdit(t, op, cur);
      if (n === t) { toast(`A table holds up to ${T_MAX.toLocaleString()} rows and ${T_MAX.toLocaleString()} columns`, 'error'); continue; }
      void patch(it, { data: tableData(n) as Data }); tableGrow(it.id, n);
    }
  };
  /** Set the number of rows and columns at once (up to 10,000 each). */
  const tableSize = async () => {
    const list = selectedItems().filter((x) => x.kind === 'table'); if (!list.length) return;
    const t0 = latestTable(list[0]);
    const v = await askText('Rows × columns', `${t0.nr} × ${t0.nc}`, `Up to ${T_MAX.toLocaleString()} rows and ${T_MAX.toLocaleString()} columns, for example 100 × 12. Cells outside a smaller size are removed.`);
    if (v == null) return;
    const m = /^\s*([\d,]+)\s*[x×*,\s]\s*([\d,]+)\s*$/i.exec(v);
    if (!m) { toast('Write the size as rows × columns, for example 100 × 12', 'error'); return; }
    const nr = Number(m[1].replace(/,/g, '')); const nc = Number(m[2].replace(/,/g, ''));
    if (!(nr >= 1 && nc >= 1)) { toast('A table needs at least one row and one column', 'error'); return; }
    if (nr > T_MAX || nc > T_MAX) { toast(`A table holds up to ${T_MAX.toLocaleString()} rows and ${T_MAX.toLocaleString()} columns`, 'error'); return; }
    for (const it of list) {
      const t = latestTable(it); flush(it.id);
      const cells: Record<string, string> = {}; let lost = 0;
      for (const [k, x] of Object.entries(t.cells)) { const [r, c] = k.split(':').map(Number); if (r < nr && c < nc) cells[k] = x; else lost++; }
      if (lost && !window.confirm(`${lost} filled cell${lost === 1 ? '' : 's'} lie outside ${nr} × ${nc} and will be removed. Continue?`)) continue;
      const n: Table = { ...t, nr, nc, cells, cw: Object.fromEntries(Object.entries(t.cw).filter(([c]) => Number(c) < nc)) };
      void patch(it, { data: tableData(n) as Data }); tableGrow(it.id, n);
    }
  };
  const toggleCaption = () => { for (const it of selectedItems().filter((x) => x.kind === 'image')) { const on = !it.data.caption; void patch(it, { data: { ...it.data, caption: on }, h: Math.max(60, it.h + (on ? CAPTION_H : -CAPTION_H)) }); if (on) editText(it); } };
  const todoOp = (op: 'hide' | 'clear' | 'all') => {
    for (const it of selectedItems().filter((x) => x.kind === 'todo')) {
      const xs = it.data.items || [];
      if (op === 'hide') void patch(it, { data: { ...it.data, hideDone: !it.data.hideDone } });
      else if (op === 'all') { const every = xs.every((t) => t.done); void patch(it, { data: { ...it.data, items: xs.map((t) => ({ ...t, done: !every })) } }); }
      else { const left = xs.filter((t) => !t.done); void patch(it, { data: { ...it.data, items: left.length ? left : [{ t: '', done: false }] } }); }
    }
  };
  /** Change the chosen lines: arrow heads, style, thickness, bend. */
  const lineSet = (v: Partial<Data>) => { for (const it of selectedItems().filter((x) => x.kind === 'line')) void patch(it, { data: { ...it.data, ...v } }); };
  const paint1 = (c: string) => { for (const n of selectedItems().filter((x) => TINTABLE.includes(x.kind))) void patch(n, { color: c }); };
  const paintAny = (c: string) => { for (const n of selectedItems().filter((x) => TINTABLE.includes(x.kind))) later(n.id, { color: c }); };

  // Copy, cut and paste go through the system clipboard: cards paste as cards on any board, and as text elsewhere.
  const native = (action: 'copy' | 'cut' | 'paste') => {
    stage.current?.focus({ preventScroll: true });
    if (desktop?.edit) { void desktop.edit(action); return; }
    if (action === 'paste') { toast('Press Ctrl+V to paste here', 'ok'); return; }
    document.execCommand(action);
  };
  useEffect(() => {
    const typingIn = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable); };
    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (typingIn(e.target) || document.querySelector('.overlay')) return;
      const list = selectedItems(); if (!list.length || !e.clipboardData) return;
      const cards = cardsOf(list);
      const words = (c: CardData) => cardText(c, '\n');
      const text = cards.map(words).filter(Boolean).join('\n\n') || 'Moodboard cards';
      e.preventDefault();
      e.clipboardData.setData('text/plain', text);
      e.clipboardData.setData(CLIP_TYPE, JSON.stringify(cards));
      const pics = cards.filter((c) => c.image_src).map((c) => `<img src="${location.origin}${c.image_src}">`).join('');
      if (pics) e.clipboardData.setData('text/html', pics);
      cardClip = { text, cards }; pasteRun.current = 1;
      const n = list.length;
      toast(cut ? `Cut ${n} card${n > 1 ? 's' : ''}` : `Copied ${n} card${n > 1 ? 's' : ''}`, 'ok');
      if (cut) void removeMany(list);
    };
    const copy = (e: ClipboardEvent) => onCopy(e, false); const cut = (e: ClipboardEvent) => onCopy(e, true);
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (!stage.current?.contains(t) && t !== document.body) return;
      if (typingIn(t) || document.querySelector('.overlay')) return;
      const at = here(); pasteAt.current = null;
      let cards: CardData[] | null = null;
      try { const raw = e.clipboardData?.getData(CLIP_TYPE); if (raw) cards = JSON.parse(raw); } catch { cards = null; }
      const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
      if (!cards && cardClip && text && text.trim() === cardClip.text.trim()) cards = cardClip.cards;
      if (cards?.length) { e.preventDefault(); void pasteCards(cards, at); return; }
      const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); void addPictures(files, at); return; }
      if (!text.trim()) return;
      e.preventDefault();
      const lines = text.split('\n');
      if (/^https?:\/\/\S+$/i.test(text.trim())) void add({ kind: 'link', url: text.trim(), text: null, ...at });
      else if (/^#[0-9a-f]{6}$/i.test(text.trim())) void add({ ...PRESETS.swatch, color: text.trim().toLowerCase(), ...at });
      else if (lines.length > 1 && lines.every((l) => l.includes('\t'))) {
        // Cells copied from a spreadsheet or a table: a table card
        const block = parseTSV(text); const t = tablePut(tableOf({ nr: 1, nc: 1, cells: {}, head: true }), block, 0, 0).t;
        const f = tableFit(t);
        void add({ ...PRESETS.table, w: f.w, h: f.h, data: tableData(t) as Data, ...at });
      } else if (/^[-*•☐☑] /m.test(text) && lines.length > 1) {
        const ls = lines.map((l) => l.trim()).filter(Boolean);
        const tasks = ls.filter((l) => /^[-*•☐☑] /.test(l)); const title = ls.find((l) => !/^[-*•☐☑] /.test(l)) || '';
        void add({ ...PRESETS.todo, text: title, h: Math.min(600, 90 + tasks.length * 28), data: { items: tasks.map((l) => ({ t: l.slice(2), done: l.startsWith('☑') })) }, ...at });
      } else void add({ ...PRESETS.note, text: text.trim(), ...at });
    };
    document.addEventListener('copy', copy); document.addEventListener('cut', cut); document.addEventListener('paste', paste);
    return () => { document.removeEventListener('copy', copy); document.removeEventListener('cut', cut); document.removeEventListener('paste', paste); };
  });

  /** Zoom by a factor around a point of the screen (the middle when none is given); glides unless asked not to. */
  const zoom = (f: number, cx?: number, cy?: number, smooth = true) => {
    const r = stage.current!.getBoundingClientRect(); const px = (cx ?? r.left + r.width / 2) - r.left; const py = (cy ?? r.top + r.height / 2) - r.top;
    const from = viewRef.current;
    const s1 = Math.max(0.15, Math.min(3, from.s * f));
    const at = (k: number): View => { const s = from.s * Math.pow(s1 / from.s, k); return { s, x: px - ((px - from.x) * s) / from.s, y: py - ((py - from.y) * s) / from.s }; };
    if (smooth) glideTo(at, 200); else { stopGlide(); setView(at(1)); }
  };
  const actual = () => zoom(1 / viewRef.current.s);
  const fit = () => {
    const boxes = [...pos.values()];
    const from = { ...viewRef.current };
    let to: View = { x: 40, y: 40, s: 1 };
    if (boxes.length) {
      const r = stage.current!.getBoundingClientRect();
      const minX = Math.min(...boxes.map((i) => i.x)); const minY = Math.min(...boxes.map((i) => i.y));
      const maxX = Math.max(...boxes.map((i) => i.x + i.w)); const maxY = Math.max(...boxes.map((i) => i.y + i.h));
      const s = Math.max(0.15, Math.min(1.5, Math.min((r.width - 80) / (maxX - minX || 1), (r.height - 80) / (maxY - minY || 1))));
      to = { s, x: 40 - minX * s + (r.width - 80 - (maxX - minX) * s) / 2, y: 40 - minY * s };
    }
    glideTo((k) => ({ s: from.s * Math.pow(to.s / from.s, k), x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }), 320);
  };
  // A board made from a template opens showing all its cards.
  const fitOnce = useRef(new URLSearchParams(window.location.search).get('fit') === '1');
  useEffect(() => {
    if (!fitOnce.current || !items.length || !stage.current) return;
    fitOnce.current = false; window.history.replaceState(window.history.state, '', window.location.pathname);
    requestAnimationFrame(() => fit());
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const openMenu = (cx: number, cy: number, cardId: number | null) => {
    if (cardId != null && !sel.includes(cardId)) setSel([cardId]);
    setMenu({ cx, cy, at: toBoard(cx, cy), card: cardId });
  };

  // Keyboard, from simple to complex (all listed under ? › Moodboard).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      const ctrl = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      if (ctrl && k === 's') { e.preventDefault(); void saveAll(true); return; }
      if (e.key === 'Escape' && drawing != null) { e.preventDefault(); setDrawing(null); return; }
      if (e.key === 'Escape' && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT') && t.closest('.mb-card')) { t.blur(); stage.current?.focus({ preventScroll: true }); return; }
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable || document.querySelector('.overlay')) return;
      if (menu) return; // the open menu has the keyboard
      if (!stage.current) return;
      if (ctrl && k === 'z' && drawing != null) { e.preventDefault(); const it = itemsRef.current.find((x) => x.id === drawing); if (it) undoStroke(it); return; }
      const list = selectedItems(); const one = list.length === 1 ? list[0] : null;
      const at = pointer.current || center();
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault(); const r = stage.current.getBoundingClientRect();
        if (one) { const c = document.querySelector(`[data-card="${one.id}"]`)?.getBoundingClientRect(); openMenu(c ? c.left + 24 : r.left + 40, c ? c.top + 24 : r.top + 40, one.id); }
        else openMenu(r.left + r.width / 2, r.top + r.height / 2, null);
        return;
      }
      if (ctrl && k === 'a') { e.preventDefault(); setSel(itemsRef.current.map((x) => x.id)); return; }
      if (ctrl && k === 'd') { e.preventDefault(); duplicate(); return; }
      if (ctrl || e.altKey) return;
      const tool = TOOLS.find((x) => x.key.toLowerCase() === (e.shiftKey ? `shift+${k}` : k));
      if (tool) { e.preventDefault(); void applyTool(tool.id, { x: at.x - 20, y: at.y - 20 }); return; }
      if (k === 'f') { e.preventDefault(); fit(); return; }
      if (k === '1') { e.preventDefault(); actual(); return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1.25); return; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); zoom(1 / 1.25); return; }
      if (e.key === 'Tab' && itemsRef.current.length) {
        e.preventDefault(); const xs = [...itemsRef.current].filter((x) => pos.has(x.id)).sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y || pos.get(a.id)!.x - pos.get(b.id)!.x);
        const i = one ? xs.findIndex((x) => x.id === one.id) : -1; const n = xs[(i + (e.shiftKey ? -1 : 1) + xs.length) % xs.length]; if (n) setSel([n.id]); return;
      }
      if (e.key === 'Escape' && list.length) { e.preventDefault(); setSel([]); return; }
      if (!list.length) return;
      if (e.key === 'Enter' && one && one.kind !== 'line' && !(one.kind === 'image' && !one.data.caption)) { e.preventDefault(); if (one.kind === 'board' && one.data.board_id) openBoard(one); else editText(one); return; }
      if (e.key === ']') { e.preventDefault(); toFront(); return; }
      if (e.key === '[') { e.preventDefault(); toBack(); return; }
      const d = e.shiftKey ? 50 : 10;
      const mv = ({ ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] } as Record<string, number[]>)[e.key];
      if (mv) {
        e.preventDefault();
        for (const it of list) {
          if (it.parent_id != null) { // in a column: up and down change the order
            if (!mv[1]) continue;
            const sib = itemsRef.current.filter((x) => x.parent_id === it.parent_id).sort((a, b) => a.y - b.y || a.id - b.id);
            const i = sib.findIndex((x) => x.id === it.id); const j = i + Math.sign(mv[1]);
            if (j < 0 || j >= sib.length) continue;
            [sib[i], sib[j]] = [sib[j], sib[i]]; sib.forEach((x, n) => { if (x.y !== n * 10) void patch(x, { y: n * 10 }); });
          } else void patch(it, { x: it.x + mv[0], y: it.y + mv[1] });
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); void removeMany(list); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── Pointer: pan, move, resize, line ends and bends, joining cards. Moves are applied once per screen frame.
  const panTrail = useRef<{ t: number; x: number; y: number }[]>([]);
  const moveFrame = useRef(0); const lastMove = useRef<{ x: number; y: number } | null>(null);
  function down(e: React.PointerEvent, mode: Drag['mode'], it?: Item) {
    if (e.button !== 0) return;
    if (mode !== 'pan') e.stopPropagation();
    if (mode === 'pan' && (e.target as HTMLElement).closest('.mb-card, .mb-line, .mb-joint')) return;
    stopGlide();
    setMenu(null);
    if (drawing != null && it?.id !== drawing) setDrawing(null);
    if (document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    stage.current?.focus({ preventScroll: true });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    let group = sel;
    if (it && mode !== 'connect') {
      if (multi && mode === 'move') group = sel.includes(it.id) ? sel.filter((x) => x !== it.id) : [...sel, it.id];
      else if (!sel.includes(it.id)) group = [it.id];
      setSel(group);
    } else if (!it && !multi) { group = []; setSel([]); }
    const origins = new Map<number, { x: number; y: number }>();
    if (mode === 'move' && it) {
      const chosen = itemsRef.current.filter((x) => group.includes(x.id) || x.id === it.id);
      const ids = new Set(chosen.map((x) => x.id));
      for (const x of chosen) { if (x.parent_id != null && ids.has(x.parent_id)) continue; const b = pos.get(x.id); origins.set(x.id, x.kind === 'line' ? { x: x.x, y: x.y } : { x: b?.x ?? x.x, y: b?.y ?? x.y }); }
      // A section carries the cards that lie wholly inside it.
      for (const f of chosen.filter((x) => x.kind === 'frame')) {
        const fb = pos.get(f.id); if (!fb) continue;
        for (const x of itemsRef.current) {
          if (origins.has(x.id) || x.parent_id != null || x.kind === 'line' || x.id === f.id) continue;
          const b = pos.get(x.id); if (b && b.x >= fb.x && b.y >= fb.y && b.x + b.w <= fb.x + fb.w && b.y + b.h <= fb.y + fb.h && (x.kind !== 'frame' || x.z > f.z)) origins.set(x.id, { x: b.x, y: b.y });
        }
      }
    }
    const b = it ? pos.get(it.id) : undefined;
    const g = it?.kind === 'line' ? lines.get(it.id) : undefined;
    const v = viewRef.current;
    drag.current = { mode, id: it?.id, sx: e.clientX, sy: e.clientY, ox: mode === 'pan' ? v.x : it ? it.x : 0, oy: mode === 'pan' ? v.y : it ? it.y : 0, ow: b?.w ?? it?.w, oh: it?.h,
      ex: g ? g.x2 : it ? it.x + (it.data.dx ?? 0) : 0, ey: g ? g.y2 : it ? it.y + (it.data.dy ?? 0) : 0, origins };
    if (mode === 'pan') panTrail.current = [{ t: performance.now(), x: e.clientX, y: e.clientY }];
    if (it && !multi && mode === 'move' && it.parent_id == null && it.kind !== 'frame') { const top = Math.max(0, ...items.map((x) => x.z)); if (it.z < top) void patch(it, { z: top + 1 }); }
  }
  /** One frame's worth of pointer movement. */
  function apply(cx: number, cy: number) {
    const d = drag.current; if (!d) return;
    const s = viewRef.current.s;
    const dx = cx - d.sx; const dy = cy - d.sy;
    const p = toBoard(cx, cy);
    if (!d.moved && d.mode === 'move') {
      // Cards leave their column as soon as they move; they keep the place and width they were drawn with.
      const out = [...(d.origins?.keys() || [])].filter((k) => itemsRef.current.find((x) => x.id === k)?.parent_id != null);
      if (out.length) {
        setLoose((st) => new Set([...st, ...out]));
        setItems((xs) => xs.map((x) => (out.includes(x.id) ? { ...x, w: posRef.current.get(x.id)?.w ?? x.w } : x)));
      }
      if ((d.origins?.size || 0) <= 24) setDragging(new Set(d.origins?.keys())); // the lift shows on a few cards; a big group just moves
    }
    d.moved = true;
    if (d.mode === 'move') {
      setItems((xs) => xs.map((x) => { const o = d.origins?.get(x.id); return o ? { ...x, x: o.x + dx / s, y: o.y + dy / s } : x; }));
      const movable = [...(d.origins?.keys() || [])].every((k) => !['column', 'line'].includes(itemsRef.current.find((x) => x.id === k)?.kind || ''));
      const col = movable ? columnAt(p, new Set(d.origins?.keys()))?.id ?? null : null;
      if (col !== dropRef.current) { dropRef.current = col; setDropCol(col); }
    } else if (d.mode === 'size') setItems((xs) => xs.map((x) => {
      if (x.id !== d.id) return x;
      let w = x.parent_id != null ? x.w : Math.max(60, (d.ow ?? x.w) + dx / s); let h = Math.max(x.kind === 'heading' ? 36 : 50, (d.oh ?? x.h) + dy / s);
      const ar = x.kind === 'image' && !d.free ? pictureRatio(x) : 0; // pictures keep their shape (Shift frees it)
      if (ar) { const cap = x.data.caption ? CAPTION_H : 0; if (x.parent_id == null && Math.abs(dx) >= Math.abs(dy)) h = w / ar + cap; else if (x.parent_id == null) { w = Math.max(60, (h - cap) * ar); h = w / ar + cap; } else h = w / ar + cap; }
      return { ...x, w, h };
    }));
    else if (d.mode === 'start' || d.mode === 'end' || d.mode === 'connect') {
      const t = cardAt(p, d.mode === 'connect' ? d.id ?? null : null);
      const own = itemsRef.current.find((x) => x.id === d.id);
      const other = own?.kind === 'line' ? (d.mode === 'start' ? own.data.to : own.data.from) : d.id;
      const tid = t && t.id !== other ? t.id : null;
      if (tid !== linkRef.current) { linkRef.current = tid; setLinkTarget(tid); }
      if (d.mode === 'connect') setWire({ from: d.id!, x: p.x, y: p.y });
      else if (d.mode === 'end') setItems((xs) => xs.map((x) => { if (x.id !== d.id) return x; const { to: _t, ...rest } = x.data; void _t; return { ...x, data: { ...rest, dx: p.x - x.x, dy: p.y - x.y } }; }));
      else setItems((xs) => xs.map((x) => { if (x.id !== d.id) return x; const { from: _f, ...rest } = x.data; void _f; return { ...x, x: p.x, y: p.y, data: { ...rest, dx: d.ex! - p.x, dy: d.ey! - p.y } }; }));
    } else if (d.mode === 'bend') {
      const g = linesRef.current.get(d.id!); if (!g) return;
      const m = { x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2 };
      let bend = Math.round((p.x - m.x) * g.nx + (p.y - m.y) * g.ny);
      if (Math.abs(bend) < 8) bend = 0; // snaps straight
      setItems((xs) => xs.map((x) => (x.id !== d.id ? x : { ...x, data: { ...x.data, bend } })));
    }
  }
  function move(e: React.PointerEvent) {
    if (stage.current) pointer.current = toBoard(e.clientX, e.clientY);
    const d = drag.current; if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 3) return;
    if (d.mode === 'pan') {
      d.moved = true;
      const trail = panTrail.current; trail.push({ t: performance.now(), x: e.clientX, y: e.clientY }); if (trail.length > 6) trail.shift();
      setView((v) => ({ ...v, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy }));
      return;
    }
    lastMove.current = { x: e.clientX, y: e.clientY }; if (drag.current) drag.current.free = e.shiftKey;
    if (!moveFrame.current) moveFrame.current = requestAnimationFrame(() => { moveFrame.current = 0; const m = lastMove.current; if (m) apply(m.x, m.y); });
  }
  /** A flung pan keeps going and slows to a stop. */
  function coast() {
    const tr = panTrail.current; panTrail.current = [];
    if (reducedMotion() || tr.length < 2) return;
    const a = tr[0]; const b = tr[tr.length - 1]; const dt = b.t - a.t;
    if (dt <= 0 || performance.now() - b.t > 60) return;
    let vx = (b.x - a.x) / dt; let vy = (b.y - a.y) / dt;
    const sp = Math.hypot(vx, vy);
    if (sp < 0.35) return;
    if (sp > 2.5) { vx *= 2.5 / sp; vy *= 2.5 / sp; } // a hard fling coasts, it does not fly off
    let last = performance.now();
    const step = (t: number) => {
      const ms = Math.min(40, t - last); last = t;
      const f = Math.pow(0.92, ms / 16.7); vx *= f; vy *= f;
      setView((v) => ({ ...v, x: v.x + vx * ms, y: v.y + vy * ms }));
      glide.current = Math.hypot(vx, vy) > 0.05 ? requestAnimationFrame(step) : 0;
    };
    stopGlide(); glide.current = requestAnimationFrame(step);
  }
  function up() {
    if (moveFrame.current) { cancelAnimationFrame(moveFrame.current); moveFrame.current = 0; const m = lastMove.current; if (m) flushSync(() => apply(m.x, m.y)); }
    lastMove.current = null;
    const d = drag.current; drag.current = null;
    const target = dropRef.current; dropRef.current = null; setDropCol(null);
    const joinTo = linkRef.current; linkRef.current = null; setLinkTarget(null); setWire(null);
    if (dragging.size) setDragging(new Set());
    if (!d) return;
    if (d.mode === 'pan') { if (d.moved) coast(); return; }
    if (!d.moved) { setLoose(new Set()); return; }
    const it = itemsRef.current.find((x) => x.id === d.id);
    if (d.mode === 'size') { if (it) void patch(it, { w: Math.round(it.w), h: Math.round(it.h) }); return; }
    if (d.mode === 'bend') { if (it) void patch(it, { data: { ...it.data, bend: Math.round(it.data.bend || 0) } }); return; }
    if (d.mode === 'connect') {
      const src = posRef.current.get(d.id!); const p = pointer.current; if (!src || !p) return;
      const to = joinTo != null ? posRef.current.get(joinTo) : undefined;
      const a = edgePoint(src, to ? centre(to) : p); const b = to ? edgePoint(to, centre(src)) : p;
      void add({ kind: 'line', x: Math.round(a.x), y: Math.round(a.y), w: 20, h: 20, color: null, data: { dx: Math.round(b.x - a.x), dy: Math.round(b.y - a.y), arrow: true, from: d.id, ...(joinTo != null ? { to: joinTo } : null) } });
      return;
    }
    if (d.mode === 'start' || d.mode === 'end') {
      if (!it) return;
      const key = d.mode === 'start' ? 'from' : 'to';
      const n = lineNow(it);
      void patch(it, { x: n.x, y: n.y, data: { ...n.data, ...(joinTo != null ? { [key]: joinTo } : null) } });
      return;
    }
    const moved = itemsRef.current.filter((x) => d.origins?.has(x.id));
    setLoose(new Set());
    if (target != null) {
      // Dropped on a column: the cards go in where they were let go, in their order.
      const p = pointer.current || { x: 0, y: 0 };
      const stay = itemsRef.current.filter((x) => x.parent_id === target && !d.origins?.has(x.id)).sort((a, b) => a.y - b.y || a.id - b.id);
      const at = stay.filter((x) => { const b = posRef.current.get(x.id); return b && b.y + b.h / 2 < p.y; }).length;
      const order = [...stay.slice(0, at), ...[...moved].sort((a, b) => a.y - b.y), ...stay.slice(at)];
      order.forEach((x, n) => {
        if (d.origins?.has(x.id)) void patch(x, { parent_id: target, x: 0, y: n * 10 });
        else if (x.y !== n * 10) void patch(x, { y: n * 10 });
      });
      return;
    }
    for (const x of moved) {
      const o = d.origins!.get(x.id)!;
      if (x.parent_id != null) void patch(x, { parent_id: null, x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.w) });
      else if (Math.round(x.x) !== Math.round(o.x) || Math.round(x.y) !== Math.round(o.y)) void patch(x, { x: Math.round(x.x), y: Math.round(x.y) });
    }
  }
  /** Scrolling over a part of a card that scrolls (a large table, a long list or text) scrolls that part, until it reaches its end. */
  const scrollsInside = (e: WheelEvent) => {
    const dy = e.shiftKey ? 0 : e.deltaY; const dx = e.shiftKey ? e.deltaY : e.deltaX;
    for (let el = e.target as HTMLElement | null; el && el !== stage.current; el = el.parentElement) {
      if (!el.closest('.mb-card')) return false;
      const st = getComputedStyle(el);
      const canY = /(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 1;
      const canX = /(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1;
      if (canY && dy && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true;
      if (canX && dx && (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return true;
    }
    return false;
  };
  const onWheel = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey) && scrollsInside(e)) return;
    e.preventDefault(); setMenu(null); stopGlide();
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * px * 0.0022), e.clientX, e.clientY, false);
    else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX) * px, y: v.y - (e.shiftKey ? 0 : e.deltaY) * px }));
  };
  const wheelRef = useRef(onWheel); wheelRef.current = onWheel;
  useEffect(() => { // a non-passive listener, so Ctrl + scroll zooms the board and never the page
    const el = stage.current; if (!el) return;
    const h = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [board]);

  // Sketch: strokes drawn with the pointer while the sketch is open for drawing (smoothed, saved stroke by stroke).
  const sketchPoint = (e: React.PointerEvent, it: Item) => {
    const svg = e.currentTarget as SVGSVGElement; const m = svg.getScreenCTM?.();
    if (m) { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10]; } // exact at any zoom and card shape
    const r = svg.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * (it.data.vw || 320) * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * (it.data.vh || 240) * 10) / 10];
  };
  const toPath = (pts: number[][]) => {
    if (pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ');
    let s = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) { const mx = Math.round(((pts[i][0] + pts[i + 1][0]) / 2) * 10) / 10; const my = Math.round(((pts[i][1] + pts[i + 1][1]) / 2) * 10) / 10; s += ` Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`; }
    const l = pts[pts.length - 1]; return `${s} L${l[0]} ${l[1]}`;
  };
  const drawDown = (e: React.PointerEvent, it: Item) => { if (drawing !== it.id || e.button !== 0) return; e.stopPropagation(); e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); stroke.current = { id: it.id, pts: [sketchPoint(e, it)] }; setLive(toPath(stroke.current.pts)); };
  const drawMove = (e: React.PointerEvent, it: Item) => {
    const s = stroke.current; if (!s || s.id !== it.id) return; e.stopPropagation();
    const p = sketchPoint(e, it); const l = s.pts[s.pts.length - 1];
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.5) return; // skip jitter: smaller paths, smoother lines
    s.pts.push(p); setLive(toPath(s.pts));
  };
  const drawUp = (it: Item) => {
    const s = stroke.current; stroke.current = null; setLive('');
    if (!s || s.id !== it.id) return;
    const pts = s.pts.length === 1 ? [s.pts[0], [s.pts[0][0] + 0.1, s.pts[0][1] + 0.1]] : s.pts;
    const cur = itemsRef.current.find((x) => x.id === it.id)!;
    void patch(cur, { data: { ...cur.data, paths: [...(cur.data.paths || []), { d: toPath(pts), c: pen.c, w: pen.w }] } });
  };
  function undoStroke(it: Item) { const cur = itemsRef.current.find((x) => x.id === it.id)!; if ((cur.data.paths || []).length) void patch(cur, { data: { ...cur.data, paths: (cur.data.paths || []).slice(0, -1) } }); }

  async function rename() {
    if (!board) return;
    const t = await askText('Board name', board.title); if (!t || t === board.title) return;
    try { const b = await api.patch<Board>(`/moodboards/${board.id}`, { title: t }); setBoard(b); void loadBoards(); dataChanged(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function deleteBoard() {
    if (!board) return;
    if (!window.confirm(`Delete the board “${board.title}” and its ${items.length} card${items.length === 1 ? '' : 's'}? This frees one of your ${BOARD_LIMIT} infinite boards; you can bring it back later from Deleted boards on the Idea Moodboard page.`)) return;
    try { await saveAll(); await api.del(`/moodboards/${board.id}`); dataChanged(); toast(`Board “${board.title}” deleted`, 'ok'); navigate('/moodboard'); } catch (e) { toast((e as Error).message, 'error'); }
  }

  const ctx = useRef<CardCtx>(null as unknown as CardCtx);
  ctx.current = {
    sel, setSel, later, flush, patch, down, removeMany: (l) => void removeMany(l), openBoard, view: setViewing, setDrawing, drawDown, drawMove, drawUp, undoStroke, setPen, toast, tableGrow,
    linkBoard: async (it) => { const b = await makeBoard(null, toast); if (b) { await loadBoards(); void patch(it, { data: { board_id: b.id } }); } },
  };

  if (error) return <div className="page"><div className="alert">{error}</div><Link to="/moodboard" className="btn mt-4">All boards</Link></div>;
  if (!board) return <div className="page"><div className="skeleton" style={{ height: 400 }} /></div>;
  const list = items.filter((x) => sel.includes(x.id));
  const selected = list.length === 1 ? list[0] : null;
  const tintable = list.filter((x) => TINTABLE.includes(x.kind));
  const lineSel = list.filter((x) => x.kind === 'line');
  const tableSel = list.filter((x) => x.kind === 'table');
  const todoSel = list.filter((x) => x.kind === 'todo');
  const picSel = list.filter((x) => x.kind === 'image');
  const drawItem = drawing != null ? items.find((x) => x.id === drawing) || null : null;
  const freeCount = boards.filter((b) => FREE.includes(b.context_type)).length;
  const isFree = FREE.includes(board.context_type);
  const zOf = (it: Item) => zAt(it) + (loose.has(it.id) ? 100000 : 0);
  const lw = lineSel.length ? lineSel[0].data.width ?? 2.5 : 2.5;
  const ld = lineSel.length ? lineSel[0].data.dash || 'solid' : 'solid';
  const joint = selected && selected.kind !== 'line' && !drag.current ? pos.get(selected.id) : undefined;
  const wireGeo = wire ? (() => { const src = pos.get(wire.from); if (!src) return null; const to = linkTarget != null ? pos.get(linkTarget) : undefined; const a = edgePoint(src, to ? centre(to) : wire); const b = to ? edgePoint(to, centre(src)) : wire; return { a, b }; })() : null;
  const extra: { label: string; fn: () => unknown; icon?: string }[] = [];
  if (lineSel.length) extra.push(
    { label: lineSel.every((l) => l.data.arrow) ? 'No arrow head at the end' : 'Arrow head at the end', fn: () => lineSet({ arrow: !lineSel.every((l) => l.data.arrow) }), icon: 'arrow' },
    { label: lineSel.every((l) => l.data.start) ? 'No arrow head at the start' : 'Arrow head at the start', fn: () => lineSet({ start: !lineSel.every((l) => l.data.start) }) },
    { label: 'Solid line', fn: () => lineSet({ dash: undefined }) }, { label: 'Dashed line', fn: () => lineSet({ dash: 'dash' }) }, { label: 'Dotted line', fn: () => lineSet({ dash: 'dot' }) },
    ...(lineSel.some((l) => l.data.bend) ? [{ label: 'Straighten', fn: () => lineSet({ bend: 0 }) }] : []));
  if (tableSel.length) extra.push({ label: 'Add a row above', fn: () => tableOp('row-above'), icon: 'plus' }, { label: 'Add a row below', fn: () => tableOp('row-below'), icon: 'plus' },
    { label: 'Add a column to the left', fn: () => tableOp('col-left'), icon: 'plus' }, { label: 'Add a column to the right', fn: () => tableOp('col-right'), icon: 'plus' },
    { label: 'Remove the chosen rows', fn: () => tableOp('row-del') }, { label: 'Remove the chosen columns', fn: () => tableOp('col-del') },
    { label: 'Rows and columns…', fn: () => void tableSize(), icon: 'table' },
    { label: tableSel.every((t) => t.data.head !== false) ? 'Plain first row' : 'Header row', fn: () => tableOp('head'), icon: 'table' });
  if (todoSel.length) extra.push({ label: todoSel.every((t) => t.data.hideDone) ? 'Show done tasks' : 'Hide done tasks', fn: () => todoOp('hide'), icon: 'todo' },
    { label: 'Tick or untick every task', fn: () => todoOp('all') }, { label: 'Remove done tasks', fn: () => todoOp('clear') });
  if (picSel.length) extra.push({ label: picSel.every((p) => p.data.caption) ? 'Hide the title' : 'Add a title underneath', fn: toggleCaption, icon: 'figure' });
  const shapeSel = list.filter((x) => x.kind === 'shape'); const stickSel = list.filter((x) => x.kind === 'sticker');
  const setShape = (v: Partial<Data>) => { for (const it of shapeSel) void patch(it, { data: { ...it.data, ...v } }); };
  if (shapeSel.length) extra.push(...SHAPES.map((sh) => ({ label: SHAPE_NAMES[sh], fn: () => setShape({ shape: sh }), icon: 'shape' })),
    { label: shapeSel.every((x) => x.data.outline) ? 'Filled' : 'Outline only', fn: () => setShape({ outline: !shapeSel.every((x) => x.data.outline) }) });
  if (selected?.kind === 'comment') extra.push({ label: selected.data.resolved ? 'Open the comment again' : 'Mark as resolved', fn: () => patch(selected, { data: { ...selected.data, resolved: !selected.data.resolved } }), icon: 'check' });

  return (
    <div className="page mb-page">
      <div className="mb-head">
        <div style={{ minWidth: 0 }}>
          <div className="crumb"><span className="bar" /><span className="label">Command Center · <Link to="/moodboard">Idea Moodboard</Link> · {CONTEXT[board.context_type]}</span></div>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1 className="mb-title">{board.title}</h1>
            <select className="select mb-switch" value={board.id} onChange={(e) => navigate(`/moodboard/${e.target.value}`)} aria-label="Switch board">
              {boards.map((b) => <option key={b.id} value={b.id}>{b.title}{FREE.includes(b.context_type) ? '' : ` (${CONTEXT[b.context_type]})`}</option>)}
            </select>
            <button className="btn btn-sm" disabled={freeCount >= BOARD_LIMIT} title={freeCount >= BOARD_LIMIT ? `All ${BOARD_LIMIT} infinite boards are in use` : `Make another infinite board (${freeCount} of ${BOARD_LIMIT} used)`} onClick={() => makeBoard(navigate, toast)}><Icon name="plus" />New board</button>
            <button className="btn btn-sm btn-ghost" disabled={freeCount >= BOARD_LIMIT} onClick={() => setPicking(true)} title="A new board with ready-made cards"><Icon name="boards" />Template</button>
            {isFree && <button className="btn btn-sm btn-ghost" onClick={rename}><Icon name="edit" />Rename</button>}
            <button className="btn btn-sm btn-ghost" onClick={() => setBinOpen(true)} title="Removed cards are kept: bring any of them back"><Icon name="restore" />Recently removed</button>
            {board.context_type === 'custom' && <button className="btn btn-sm btn-ghost" onClick={deleteBoard}><Icon name="trash" />Delete board</button>}
          </div>
        </div>
        <div className="mb-tools" role="toolbar" aria-label="Moodboard">
          <span className={`save-ind mb-save ${save}`} role="status" aria-live="polite">
            {save === 'saving' ? 'Saving…' : save === 'error' ? 'Not saved' : 'All changes saved'}
            {save === 'error' && <button className="linkbtn" onClick={() => saveAll(true)} style={{ marginLeft: 6 }}>Retry</button>}
          </span>
          <span className="tmr-sep" />
          <button className="icon-btn sm" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out (−)">−</button>
          <button className="mb-zoom num linkbtn" onClick={actual} title="Actual size (1)">{Math.round(view.s * 100)}%</button>
          <button className="icon-btn sm" onClick={() => zoom(1.25)} aria-label="Zoom in (+)">+</button>
          <button className="btn btn-sm" onClick={fit} title="Fit all cards (F)">Fit</button>
        </div>
      </div>
      <div className="mb-body">
        {drawItem && (
          <div className="mb-selbar mb-pen" role="toolbar" aria-label="Pen">
            <span className="faint num">Drawing</span><span className="tmr-sep" />
            {PENS.map((col) => <button key={col} type="button" className={`mb-pen-c ${pen.c === col ? 'on' : ''}`} style={{ background: col }} aria-label={`Pen colour ${col}`} aria-pressed={pen.c === col} onClick={() => setPen((p) => ({ ...p, c: col }))} />)}
            <label className="mb-pen-c mb-pen-custom" title="Any colour" style={PENS.includes(pen.c) ? undefined : { background: pen.c }}><input type="color" value={pen.c} aria-label="Pen colour: any colour" onChange={(e) => { const v = e.target.value; setPen((p) => ({ ...p, c: v })); }} /></label>
            <span className="tmr-sep" />
            {[2, 4, 8].map((pw) => <button key={pw} type="button" className={`mb-pen-w ${pen.w === pw ? 'on' : ''}`} aria-label={`Pen size ${pw}`} aria-pressed={pen.w === pw} onClick={() => setPen((p) => ({ ...p, w: pw }))}><span style={{ width: pw + 2, height: pw + 2 }} /></button>)}
            <span className="tmr-sep" />
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => undoStroke(drawItem)} disabled={!(drawItem.data.paths || []).length} title="Undo the last stroke (Ctrl+Z)">Undo</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { if ((drawItem.data.paths || []).length && window.confirm('Clear the whole sketch?')) void patch(drawItem, { data: { ...drawItem.data, paths: [] } }); }} disabled={!(drawItem.data.paths || []).length}>Clear</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDrawing(null)}>Done</button>
          </div>
        )}
        {list.length > 0 && !drawItem && (
          <div className="mb-selbar" role="toolbar" aria-label="Chosen cards">
            <span className="faint num">{list.length === 1 ? KIND_LABEL[list[0].kind] + (list[0].kind === 'image' && list[0].data.caption ? ' with title' : '') : `${list.length} selected`}</span>
            {tintable.length > 0 && <><span className="tmr-sep" /><ColorChoice list={tintable} onPick={paint1} onAny={paintAny} onAnyDone={() => flush()} /></>}
            {lineSel.length > 0 && <>
              <span className="tmr-sep" />
              <div className="mb-seg" role="radiogroup" aria-label="Line thickness">{LINE_WIDTHS.map((w) => <button key={w} type="button" role="radio" aria-checked={lw === w} aria-label={`Thickness ${w}`} title={`Thickness ${w}`} className={lw === w ? 'on' : ''} onClick={() => lineSet({ width: w })}><span style={{ height: w, width: 18 }} /></button>)}</div>
              <div className="mb-seg" role="radiogroup" aria-label="Line style">{(['solid', 'dash', 'dot'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={ld === k} aria-label={k === 'solid' ? 'Solid' : k === 'dash' ? 'Dashed' : 'Dotted'} title={k === 'solid' ? 'Solid' : k === 'dash' ? 'Dashed' : 'Dotted'} className={ld === k ? 'on' : ''} onClick={() => lineSet({ dash: k === 'solid' ? undefined : k })}><svg width="22" height="8"><line x1="1" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={k === 'dash' ? '6 4' : k === 'dot' ? '0.01 4' : undefined} /></svg></button>)}</div>
              <div className="mb-seg" role="group" aria-label="Arrow heads">
                <button type="button" aria-pressed={lineSel.every((l) => l.data.start)} className={lineSel.every((l) => l.data.start) ? 'on' : ''} title="Arrow head at the start" aria-label="Arrow head at the start" onClick={() => lineSet({ start: !lineSel.every((l) => l.data.start) })}>◂</button>
                <button type="button" aria-pressed={lineSel.every((l) => l.data.arrow)} className={lineSel.every((l) => l.data.arrow) ? 'on' : ''} title="Arrow head at the end" aria-label="Arrow head at the end" onClick={() => lineSet({ arrow: !lineSel.every((l) => l.data.arrow) })}>▸</button>
              </div>
              {lineSel.some((l) => l.data.bend) && <button className="btn btn-sm btn-ghost" onClick={() => lineSet({ bend: 0 })}>Straighten</button>}
            </>}
            {tableSel.length > 0 && <>
              <span className="tmr-sep" />
              <button className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('row-below')} title="Add a row below the chosen cell"><Icon name="plus" />Row</button>
              <button className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('col-right')} title="Add a column right of the chosen cell"><Icon name="plus" />Column</button>
              <button className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('row-del')} title="Remove the chosen rows">− Row</button>
              <button className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('col-del')} title="Remove the chosen columns">− Column</button>
              <button className="btn btn-sm btn-ghost" onClick={() => void tableSize()} title="Set the rows and columns, up to 10,000 each">Size…</button>
              <button className={`btn btn-sm btn-ghost ${tableSel.every((t) => t.data.head !== false) ? 'on' : ''}`} aria-pressed={tableSel.every((t) => t.data.head !== false)} onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('head')}>Header row</button>
            </>}
            {todoSel.length > 0 && <>
              <span className="tmr-sep" />
              <button className="btn btn-sm btn-ghost" aria-pressed={todoSel.every((t) => t.data.hideDone)} onClick={() => todoOp('hide')}>{todoSel.every((t) => t.data.hideDone) ? 'Show done' : 'Hide done'}</button>
              <button className="btn btn-sm btn-ghost" onClick={() => todoOp('all')}>Tick all</button>
              <button className="btn btn-sm btn-ghost" onClick={() => todoOp('clear')}>Remove done</button>
            </>}
            {shapeSel.length > 0 && <><span className="tmr-sep" />
              <select className="select mb-shape-pick" aria-label="Shape" value={shapeSel.every((x) => (x.data.shape || 'round') === (shapeSel[0].data.shape || 'round')) ? shapeSel[0].data.shape || 'round' : ''} onChange={(e) => setShape({ shape: e.target.value as Shape })}>
                {SHAPES.map((sh) => <option key={sh} value={sh}>{SHAPE_NAMES[sh]}</option>)}
              </select>
              <button className={`btn btn-sm btn-ghost ${shapeSel.every((x) => x.data.outline) ? 'on' : ''}`} aria-pressed={shapeSel.every((x) => x.data.outline)} onClick={() => setShape({ outline: !shapeSel.every((x) => x.data.outline) })}>Outline</button></>}
            {stickSel.length > 0 && <><span className="tmr-sep" />
              <div className="mb-stickers" role="radiogroup" aria-label="Sticker">{STICKERS.map((em) => <button key={em} type="button" role="radio" aria-checked={stickSel.every((x) => x.text === em)} className={stickSel.every((x) => x.text === em) ? 'on' : ''} onClick={() => { for (const it of stickSel) void patch(it, { text: em }); }}>{em}</button>)}
                <input className="mb-stick-any" placeholder="Any" aria-label="Any symbol or emoji" maxLength={8} onKeyDown={(e) => { if (e.key === 'Enter' && e.currentTarget.value.trim()) { for (const it of stickSel) void patch(it, { text: e.currentTarget.value.trim() }); e.currentTarget.value = ''; } }} /></div></>}
            {picSel.length > 0 && <><span className="tmr-sep" /><button className="btn btn-sm btn-ghost" aria-pressed={picSel.every((p) => p.data.caption)} onClick={toggleCaption}><Icon name="figure" />{picSel.every((p) => p.data.caption) ? 'Hide title' : 'Add title'}</button></>}
            <span className="tmr-sep" />
            <button className="btn btn-sm btn-ghost" onClick={() => removeMany(list)}><Icon name="trash" />Remove</button>
          </div>
        )}
        <div className="mb-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools: click to add, or drag onto the board">
          {TOOLS.map((t, i) => (<Fragment key={t.id}>
            {i > 0 && TOOLS[i - 1].group !== t.group && <div className="mb-rail-sep" role="separator" aria-label={t.group}><span>{t.group}</span></div>}
            <button key={t.id} type="button" className="mb-tool" aria-label={t.label} title={`${t.tip} (${t.key}). Click to add, or drag onto the board or into a column.`}
              onClick={(e) => { if (e.detail === 0) void applyTool(t.id, CLICKED); /* keyboard; pointer clicks are handled on release */ }}
              onPointerDown={(e) => { if (e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); toolDrag.current = { tool: t.id, sx: e.clientX, sy: e.clientY, moved: false }; }}
              onPointerMove={(e) => {
                const d = toolDrag.current; if (!d || d.tool !== t.id) return;
                if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
                d.moved = true; setGhost({ tool: t.id, x: e.clientX, y: e.clientY });
                const r = stage.current?.getBoundingClientRect();
                const inside = r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
                const c = inside && !['column', 'line'].includes(t.id) ? columnAt(toBoard(e.clientX, e.clientY))?.id ?? null : null;
                if (c !== dropRef.current) { dropRef.current = c; setDropCol(c); }
              }}
              onPointerUp={(e) => {
                const d = toolDrag.current; if (!d) return;
                setGhost(null); dropRef.current = null; setDropCol(null);
                if (!d.moved) { toolDrag.current = null; void applyTool(t.id, CLICKED); return; }
                window.setTimeout(() => { toolDrag.current = null; }, 0);
                const r = stage.current?.getBoundingClientRect();
                if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) void applyTool(t.id, toBoard(e.clientX, e.clientY), true);
              }}
              onPointerCancel={() => { toolDrag.current = null; setGhost(null); setDropCol(null); }}>
              <Icon name={t.icon} size={20} /><span>{t.label}</span>
            </button></Fragment>
          ))}
          <input ref={file} type="file" hidden multiple accept="image/*" onChange={(e) => { const fs = Array.from(e.target.files || []); e.target.value = ''; void addPictures(fs, fileAt.current || undefined); fileAt.current = null; }} />
        </div>
        <div ref={stage} className={`mb-stage ${drawing != null ? 'drawing' : ''} ${wire || linkTarget != null ? 'joining' : ''}`} tabIndex={0} aria-label={`Moodboard ${board.title}. Right-click for everything you can add. Double-click to add a note; paste pictures, links, text, tables or cards.`}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${28 * view.s}px ${28 * view.s}px` }}
          onPointerDown={(e) => down(e, 'pan')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onPointerLeave={() => { if (!drag.current) pointer.current = null; }}
          onContextMenu={(e) => {
            const c = (e.target as HTMLElement).closest('[data-card]');
            if ((e.target as HTMLElement).closest('textarea, input, select')) return; // text inside a card gets the system's editing menu
            e.preventDefault(); openMenu(e.clientX, e.clientY, c ? Number(c.getAttribute('data-card')) : null);
          }}
          onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('.mb-card, .mb-line, .mb-joint')) { const p = toBoard(e.clientX, e.clientY); void applyTool('note', { x: p.x - 20, y: p.y - 20 }); } }}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(TOOL_TYPE) && !e.dataTransfer.types.includes('Files')) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
            const c = columnAt(toBoard(e.clientX, e.clientY))?.id ?? null; if (c !== dropCol) setDropCol(c);
          }}
          onDragLeave={() => setDropCol(null)}
          onDrop={(e) => {
            setDropCol(null);
            const p = toBoard(e.clientX, e.clientY);
            const tool = e.dataTransfer.getData(TOOL_TYPE) as ToolId;
            if (tool) { e.preventDefault(); void applyTool(tool, p, true); return; }
            const fs = Array.from(e.dataTransfer.files || []);
            if (fs.length) { e.preventDefault(); const col = columnAt(p); void addPictures(fs, { ...p, parent: col?.id ?? null }); return; }
            const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
            if (/^https?:\/\/\S+$/i.test(url.trim())) { e.preventDefault(); void add({ kind: 'link', url: url.trim(), ...p }); }
          }}>
          <div ref={layer} className="mb-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
            {items.map((it) => {
              const b = pos.get(it.id); if (!b) return null;
              if (it.kind === 'line') {
                const g = lines.get(it.id)!;
                return <LineView key={it.id} it={it} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} cx={g.cx} cy={g.cy} mx={g.mx} my={g.my} z={it.z} selected={sel.includes(it.id)}
                  joinedA={it.data.from != null && pos.has(it.data.from)} joinedB={it.data.to != null && pos.has(it.data.to)} ctx={ctx} />;
              }
              const on = drawing === it.id;
              return <CardView key={it.id} it={it} x={b.x} y={b.y} w={b.w} h={b.h} z={zOf(it)} selected={sel.includes(it.id)} sole={sel.length === 1 && sel[0] === it.id}
                inCol={it.parent_id != null && !loose.has(it.id)} lifted={loose.has(it.id)} dragging={dragging.has(it.id)} drop={dropCol === it.id} target={linkTarget === it.id}
                drawing={on} live={on ? live : ''} pen={on ? pen : null} kidCount={it.kind === 'column' ? (kids.get(it.id) || []).length : 0}
                boards={it.kind === 'board' ? boards : NO_BOARDS} boardId={board.id} full={freeCount >= BOARD_LIMIT} ctx={ctx} />;
            })}
            {wireGeo && <svg className="mb-wire" style={{ left: Math.min(wireGeo.a.x, wireGeo.b.x) - 20, top: Math.min(wireGeo.a.y, wireGeo.b.y) - 20 }} width={Math.abs(wireGeo.b.x - wireGeo.a.x) + 40} height={Math.abs(wireGeo.b.y - wireGeo.a.y) + 40} aria-hidden>
              <line x1={wireGeo.a.x - Math.min(wireGeo.a.x, wireGeo.b.x) + 20} y1={wireGeo.a.y - Math.min(wireGeo.a.y, wireGeo.b.y) + 20} x2={wireGeo.b.x - Math.min(wireGeo.a.x, wireGeo.b.x) + 20} y2={wireGeo.b.y - Math.min(wireGeo.a.y, wireGeo.b.y) + 20} />
            </svg>}
            {joint && !wire && <button type="button" className="mb-joint" style={{ left: joint.x + joint.w + 8, top: joint.y + joint.h / 2 - 9, zIndex: 200000 }} title="Drag to another card to join them with a line" aria-label="Join to another card with a line"
              onPointerDown={(e) => down(e, 'connect', selected!)}><Icon name="connect" size={12} /></button>}
          </div>
          {items.length === 0 && <div className="mb-empty">Click or drag a tool from the left onto the board. Right-click anywhere for more, or double-click to write a note. Paste or drop pictures, links, spreadsheet cells and copied cards. Drag the background to move; Ctrl + scroll to zoom.</div>}
        </div>
      </div>
      {ghost && (() => { const t = TOOLS.find((x) => x.id === ghost.tool)!; const pre = PRESETS[ghost.tool as keyof typeof PRESETS]; const sc = view.s;
        return <div className={`mb-ghost k-${ghost.tool}`} aria-hidden style={{ left: ghost.x - 20 * sc, top: ghost.y - 20 * sc, width: (pre?.w ?? 240) * sc, height: (ghost.tool === 'line' ? 24 : pre?.h ?? 160) * sc }}><Icon name={t.icon} size={22} /><span>{t.label}</span></div>; })()}
      {picking && <TemplatePicker full={freeCount >= BOARD_LIMIT} onClose={() => setPicking(false)} />}
      {viewing?.image_src && <PictureViewer src={viewing.image_src} title={viewing.text || 'Picture'} onClose={() => setViewing(null)} />}
      {binOpen && <RemovedPanel boardId={board.id} onClose={() => setBinOpen(false)} onRestored={(ids) => { void reload().then(() => setSel(ids)); }} />}
      {menu && <BoardMenu menu={menu} close={() => { setMenu(null); stage.current?.focus({ preventScroll: true }); }} count={list.length} card={menu.card != null ? items.find((x) => x.id === menu.card) || null : null}
        tintable={tintable} extra={extra} actions={{
          tool: (t: ToolId) => applyTool(t, menu.at, true),
          paste: () => { pasteAt.current = menu.at; native('paste'); }, copy: () => native('copy'), cut: () => native('cut'), duplicate,
          front: toFront, back: toBack, remove: () => removeMany(list), edit: () => selected && editText(selected),
          open: () => { const it = menu.card != null ? items.find((x) => x.id === menu.card) : null; if (!it) return; if (it.kind === 'board') { openBoard(it); return; } if (it.url) { if (desktop) void desktop.openExternal(it.url); else window.open(it.url, '_blank', 'noopener'); } },
          copyLink: () => { const u = menu.card != null ? items.find((x) => x.id === menu.card)?.url : null; if (u) void navigator.clipboard.writeText(u).then(() => toast('Link address copied', 'ok')).catch(() => toast('Could not copy the link', 'error')); },
          takeOut: () => { for (const it of list.filter((x) => x.parent_id != null)) takeOut(it); },
          relink: () => { if (selected?.kind === 'board') void patch(selected, { data: { board_id: null } }); },
          color: paint1, colorAny: paintAny, colorDone: () => flush(),
          all: () => setSel(items.map((x) => x.id)), fit, actual, save: () => saveAll(true),
        }} />}
    </div>
  );
}
const NO_BOARDS: Board[] = [];

const KIND_LABEL = { note: 'Note', image: 'Picture', link: 'Link', heading: 'Heading', todo: 'To-do list', column: 'Column', board: 'Board link', swatch: 'Colour', line: 'Line', sketch: 'Sketch', table: 'Table', comment: 'Comment',
  quote: 'Quote', callout: 'Callout', code: 'Code', date: 'Date', progress: 'Progress', rating: 'Rating', shape: 'Shape', sticker: 'Sticker', frame: 'Section', timeline: 'Timeline', stat: 'Number', cite: 'Reference', divider: 'Divider', matrix: '2 × 2 matrix', palette: 'Palette', proscons: 'Pros and cons' } satisfies Record<Kind, string>;
const KIND_ICON = { note: 'note', image: 'image', link: 'link', heading: 'heading', todo: 'todo', column: 'column', board: 'boards', swatch: 'swatch', line: 'arrow', sketch: 'pen', table: 'table', comment: 'comment',
  ...Object.fromEntries(TOOLS.filter((t) => (EXTRA_KINDS as readonly string[]).includes(t.id)).map((t) => [t.id, t.icon])) } as Record<Kind, string>;

/** Every card removed from this board, newest first, each one ready to bring back where it was. Nothing removed is lost. */
/** A picture at its full quality: fitted to the screen, or at its real size (click to switch), with its pixel size. */
function PictureViewer({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  const [real, setReal] = useState(false); const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <Overlay onClose={onClose} label={title}>
      <div className="mb-viewer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="mb-viewer-bar">
          <span className="t">{title}</span>
          {size && <span className="faint num">{size.w.toLocaleString()} × {size.h.toLocaleString()} px</span>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReal((v) => !v)}>{real ? 'Fit to screen' : 'Actual size'}</button>
          <button type="button" className="btn btn-sm" onClick={onClose} data-autofocus>Close</button>
        </div>
        <div className={`mb-viewer-pic ${real ? 'real' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <img src={src} alt={title} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onClick={() => setReal((v) => !v)} title={real ? 'Click to fit to the screen' : 'Click for the actual size'} />
        </div>
      </div>
    </Overlay>
  );
}

function RemovedPanel({ boardId, onClose, onRestored }: { boardId: number; onClose: () => void; onRestored: (ids: number[]) => void }) {
  const { toast } = useApp();
  const [list, setList] = useState<Item[] | null>(null);
  const [q, setQ] = useState('');
  const load = () => api.get<Item[]>(`/moodboards/${boardId}/removed`).then((xs) => setList(xs.map(norm))).catch((e) => { toast((e as Error).message, 'error'); setList([]); });
  useEffect(() => { void load(); }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (it: Item) => {
    const k = it.kind === 'note' && it.color === 'clear' ? 'Text' : KIND_LABEL[it.kind];
    const words = cardText(it);
    return { k, words };
  };
  const shown = (list || []).filter((it) => !q || JSON.stringify([it.text, it.url, it.data]).toLowerCase().includes(q.toLowerCase()));
  async function back(ids: number[]) {
    try { const r = await api.post<Item[]>('/moodboards/items/restore', { ids }); dataChanged(); toast(r.length === 1 ? 'Card brought back' : `${r.length} cards brought back`, 'ok'); onRestored(r.map((x) => x.id)); void load(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <Overlay onClose={onClose} label="Recently removed">
      <div className="modal" style={{ width: 'min(640px, calc(100vw - 32px))' }}>
        <div className="modal-head"><h2>Recently removed</h2><button className="icon-btn sm" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body stack" style={{ gap: 'var(--s-2)' }}>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>Removed cards are kept. Bring any of them back to the place it had on this board.</p>
          {list && list.length > 6 && <input className="input" placeholder="Find a removed card…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a removed card" />}
          {!list ? <div className="skeleton" style={{ height: 120 }} /> : shown.length === 0 ? <div className="empty">{list.length ? 'No removed card matches.' : 'Nothing has been removed from this board.'}</div> : (
            <ul className="mb-removed">{shown.map((it) => { const d = say(it); return (
              <li key={it.id}>
                {it.kind === 'image' && it.image_src ? <img src={it.image_src} alt="" /> : it.kind === 'swatch' ? <span className="sw" style={{ background: it.color || undefined }} /> : <span className="ic"><Icon name={KIND_ICON[it.kind]} size={18} /></span>}
                <span className="t"><b>{d.k}</b>{d.words && <span>{d.words}</span>}<small className="faint">removed {relTime((it as unknown as { deleted_at: string }).deleted_at)}</small></span>
                <button className="btn btn-sm" onClick={() => back([it.id])}><Icon name="restore" />Bring back</button>
              </li>); })}</ul>
          )}
        </div>
        {shown.length > 1 && <div className="modal-foot"><button className="btn btn-primary" onClick={() => back(shown.map((x) => x.id))}><Icon name="restore" />Bring back all {shown.length}</button></div>}
      </div>
    </Overlay>
  );
}

/** One entry of the board menu (kept outside the menu so a re-render does not rebuild it and lose keyboard focus). */
function MenuItem({ label, keys, fn, icon, disabled, close }: { label: string; keys?: string; fn: () => unknown; icon?: string; disabled?: boolean; close: () => void }) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={() => { close(); void fn(); }}>
      <span className="mi-ic">{icon ? <Icon name={icon} size={14} /> : null}</span><span className="mi-l">{label}</span>{keys && <span className="mi-k">{keys}</span>}
    </button>
  );
}

type MenuActions = Record<'paste' | 'copy' | 'cut' | 'duplicate' | 'front' | 'back' | 'remove' | 'edit' | 'open' | 'copyLink' | 'takeOut' | 'relink' | 'all' | 'fit' | 'actual' | 'save' | 'colorDone', () => unknown> & { color: (c: string) => void; colorAny: (c: string) => void; tool: (t: ToolId) => unknown };

/** The board's right-click menu: what can be added here, or what can be done with the chosen cards. Arrow keys move, Enter chooses, Esc closes. */
function BoardMenu({ menu, close, card, count, tintable, extra, actions }: { menu: Menu; close: () => void; card: Item | null; count: number; tintable: Item[]; extra: { label: string; fn: () => unknown; icon?: string }[]; actions: MenuActions }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.cx, top: menu.cy });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(menu.cx, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(menu.cy, window.innerHeight - r.height - 8)) });
    (el.querySelector('button:not(:disabled)') as HTMLButtonElement | null)?.focus();
    const out = (e: PointerEvent) => { if (!el.contains(e.target as Node)) close(); };
    const blur = () => close();
    document.addEventListener('pointerdown', out, true); window.addEventListener('blur', blur); window.addEventListener('resize', blur);
    return () => { document.removeEventListener('pointerdown', out, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', blur); };
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: React.KeyboardEvent) => {
    const btns = Array.from(ref.current?.querySelectorAll('button:not(:disabled)') || []) as HTMLButtonElement[];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); btns[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); btns[btns.length - 1]?.focus(); }
    else if (e.key === 'Tab') { e.preventDefault(); close(); }
    else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); btns[i].click(); }
  };
  const many = count > 1 ? ` ${count} cards` : '';
  const k = card?.kind;
  return (
    <div ref={ref} className="mb-menu" role="menu" aria-label={card ? 'Card actions' : 'Add to the board'} style={pos} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {card ? (<>
        {count === 1 && k === 'board' && <MenuItem close={close} label="Open board" keys="Enter" icon="boards" fn={actions.open} disabled={!card.data.board_id} />}
        {count === 1 && k === 'board' && card.data.board_id && <MenuItem close={close} label="Link another board" fn={actions.relink} />}
        {count === 1 && k === 'sketch' && <MenuItem close={close} label="Draw" keys="Enter" icon="pen" fn={actions.edit} />}
        {count === 1 && k && !['line', 'board', 'sketch'].includes(k) && !(k === 'image' && !card.data.caption) && <MenuItem close={close} label={k === 'link' ? 'Edit note' : k === 'swatch' ? 'Name the colour' : k === 'image' ? 'Edit the title' : k === 'table' ? 'Edit the table' : 'Edit text'} keys="Enter" icon="edit" fn={actions.edit} />}
        {count === 1 && k === 'link' && <><MenuItem close={close} label="Open link" icon="link" fn={actions.open} /><MenuItem close={close} label="Copy link address" fn={actions.copyLink} /></>}
        {card.parent_id != null && <MenuItem close={close} label="Take out of the column" icon="column" fn={actions.takeOut} />}
        {extra.length > 0 && <><div className="mi-sep" />{extra.map((x) => <MenuItem key={x.label} close={close} label={x.label} icon={x.icon} fn={x.fn} />)}</>}
        <div className="mi-sep" />
        <MenuItem close={close} label={`Copy${many}`} keys="Ctrl+C" icon="clipboard" fn={actions.copy} />
        <MenuItem close={close} label={`Cut${many}`} keys="Ctrl+X" fn={actions.cut} />
        <MenuItem close={close} label={`Duplicate${many}`} keys="Ctrl+D" icon="plus" fn={actions.duplicate} />
        <MenuItem close={close} label="Paste here" keys="Ctrl+V" fn={actions.paste} />
        <div className="mi-sep" />
        <MenuItem close={close} label="Bring to front" keys="]" icon="up" fn={actions.front} />
        <MenuItem close={close} label="Send to back" keys="[" icon="down" fn={actions.back} />
        {tintable.length > 0 && (<>
          <div className="mi-sep" />
          <ColorChoice menu list={tintable} onPick={(c) => { close(); actions.color(c); }} onAny={actions.colorAny} onAnyDone={() => { actions.colorDone(); close(); }} />
        </>)}
        <div className="mi-sep" />
        <MenuItem close={close} label={`Remove${many}`} keys="Del" icon="trash" fn={actions.remove} />
      </>) : (<>
        <div className="mi-h">Add here</div>
        <div className="mi-tools">{TOOLS.map((t) => <MenuItem close={close} key={t.id} label={t.id === 'picture' || t.id === 'link' || t.id === 'figure' ? `${t.label}…` : t.label} keys={t.key.replace('Shift+', '⇧')} icon={t.icon} fn={() => actions.tool(t.id)} />)}</div>
        <MenuItem close={close} label="Paste here" keys="Ctrl+V" icon="clipboard" fn={actions.paste} />
        <div className="mi-sep" />
        <MenuItem close={close} label="Select all cards" keys="Ctrl+A" fn={actions.all} />
        <MenuItem close={close} label="Fit all cards" keys="F" fn={actions.fit} />
        <MenuItem close={close} label="Actual size (100%)" keys="1" fn={actions.actual} />
        <MenuItem close={close} label="Save now" keys="Ctrl+S" icon="check" fn={actions.save} />
      </>)}
    </div>
  );
}
