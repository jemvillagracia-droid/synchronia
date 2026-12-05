import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, dataChanged } from '../lib/api';
import { relTime } from '../lib/format';
import { storePicture } from '../lib/docImages';
import { desktop } from '../lib/desktop';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { askText } from '../components/AskText';
import { Overlay } from '../components/Overlay';

type Kind = 'note' | 'image' | 'link' | 'heading' | 'todo' | 'column' | 'board' | 'swatch' | 'line' | 'sketch';
interface Todo { t: string; done: boolean }
interface Stroke { d: string; c: string; w: number }
interface Data { items?: Todo[]; dx?: number; dy?: number; arrow?: boolean; paths?: Stroke[]; vw?: number; vh?: number; board_id?: number | null }
interface Item { id: number; kind: Kind; x: number; y: number; w: number; h: number; z: number; color: string | null; text: string | null; image_src: string | null; url: string | null; parent_id: number | null; data: Data }
interface Board { id: number; title: string; context_type: string; context_id: number | null; items?: number; updated_at: string }
type CardData = Omit<Item, 'id' | 'z' | 'parent_id'> & { ref?: string; parent_ref?: string };
type Box = { x: number; y: number; w: number; h: number };

const COLORS = ['violet', 'yellow', 'pink', 'green', 'blue', 'orange', 'grey'];
const LINE_HEX: Record<string, string> = { violet: '#a56eff', yellow: '#f3c623', pink: '#e0559b', green: '#3ec98d', blue: '#3d7fe6', orange: '#ff7a1a', grey: '#8d8d99' };
const PENS = ['#e8e8ee', '#a56eff', '#f3c623', '#e0559b', '#3ec98d', '#3d7fe6', '#ff4d5e'];
const CONTEXT: Record<string, string> = { general: 'General', custom: 'Infinite board', research_projects: 'Research project', courses: 'Course', syllabi: 'Syllabus' };
const FREE = ['general', 'custom'];
export const BOARD_LIMIT = 10;
const CLIP_TYPE = 'application/x-synchronia-cards';
const TOOL_TYPE = 'application/x-synchronia-tool';
/** Marks a tool used by clicking the rail (no point given): the card goes to the nearest free place. */
const CLICKED = { x: NaN, y: NaN };
const COL_HEAD = 46; const COL_PAD = 10; const COL_GAP = 8;

/** The tools of the rail, in order. Each makes one kind of card where it is dropped (or in the middle when clicked). */
const TOOLS = [
  { id: 'note', label: 'Note', key: 'N', icon: 'note', tip: 'A sticky note for an idea' },
  { id: 'text', label: 'Text', key: 'T', icon: 'text', tip: 'Plain text, no background' },
  { id: 'heading', label: 'Heading', key: 'H', icon: 'heading', tip: 'A large title to label part of the board' },
  { id: 'todo', label: 'To-do', key: 'K', icon: 'todo', tip: 'A checklist' },
  { id: 'link', label: 'Link', key: 'L', icon: 'link', tip: 'A web address' },
  { id: 'picture', label: 'Picture', key: 'P', icon: 'image', tip: 'Upload pictures (or paste and drop them)' },
  { id: 'column', label: 'Column', key: 'U', icon: 'column', tip: 'Holds cards in a tidy stack; drag cards in and out' },
  { id: 'board', label: 'Board', key: 'B', icon: 'boards', tip: 'A card that opens another board' },
  { id: 'swatch', label: 'Colour', key: 'W', icon: 'swatch', tip: 'A colour swatch for a palette' },
  { id: 'line', label: 'Line', key: 'A', icon: 'arrow', tip: 'A line or arrow; drag its ends' },
  { id: 'sketch', label: 'Sketch', key: 'D', icon: 'pen', tip: 'Draw by hand' },
] as const;
type ToolId = typeof TOOLS[number]['id'];
const PRESETS: Record<Exclude<ToolId, 'picture' | 'link'>, Partial<Item> & { kind: Kind }> = {
  note: { kind: 'note', text: '', color: 'violet', w: 240, h: 160 },
  text: { kind: 'note', text: '', color: 'clear', w: 320, h: 90 },
  heading: { kind: 'heading', text: '', w: 420, h: 64 },
  todo: { kind: 'todo', text: '', w: 260, h: 200, data: { items: [{ t: '', done: false }] } },
  column: { kind: 'column', text: '', w: 280, h: 140 },
  board: { kind: 'board', w: 220, h: 150, data: { board_id: null } },
  swatch: { kind: 'swatch', color: '#8a3ffc', text: '', w: 140, h: 160 },
  line: { kind: 'line', w: 220, h: 20, data: { dx: 220, dy: 0, arrow: true } },
  sketch: { kind: 'sketch', w: 320, h: 240, data: { paths: [], vw: 320, vh: 240 } },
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

/** All boards: up to ten infinite boards (General plus New board), and one board per project, course or syllabus. */
export function MoodboardList() {
  const navigate = useNavigate();
  const { toast } = useApp();
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [deleted, setDeleted] = useState<(Board & { deleted_at: string })[]>([]);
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
        <div className="sub">Endless boards for notes, headings, to-do lists, links, pictures, columns, colour swatches, lines and sketches. Drag tools from the rail, right-click for more, and copy cards between boards.</div>
      </div>
        <div className="actions">
          <button className="btn" onClick={async () => { const d = await api.get<{ board: Board }>('/moodboards/for?type=general'); navigate(`/moodboard/${d.board.id}`); }}><Icon name="bolt" />Open the General board</button>
          <button className="btn btn-primary" disabled={full} title={full ? `All ${BOARD_LIMIT} infinite boards are in use. Delete one to make another.` : undefined} onClick={() => makeBoard(navigate, toast)}><Icon name="plus" />New board</button>
        </div>
      </div>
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
type Drag = { mode: 'pan' | 'move' | 'size' | 'start' | 'end'; id?: number; sx: number; sy: number; ox: number; oy: number; ow?: number; oh?: number; ex?: number; ey?: number; origins?: Map<number, { x: number; y: number }>; moved?: boolean };

/** Where each card is drawn: free cards where they were put, cards in a column stacked inside it. */
function layout(items: Item[], loose: Set<number>) {
  const pos = new Map<number, Box>();
  const kids = new Map<number, Item[]>();
  const ids = new Set(items.map((x) => x.id));
  const inside = (it: Item) => it.parent_id != null && !loose.has(it.id) && ids.has(it.parent_id);
  for (const it of items) if (inside(it)) { const l = kids.get(it.parent_id!) || []; l.push(it); kids.set(it.parent_id!, l); }
  for (const it of items) {
    if (inside(it)) continue;
    if (it.kind === 'line') { const d = it.data; const dx = d.dx ?? 200; const dy = d.dy ?? 0; pos.set(it.id, { x: Math.min(it.x, it.x + dx), y: Math.min(it.y, it.y + dy), w: Math.abs(dx), h: Math.abs(dy) }); continue; }
    if (it.kind !== 'column') { pos.set(it.id, { x: it.x, y: it.y, w: it.w, h: it.h }); continue; }
    let y = it.y + COL_HEAD;
    for (const k of (kids.get(it.id) || []).sort((a, b) => a.y - b.y || a.id - b.id)) { pos.set(k.id, { x: it.x + COL_PAD, y, w: it.w - COL_PAD * 2, h: k.h }); y += k.h + COL_GAP; }
    pos.set(it.id, { x: it.x, y: it.y, w: it.w, h: Math.max(it.h, y - it.y + COL_PAD + 34) });
  }
  return { pos, kids };
}

/** One board: an endless canvas with a tool rail (click or drag a tool onto the board), right-click menus,
 *  columns that hold cards, multi-select, copy and paste between boards, and saving as you go. */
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
  const [save, setSave] = useState<SaveState>('saved');
  const [loose, setLoose] = useState<Set<number>>(new Set()); // cards being dragged out of (or into) a column
  const [dropCol, setDropCol] = useState<number | null>(null);
  const [drawing, setDrawing] = useState<number | null>(null);
  const [pen, setPen] = useState({ c: PENS[0], w: 3 });
  const [live, setLive] = useState<string>('');
  const [binOpen, setBinOpen] = useState(false);
  const [view, setView] = useState(() => { try { return JSON.parse(localStorage.getItem(`moodboard-view-${id}`) || '') as { x: number; y: number; s: number }; } catch { return { x: 40, y: 40, s: 1 }; } });
  const stage = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const fileAt = useRef<{ x: number; y: number; parent?: number | null } | null>(null);
  const pasteAt = useRef<{ x: number; y: number } | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const pasteRun = useRef(0);
  const clickRun = useRef(0);
  const drag = useRef<Drag | null>(null);
  const dropRef = useRef<number | null>(null);
  const toolDrag = useRef<{ tool: ToolId; sx: number; sy: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ tool: ToolId; x: number; y: number } | null>(null);
  const stroke = useRef<{ id: number; pts: number[][] } | null>(null);
  const itemsRef = useRef(items); itemsRef.current = items;
  const { pos, kids } = useMemo(() => layout(items, loose), [items, loose]);
  const posRef = useRef(pos); posRef.current = pos;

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
    setBoard(null); setSel([]); setMenu(null); setError(''); setDrawing(null); setLoose(new Set());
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
  useEffect(() => { try { localStorage.setItem(`moodboard-view-${id}`, JSON.stringify(view)); } catch { /* ignore */ } }, [view, id]);

  const toBoard = (cx: number, cy: number) => { const r = stage.current!.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.s, y: (cy - r.top - view.y) / view.s }; };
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
  /** The column under a point of the board (not counting the cards being moved). */
  const columnAt = (p: { x: number; y: number }, skip: Set<number> = new Set()) => {
    const cols = itemsRef.current.filter((c) => c.kind === 'column' && !skip.has(c.id)).sort((a, b) => b.z - a.z);
    return cols.find((c) => { const b = posRef.current.get(c.id); return b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }) || null;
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
  async function addPictures(files: File[], at?: { x: number; y: number; parent?: number | null }) {
    let p: { x: number; y: number; parent?: number | null } = at || center();
    const pics = files.filter((x) => x.type.startsWith('image/'));
    if (!pics.length && files.length) { toast('Only pictures can be dropped on the board', 'error'); return; }
    for (const f of pics) {
      try {
        const s = await storePicture(f, f.name); const w = Math.min(360, s.width || 280); const h = s.width && s.height ? Math.round((w * s.height) / s.width) : 220;
        await add({ kind: 'image', image_src: s.src, text: f.name.replace(/\.[a-z0-9]+$/i, ''), x: p.x, y: p.parent ? endOf(p.parent) : p.y, w, h, parent_id: p.parent ?? null }); p = { ...p, x: p.x + 30, y: p.y + 30 };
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
    if (at === CLICKED) at = freeSpot(tool === 'link' ? 240 : 300, tool === 'link' ? 160 : 220);
    if (tool === 'picture') { fileAt.current = { ...at, parent }; file.current?.click(); return; }
    if (tool === 'link') { void addLink(at, parent); return; }
    const pre = PRESETS[tool];
    const spot = at === CLICKED ? freeSpot(pre.w ?? 240, tool === 'line' ? 30 : pre.h ?? 160) : at;
    const p = { x: Math.round(spot.x - (viaDrop ? 20 : 0)), y: parent ? endOf(parent) : Math.round(spot.y - (viaDrop ? 20 : 0)), parent_id: parent };
    const made = await add({ ...pre, ...p });
    if (made && tool === 'sketch') setDrawing(made.id);
  }

  const selectedItems = () => itemsRef.current.filter((x) => sel.includes(x.id));
  const card = (it: Item, extra?: Partial<CardData>): CardData => {
    const b = posRef.current.get(it.id); const v = { ...it, ...timers.current.get(it.id)?.v };
    return { kind: v.kind, x: b?.x ?? v.x, y: b?.y ?? v.y, w: b?.w ?? v.w, h: v.h, color: v.color, text: v.text, image_src: v.image_src, url: v.url, data: v.data, ...extra };
  };
  /** The chosen cards as data: a chosen column brings its cards along. */
  const cardsOf = (list: Item[]): CardData[] => {
    const out: CardData[] = []; const ids = new Set(list.map((x) => x.id));
    for (const it of list) {
      if (it.parent_id != null && ids.has(it.parent_id)) continue;
      if (it.kind === 'column') {
        out.push({ ...card(it), h: it.h, ref: `c${it.id}` });
        for (const k of itemsRef.current.filter((x) => x.parent_id === it.id).sort((a, b) => a.y - b.y)) out.push({ ...card(k), w: k.w, y: k.y, parent_ref: `c${it.id}` });
      } else if (it.kind === 'line') out.push({ ...card(it), x: it.x, y: it.y, w: it.w });
      else out.push(card(it));
    }
    return out;
  };
  async function removeMany(list: Item[]) {
    if (!list.length) return;
    const ids = list.map((x) => x.id);
    const homes = itemsRef.current.filter((x) => x.parent_id != null && ids.includes(x.parent_id) && !ids.includes(x.id)).map((x) => ({ id: x.id, parent_id: x.parent_id, y: x.y }));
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
      const words = (c: CardData) => c.kind === 'todo' ? [c.text, ...(c.data.items || []).map((i) => `${i.done ? '☑' : '☐'} ${i.t}`)].filter(Boolean).join('\n') : c.kind === 'swatch' ? [c.text, c.color].filter(Boolean).join(' ') : c.text || c.url || (c.kind === 'image' ? 'Picture' : '');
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
      const text = (e.clipboardData?.getData('text/plain') || '').trim();
      if (!cards && cardClip && text && text === cardClip.text) cards = cardClip.cards;
      if (cards?.length) { e.preventDefault(); void pasteCards(cards, at); return; }
      const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); void addPictures(files, at); return; }
      if (!text) return;
      e.preventDefault();
      if (/^https?:\/\/\S+$/i.test(text)) void add({ kind: 'link', url: text, text: null, ...at });
      else if (/^#[0-9a-f]{6}$/i.test(text)) void add({ ...PRESETS.swatch, color: text.toLowerCase(), ...at });
      else if (/^[-*•☐☑] /m.test(text) && text.split('\n').length > 1) {
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        const tasks = lines.filter((l) => /^[-*•☐☑] /.test(l)); const title = lines.find((l) => !/^[-*•☐☑] /.test(l)) || '';
        void add({ ...PRESETS.todo, text: title, h: Math.min(600, 90 + tasks.length * 28), data: { items: tasks.map((l) => ({ t: l.slice(2), done: l.startsWith('☑') })) }, ...at });
      } else void add({ ...PRESETS.note, text, ...at });
    };
    document.addEventListener('copy', copy); document.addEventListener('cut', cut); document.addEventListener('paste', paste);
    return () => { document.removeEventListener('copy', copy); document.removeEventListener('cut', cut); document.removeEventListener('paste', paste); };
  });

  const zoom = (f: number, cx?: number, cy?: number) => setView((v) => {
    const s = Math.max(0.15, Math.min(3, v.s * f));
    const r = stage.current!.getBoundingClientRect(); const px = (cx ?? r.left + r.width / 2) - r.left; const py = (cy ?? r.top + r.height / 2) - r.top;
    return { s, x: px - ((px - v.x) * s) / v.s, y: py - ((py - v.y) * s) / v.s };
  });
  const actual = () => zoom(1 / view.s);
  const fit = () => {
    const boxes = [...pos.values()];
    if (!boxes.length) { setView({ x: 40, y: 40, s: 1 }); return; }
    const r = stage.current!.getBoundingClientRect();
    const minX = Math.min(...boxes.map((i) => i.x)); const minY = Math.min(...boxes.map((i) => i.y));
    const maxX = Math.max(...boxes.map((i) => i.x + i.w)); const maxY = Math.max(...boxes.map((i) => i.y + i.h));
    const s = Math.max(0.15, Math.min(1.5, Math.min((r.width - 80) / (maxX - minX || 1), (r.height - 80) / (maxY - minY || 1))));
    setView({ s, x: 40 - minX * s + (r.width - 80 - (maxX - minX) * s) / 2, y: 40 - minY * s });
  };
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
      const tool = TOOLS.find((x) => x.key.toLowerCase() === k && !e.shiftKey);
      if (tool) { e.preventDefault(); void applyTool(tool.id, { x: at.x - 20, y: at.y - 20 }); return; }
      if (k === 'f') { e.preventDefault(); fit(); return; }
      if (k === '1') { e.preventDefault(); actual(); return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1.2); return; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); zoom(1 / 1.2); return; }
      if (e.key === 'Tab' && itemsRef.current.length) {
        e.preventDefault(); const xs = [...itemsRef.current].filter((x) => pos.has(x.id)).sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y || pos.get(a.id)!.x - pos.get(b.id)!.x);
        const i = one ? xs.findIndex((x) => x.id === one.id) : -1; const n = xs[(i + (e.shiftKey ? -1 : 1) + xs.length) % xs.length]; if (n) setSel([n.id]); return;
      }
      if (e.key === 'Escape' && list.length) { e.preventDefault(); setSel([]); return; }
      if (!list.length) return;
      if (e.key === 'Enter' && one && !['image', 'line'].includes(one.kind)) { e.preventDefault(); if (one.kind === 'board' && one.data.board_id) openBoard(one); else editText(one); return; }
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

  function down(e: React.PointerEvent, mode: Drag['mode'], it?: Item) {
    if (e.button !== 0) return;
    if (mode !== 'pan') e.stopPropagation();
    if (mode === 'pan' && (e.target as HTMLElement).closest('.mb-card, .mb-line')) return;
    setMenu(null);
    if (drawing != null && it?.id !== drawing) setDrawing(null);
    if (document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    stage.current?.focus({ preventScroll: true });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    let group = sel;
    if (it) {
      if (multi && mode === 'move') group = sel.includes(it.id) ? sel.filter((x) => x !== it.id) : [...sel, it.id];
      else if (!sel.includes(it.id)) group = [it.id];
      setSel(group);
    } else if (!multi) { group = []; setSel([]); }
    const origins = new Map<number, { x: number; y: number }>();
    if (mode === 'move' && it) {
      const chosen = itemsRef.current.filter((x) => group.includes(x.id) || x.id === it.id);
      const ids = new Set(chosen.map((x) => x.id));
      for (const x of chosen) { if (x.parent_id != null && ids.has(x.parent_id)) continue; const b = pos.get(x.id); origins.set(x.id, x.kind === 'line' ? { x: x.x, y: x.y } : { x: b?.x ?? x.x, y: b?.y ?? x.y }); }
    }
    const b = it ? pos.get(it.id) : undefined;
    drag.current = { mode, id: it?.id, sx: e.clientX, sy: e.clientY, ox: mode === 'pan' ? view.x : it ? it.x : 0, oy: mode === 'pan' ? view.y : it ? it.y : 0, ow: b?.w ?? it?.w, oh: it?.h,
      ex: it ? it.x + (it.data.dx ?? 0) : 0, ey: it ? it.y + (it.data.dy ?? 0) : 0, origins };
    if (it && !multi && mode === 'move' && it.parent_id == null) { const top = Math.max(0, ...items.map((x) => x.z)); if (it.z < top) void patch(it, { z: top + 1 }); }
  }
  function move(e: React.PointerEvent) {
    if (stage.current) pointer.current = toBoard(e.clientX, e.clientY);
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.sx; const dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    if (!d.moved && d.mode === 'move') {
      // Cards leave their column as soon as they move; they keep the place and width they were drawn with.
      const out = [...(d.origins?.keys() || [])].filter((k) => itemsRef.current.find((x) => x.id === k)?.parent_id != null);
      if (out.length) {
        setLoose((s) => new Set([...s, ...out]));
        setItems((xs) => xs.map((x) => (out.includes(x.id) ? { ...x, w: posRef.current.get(x.id)?.w ?? x.w } : x)));
      }
    }
    d.moved = true;
    const p = pointer.current!;
    if (d.mode === 'pan') setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
    else if (d.mode === 'move') {
      setItems((xs) => xs.map((x) => { const o = d.origins?.get(x.id); return o ? { ...x, x: o.x + dx / view.s, y: o.y + dy / view.s } : x; }));
      const movable = [...(d.origins?.keys() || [])].every((k) => !['column', 'line'].includes(itemsRef.current.find((x) => x.id === k)?.kind || ''));
      const col = movable ? columnAt(p, new Set(d.origins?.keys()))?.id ?? null : null;
      dropRef.current = col; setDropCol(col);
    } else if (d.mode === 'size') setItems((xs) => xs.map((x) => (x.id !== d.id ? x : { ...x, w: x.parent_id != null ? x.w : Math.max(60, (d.ow ?? x.w) + dx / view.s), h: Math.max(x.kind === 'heading' ? 36 : 50, (d.oh ?? x.h) + dy / view.s) })));
    else if (d.mode === 'end') setItems((xs) => xs.map((x) => (x.id !== d.id ? x : { ...x, data: { ...x.data, dx: p.x - x.x, dy: p.y - x.y } })));
    else if (d.mode === 'start') setItems((xs) => xs.map((x) => (x.id !== d.id ? x : { ...x, x: p.x, y: p.y, data: { ...x.data, dx: d.ex! - p.x, dy: d.ey! - p.y } })));
  }
  function up() {
    const d = drag.current; drag.current = null;
    const target = dropRef.current; dropRef.current = null; setDropCol(null);
    if (!d || d.mode === 'pan') return;
    if (!d.moved) { setLoose(new Set()); return; }
    const it = itemsRef.current.find((x) => x.id === d.id);
    if (d.mode === 'size') { if (it) void patch(it, { w: Math.round(it.w), h: Math.round(it.h) }); return; }
    if (d.mode === 'start' || d.mode === 'end') { if (it) void patch(it, { x: Math.round(it.x), y: Math.round(it.y), data: { ...it.data, dx: Math.round(it.data.dx ?? 0), dy: Math.round(it.data.dy ?? 0) } }); return; }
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

  // Sketch: strokes drawn with the pointer while the sketch is open for drawing (smoothed, saved stroke by stroke).
  const sketchPoint = (e: React.PointerEvent, it: Item) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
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

  if (error) return <div className="page"><div className="alert">{error}</div><Link to="/moodboard" className="btn mt-4">All boards</Link></div>;
  if (!board) return <div className="page"><div className="skeleton" style={{ height: 400 }} /></div>;
  const list = items.filter((x) => sel.includes(x.id));
  const selected = list.length === 1 ? list[0] : null;
  const tintable = list.filter((x) => x.kind === 'note' || x.kind === 'column' || x.kind === 'line');
  const freeCount = boards.filter((b) => FREE.includes(b.context_type)).length;
  const isFree = FREE.includes(board.context_type);
  const boardName = (bid?: number | null) => boards.find((b) => b.id === bid);
  const zOf = (it: Item) => (it.parent_id != null && !loose.has(it.id) ? (items.find((c) => c.id === it.parent_id)?.z ?? 0) + 1 : it.z) + (loose.has(it.id) ? 100000 : 0);
  const auto = (it: Item) => !it.text && sel.length === 1 && sel[0] === it.id;

  const body = (it: Item) => {
    const todo = (xs: Todo[]) => later(it.id, { data: { ...it.data, items: xs } });
    const focusTask = (n: number) => window.setTimeout(() => { const l = document.querySelectorAll(`[data-card="${it.id}"] .mb-todo-t`); (l[n < 0 ? l.length - 1 : Math.min(n, l.length - 1)] as HTMLInputElement | undefined)?.focus(); }, 0);
    switch (it.kind) {
      case 'note': return <textarea className="mb-text" defaultValue={it.text || ''} placeholder={it.color === 'clear' ? 'Write text…' : 'Write an idea…'} aria-label={it.color === 'clear' ? 'Text' : 'Idea'}
        onFocus={() => setSel([it.id])} onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} autoFocus={auto(it)} />;
      case 'heading': return <textarea className="mb-text mb-heading" defaultValue={it.text || ''} placeholder="Heading" aria-label="Heading" rows={1}
        onFocus={() => setSel([it.id])} onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} autoFocus={auto(it)} />;
      case 'image': return it.image_src ? <img src={it.image_src} alt={it.text || 'Picture'} draggable={false} /> : null;
      case 'link': return it.url ? <div className="mb-link">
        <div className="mb-link-top"><Icon name="link" size={14} /><span className="mb-host">{host(it.url)}</span></div>
        <a href={it.url} target="_blank" rel="noreferrer noopener" title={it.url}>{it.url}</a>
        <textarea className="mb-text small" defaultValue={it.text || ''} placeholder="Why it matters…" aria-label="Note about the link" onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} /></div> : null;
      case 'todo': {
        const xs = it.data.items || []; const done = xs.filter((x) => x.done).length;
        return <div className="mb-todo">
          <div className="mb-todo-head">
            <input className="mb-todo-title" defaultValue={it.text || ''} placeholder="To-do list" aria-label="To-do list title" onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} />
            {xs.length > 0 && <span className="faint num">{done}/{xs.length}</span>}
          </div>
          {xs.length > 0 && <div className="mb-todo-bar" aria-hidden><span style={{ width: `${(done / xs.length) * 100}%` }} /></div>}
          <ul>{xs.map((x, i) => (
            <li key={i} className={x.done ? 'done' : ''}>
              <input type="checkbox" checked={x.done} aria-label={`Done: ${x.t || 'task'}`} onChange={() => patch(it, { data: { ...it.data, items: xs.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) } })} />
              <input className="mb-todo-t" value={x.t} placeholder="Task" aria-label={`Task ${i + 1}`} autoFocus={i === xs.length - 1 && !x.t && sel[0] === it.id && sel.length === 1}
                onChange={(e) => todo(xs.map((y, j) => (j === i ? { ...y, t: e.target.value } : y)))} onBlur={() => flush(it.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); const n = [...xs]; n.splice(i + 1, 0, { t: '', done: false }); todo(n); focusTask(i + 1); }
                  else if (e.key === 'Backspace' && !x.t && xs.length > 1) { e.preventDefault(); todo(xs.filter((_, j) => j !== i)); focusTask(i - 1); }
                  else if (e.key === 'ArrowDown') { e.preventDefault(); focusTask(i + 1); }
                  else if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); focusTask(i - 1); }
                  else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); patch(it, { data: { ...it.data, items: xs.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) } }); }
                }} />
            </li>))}</ul>
          <button type="button" className="linkbtn mb-todo-add" onClick={() => { todo([...xs, { t: '', done: false }]); focusTask(-1); }}>+ Add a task</button>
        </div>;
      }
      case 'column': {
        const n = (kids.get(it.id) || []).length;
        return <div className="mb-col-head"><input defaultValue={it.text || ''} placeholder="Column" aria-label="Column title" onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} autoFocus={auto(it)} />
          <span className="faint num" title={`${n} card${n === 1 ? '' : 's'}`}>{n}</span>{n === 0 && <div className="mb-col-empty">Drag cards here</div>}</div>;
      }
      case 'board': {
        const target = boardName(it.data.board_id);
        if (it.data.board_id && !target && boards.length) return <div className="mb-board pick"><Icon name="boards" size={26} /><span className="faint">The linked board was deleted.</span><button type="button" className="linkbtn" onClick={() => patch(it, { data: { board_id: null } })}>Link another board</button></div>;
        return target ? (
          <button type="button" className="mb-board" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openBoard(it); } }} title="Double-click to open">
            <Icon name="boards" size={30} /><span className="t">{target.title}</span><span className="faint" style={{ fontSize: 12 }}>{target.items} card{target.items === 1 ? '' : 's'} · double-click to open</span>
          </button>
        ) : (
          <div className="mb-board pick">
            <Icon name="boards" size={26} />
            <select className="select" value="" aria-label="Board to open from this card" onChange={(e) => { if (e.target.value) void patch(it, { data: { board_id: Number(e.target.value) } }); }}>
              <option value="">Choose a board…</option>
              {boards.filter((b) => b.id !== board.id).map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
            <button type="button" className="linkbtn" disabled={freeCount >= BOARD_LIMIT} title={freeCount >= BOARD_LIMIT ? `All ${BOARD_LIMIT} infinite boards are in use` : undefined}
              onClick={async () => { const b = await makeBoard(null, toast); if (b) { await loadBoards(); void patch(it, { data: { board_id: b.id } }); } }}>or make a new board</button>
          </div>
        );
      }
      case 'swatch': return <div className="mb-swatch">
        <label className="chip" style={{ background: it.color || '#8a3ffc' }} title="Change the colour"><input type="color" value={it.color || '#8a3ffc'} aria-label="Swatch colour" onChange={(e) => later(it.id, { color: e.target.value })} onBlur={() => flush(it.id)} /></label>
        <input className="mb-sw-name" defaultValue={it.text || ''} placeholder="Name" aria-label="Colour name" onChange={(e) => later(it.id, { text: e.target.value })} onBlur={() => flush(it.id)} />
        <button type="button" className="mb-hex num" title="Copy the colour code" onClick={() => { void navigator.clipboard.writeText((it.color || '').toUpperCase()).then(() => toast(`${(it.color || '').toUpperCase()} copied`, 'ok')).catch(() => toast('Could not copy the colour code', 'error')); }}>{(it.color || '').toUpperCase()}</button>
      </div>;
      case 'sketch': {
        const on = drawing === it.id;
        return <>
          <svg className={`mb-sketch ${on ? 'on' : ''}`} viewBox={`0 0 ${it.data.vw || 320} ${it.data.vh || 240}`} preserveAspectRatio="none" role="img" aria-label={on ? 'Sketch: drawing' : 'Sketch'}
            onPointerDown={(e) => drawDown(e, it)} onPointerMove={(e) => drawMove(e, it)} onPointerUp={() => drawUp(it)} onPointerCancel={() => drawUp(it)}>
            {(it.data.paths || []).map((p, i) => <path key={i} d={p.d} stroke={p.c} strokeWidth={p.w} fill="none" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
            {on && live && <path d={live} stroke={pen.c} strokeWidth={pen.w} fill="none" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
          </svg>
          {!on && !(it.data.paths || []).length && <div className="mb-sketch-hint">Double-click to draw</div>}
          {on && <div className="mb-pen" onPointerDown={(e) => e.stopPropagation()} role="toolbar" aria-label="Pen">
            {PENS.map((c) => <button key={c} type="button" className={`mb-pen-c ${pen.c === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Pen colour ${c}`} aria-pressed={pen.c === c} onClick={() => setPen((p) => ({ ...p, c }))} />)}
            <span className="tmr-sep" />
            {[2, 4, 8].map((w) => <button key={w} type="button" className={`mb-pen-w ${pen.w === w ? 'on' : ''}`} aria-label={`Pen size ${w}`} aria-pressed={pen.w === w} onClick={() => setPen((p) => ({ ...p, w }))}><span style={{ width: w + 2, height: w + 2 }} /></button>)}
            <span className="tmr-sep" />
            <button type="button" className="linkbtn" onClick={() => undoStroke(it)} disabled={!(it.data.paths || []).length} title="Undo the last stroke (Ctrl+Z)">Undo</button>
            <button type="button" className="linkbtn" onClick={() => { if ((it.data.paths || []).length && window.confirm('Clear the whole sketch?')) void patch(it, { data: { ...it.data, paths: [] } }); }} disabled={!(it.data.paths || []).length}>Clear</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDrawing(null)}>Done</button>
          </div>}
        </>;
      }
      default: return null;
    }
  };

  return (
    <div className="page mb-page">
      <div className="mb-head">
        <div style={{ minWidth: 0 }}>
          <div className="crumb"><span className="bar" /><span className="label"><Link to="/moodboard">Idea Moodboard</Link> · {CONTEXT[board.context_type]}</span></div>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1 className="mb-title">{board.title}</h1>
            <select className="select mb-switch" value={board.id} onChange={(e) => navigate(`/moodboard/${e.target.value}`)} aria-label="Switch board">
              {boards.map((b) => <option key={b.id} value={b.id}>{b.title}{FREE.includes(b.context_type) ? '' : ` (${CONTEXT[b.context_type]})`}</option>)}
            </select>
            <button className="btn btn-sm" disabled={freeCount >= BOARD_LIMIT} title={freeCount >= BOARD_LIMIT ? `All ${BOARD_LIMIT} infinite boards are in use` : `Make another infinite board (${freeCount} of ${BOARD_LIMIT} used)`} onClick={() => makeBoard(navigate, toast)}><Icon name="plus" />New board</button>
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
          {list.length > 0 && (<>
            <span className="tmr-sep" />
            {list.length > 1 && <span className="faint num" style={{ fontSize: 12.5 }}>{list.length} selected</span>}
            {tintable.length > 0 && <div className="mb-colors" role="radiogroup" aria-label="Card colour">{[...COLORS, ...(tintable.every((n) => n.kind === 'note') ? ['clear'] : [])].map((c) => (
              <button key={c} role="radio" aria-checked={tintable.every((n) => n.color === c)} aria-label={c === 'clear' ? 'Text only (no background)' : c} title={c === 'clear' ? 'Text only' : c}
                className={`mb-sw mb-c-${c} ${tintable.every((n) => n.color === c) ? 'on' : ''}`} onClick={() => { for (const n of tintable) void patch(n, { color: c }); }} />))}</div>}
            <button className="btn btn-sm btn-ghost" onClick={() => removeMany(list)}><Icon name="trash" />Remove</button>
          </>)}
          <span className="tmr-sep" />
          <button className="icon-btn sm" onClick={() => zoom(1 / 1.2)} aria-label="Zoom out (−)">−</button>
          <button className="mb-zoom num linkbtn" onClick={actual} title="Actual size (1)">{Math.round(view.s * 100)}%</button>
          <button className="icon-btn sm" onClick={() => zoom(1.2)} aria-label="Zoom in (+)">+</button>
          <button className="btn btn-sm" onClick={fit} title="Fit all cards (F)">Fit</button>
        </div>
      </div>
      <div className="mb-body">
        <div className="mb-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools: click to add, or drag onto the board">
          {TOOLS.map((t) => (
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
            </button>
          ))}
          <input ref={file} type="file" hidden multiple accept="image/*" onChange={(e) => { const fs = Array.from(e.target.files || []); e.target.value = ''; void addPictures(fs, fileAt.current || undefined); fileAt.current = null; }} />
        </div>
        <div ref={stage} className={`mb-stage ${drawing != null ? 'drawing' : ''}`} tabIndex={0} aria-label={`Moodboard ${board.title}. Right-click for everything you can add. Double-click to add a note; paste pictures, links, text or cards.`}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${28 * view.s}px ${28 * view.s}px` }}
          onPointerDown={(e) => down(e, 'pan')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onPointerLeave={() => { if (!drag.current) pointer.current = null; }}
          onContextMenu={(e) => {
            const c = (e.target as HTMLElement).closest('[data-card]');
            if ((e.target as HTMLElement).closest('textarea, input, select')) return; // text inside a card gets the system's editing menu
            e.preventDefault(); openMenu(e.clientX, e.clientY, c ? Number(c.getAttribute('data-card')) : null);
          }}
          onWheel={(e) => { setMenu(null); if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); } else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) })); }}
          onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('.mb-card, .mb-line')) { const p = toBoard(e.clientX, e.clientY); void applyTool('note', { x: p.x - 20, y: p.y - 20 }); } }}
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
          <div className="mb-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
            {items.map((it) => {
              const b = pos.get(it.id); if (!b) return null;
              if (it.kind === 'line') {
                const dx = it.data.dx ?? 200; const dy = it.data.dy ?? 0; const pad = 14;
                const x1 = it.x - b.x + pad; const y1 = it.y - b.y + pad; const x2 = x1 + dx; const y2 = y1 + dy;
                const color = LINE_HEX[it.color || ''] || 'var(--text-2)';
                const on = sel.includes(it.id);
                return (
                  <div key={it.id} data-card={it.id} className={`mb-line ${on ? 'sel' : ''}`} style={{ left: b.x - pad, top: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, zIndex: it.z }}>
                    <svg width={b.w + pad * 2} height={b.h + pad * 2} aria-label={it.data.arrow ? 'Arrow' : 'Line'} role="img">
                      <defs><marker id={`ah${it.id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill={color} /></marker></defs>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} className="hit" onPointerDown={(e) => down(e, 'move', it)} />
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={2.5} strokeLinecap="round" markerEnd={it.data.arrow ? `url(#ah${it.id})` : undefined} pointerEvents="none" />
                    </svg>
                    {on && <><span className="mb-end" style={{ left: x1 - 6, top: y1 - 6 }} onPointerDown={(e) => down(e, 'start', it)} aria-hidden /><span className="mb-end" style={{ left: x2 - 6, top: y2 - 6 }} onPointerDown={(e) => down(e, 'end', it)} aria-hidden /></>}
                  </div>
                );
              }
              const inCol = it.parent_id != null && !loose.has(it.id);
              const cls = ['mb-card', `k-${it.kind}`, `mb-c-${it.kind === 'swatch' ? 'none' : it.color || 'none'}`, sel.includes(it.id) ? 'sel' : '', inCol ? 'in-col' : '', loose.has(it.id) ? 'lifted' : '', dropCol === it.id ? 'drop' : '', drawing === it.id ? 'drawing' : ''].filter(Boolean).join(' ');
              return (
                <div key={it.id} data-card={it.id} className={cls} style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: zOf(it) }}
                  onDoubleClick={(e) => { if (it.kind === 'sketch') { e.stopPropagation(); setDrawing(it.id); } else if (it.kind === 'board' && it.data.board_id) { e.stopPropagation(); openBoard(it); } }}
                  onPointerDown={(e) => { if ((e.target as HTMLElement).closest('textarea, input, a, button, select, .mb-sketch.on, .mb-swatch .chip')) { if (!sel.includes(it.id)) setSel([it.id]); e.stopPropagation(); return; } down(e, 'move', it); }}>
                  <div className="mb-grip" title="Drag to move">
                    <button type="button" className="mb-x" aria-label="Remove card" onClick={() => void removeMany([it])}>×</button>
                  </div>
                  {body(it)}
                  <span className="mb-size" onPointerDown={(e) => down(e, 'size', it)} aria-hidden />
                </div>
              );
            })}
          </div>
          {items.length === 0 && <div className="mb-empty">Click or drag a tool from the left onto the board. Right-click anywhere for more, or double-click to write a note. Paste or drop pictures, links and copied cards. Drag the background to move; Ctrl + scroll to zoom.</div>}
        </div>
      </div>
      {ghost && (() => { const t = TOOLS.find((x) => x.id === ghost.tool)!; const pre = PRESETS[ghost.tool as keyof typeof PRESETS]; const sc = view.s;
        return <div className={`mb-ghost k-${ghost.tool}`} aria-hidden style={{ left: ghost.x - 20 * sc, top: ghost.y - 20 * sc, width: (pre?.w ?? 240) * sc, height: (ghost.tool === 'line' ? 24 : pre?.h ?? 160) * sc }}><Icon name={t.icon} size={22} /><span>{t.label}</span></div>; })()}
      {binOpen && <RemovedPanel boardId={board.id} onClose={() => setBinOpen(false)} onRestored={(ids) => { void reload().then(() => setSel(ids)); }} />}
      {menu && <BoardMenu menu={menu} close={() => { setMenu(null); stage.current?.focus({ preventScroll: true }); }} count={list.length} card={menu.card != null ? items.find((x) => x.id === menu.card) || null : null}
        tintable={tintable} actions={{
          tool: (t: ToolId) => applyTool(t, menu.at, true),
          paste: () => { pasteAt.current = menu.at; native('paste'); }, copy: () => native('copy'), cut: () => native('cut'), duplicate,
          front: toFront, back: toBack, remove: () => removeMany(list), edit: () => selected && editText(selected),
          open: () => { const it = menu.card != null ? items.find((x) => x.id === menu.card) : null; if (!it) return; if (it.kind === 'board') { openBoard(it); return; } if (it.url) { if (desktop) void desktop.openExternal(it.url); else window.open(it.url, '_blank', 'noopener'); } },
          copyLink: () => { const u = menu.card != null ? items.find((x) => x.id === menu.card)?.url : null; if (u) void navigator.clipboard.writeText(u).then(() => toast('Link address copied', 'ok')).catch(() => toast('Could not copy the link', 'error')); },
          arrow: () => { if (selected?.kind === 'line') void patch(selected, { data: { ...selected.data, arrow: !selected.data.arrow } }); },
          takeOut: () => { for (const it of list.filter((x) => x.parent_id != null)) takeOut(it); },
          relink: () => { if (selected?.kind === 'board') void patch(selected, { data: { board_id: null } }); },
          color: (c: string) => { for (const n of tintable) void patch(n, { color: c }); },
          all: () => setSel(items.map((x) => x.id)), fit, actual, save: () => saveAll(true),
        }} />}
    </div>
  );
}

const KIND_LABEL: Record<Kind, string> = { note: 'Note', image: 'Picture', link: 'Link', heading: 'Heading', todo: 'To-do list', column: 'Column', board: 'Board link', swatch: 'Colour', line: 'Line', sketch: 'Sketch' };
const KIND_ICON: Record<Kind, string> = { note: 'note', image: 'image', link: 'link', heading: 'heading', todo: 'todo', column: 'column', board: 'boards', swatch: 'swatch', line: 'arrow', sketch: 'pen' };

/** Every card removed from this board, newest first, each one ready to bring back where it was. Nothing removed is lost. */
function RemovedPanel({ boardId, onClose, onRestored }: { boardId: number; onClose: () => void; onRestored: (ids: number[]) => void }) {
  const { toast } = useApp();
  const [list, setList] = useState<Item[] | null>(null);
  const [q, setQ] = useState('');
  const load = () => api.get<Item[]>(`/moodboards/${boardId}/removed`).then((xs) => setList(xs.map(norm))).catch((e) => { toast((e as Error).message, 'error'); setList([]); });
  useEffect(() => { void load(); }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (it: Item) => {
    const k = it.kind === 'note' && it.color === 'clear' ? 'Text' : KIND_LABEL[it.kind];
    const words = it.kind === 'todo' ? [it.text, ...(it.data.items || []).map((i) => i.t)].filter(Boolean).join(' · ') : it.kind === 'swatch' ? [it.text, it.color?.toUpperCase()].filter(Boolean).join(' ') : it.kind === 'sketch' ? `${(it.data.paths || []).length} strokes` : it.text || it.url || '';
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

type MenuActions = Record<'paste' | 'copy' | 'cut' | 'duplicate' | 'front' | 'back' | 'remove' | 'edit' | 'open' | 'copyLink' | 'arrow' | 'takeOut' | 'relink' | 'all' | 'fit' | 'actual' | 'save', () => unknown> & { color: (c: string) => void; tool: (t: ToolId) => unknown };

/** The board's right-click menu: what can be added here, or what can be done with the chosen cards. Arrow keys move, Enter chooses, Esc closes. */
function BoardMenu({ menu, close, card, count, tintable, actions }: { menu: Menu; close: () => void; card: Item | null; count: number; tintable: Item[]; actions: MenuActions }) {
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
  const run = (fn: () => unknown) => () => { close(); void fn(); };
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
        {count === 1 && k && !['image', 'line', 'board', 'sketch'].includes(k) && <MenuItem close={close} label={k === 'link' ? 'Edit note' : k === 'swatch' ? 'Name the colour' : 'Edit text'} keys="Enter" icon="edit" fn={actions.edit} />}
        {count === 1 && k === 'link' && <><MenuItem close={close} label="Open link" icon="link" fn={actions.open} /><MenuItem close={close} label="Copy link address" fn={actions.copyLink} /></>}
        {count === 1 && k === 'line' && <MenuItem close={close} label={card.data.arrow ? 'Plain line (no arrow head)' : 'Add arrow head'} icon="arrow" fn={actions.arrow} />}
        {card.parent_id != null && <MenuItem close={close} label="Take out of the column" icon="column" fn={actions.takeOut} />}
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
          <div className="mi-colors" role="group" aria-label="Colour">{[...COLORS, ...(tintable.every((n) => n.kind === 'note') ? ['clear'] : [])].map((c) => (
            <button key={c} type="button" role="menuitemradio" aria-checked={tintable.every((n) => n.color === c)} aria-label={c === 'clear' ? 'Text only (no background)' : `Colour ${c}`} title={c === 'clear' ? 'Text only' : c}
              className={`mb-sw mb-c-${c} ${tintable.every((n) => n.color === c) ? 'on' : ''}`} onClick={run(() => actions.color(c))} />))}</div>
        </>)}
        <div className="mi-sep" />
        <MenuItem close={close} label={`Remove${many}`} keys="Del" icon="trash" fn={actions.remove} />
      </>) : (<>
        <div className="mi-h">Add here</div>
        {TOOLS.map((t) => <MenuItem close={close} key={t.id} label={t.id === 'picture' || t.id === 'link' ? `${t.label}…` : t.label} keys={t.key} icon={t.icon} fn={() => actions.tool(t.id)} />)}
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
