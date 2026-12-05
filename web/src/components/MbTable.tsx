import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

/** A moodboard table: up to 10,000 rows and 10,000 columns. Only filled cells are kept ("row:column" → text) and only
 *  the cells on screen are drawn, so a very large table opens, scrolls and edits as quickly as a small one. */
export const T_MAX = 10000;
export const ROW_H = 30;
export const COL_W = 120;
const MIN_W = 40; const MAX_W = 1200;
export interface TableData { nr?: number; nc?: number; cells?: Record<string, string>; head?: boolean; cw?: Record<number, number>; rows?: string[][] }
export interface Table { nr: number; nc: number; cells: Record<string, string>; head: boolean; cw: Record<number, number> }
export interface Range { r0: number; c0: number; r1: number; c1: number }

const clampN = (v: unknown, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(1, Math.min(T_MAX, n)) : d; };
/** The table in its current form (an older table kept as a list of rows is read too). */
export function tableOf(d: TableData | undefined | null): Table {
  const cells: Record<string, string> = {}; let nr = 0; let nc = 0;
  if (d?.cells && typeof d.cells === 'object') {
    for (const [k, v] of Object.entries(d.cells)) if (v) { cells[k] = String(v); const [r, c] = k.split(':').map(Number); nr = Math.max(nr, r + 1); nc = Math.max(nc, c + 1); }
    nr = Math.max(nr, clampN(d.nr, 3)); nc = Math.max(nc, clampN(d.nc, 3));
  } else if (Array.isArray(d?.rows) && d!.rows.length) {
    d!.rows.slice(0, T_MAX).forEach((row, r) => (row || []).slice(0, T_MAX).forEach((v, c) => { if (v) cells[`${r}:${c}`] = String(v); }));
    nr = Math.min(T_MAX, d!.rows.length); nc = Math.min(T_MAX, Math.max(1, ...d!.rows.map((x) => (x || []).length)));
  } else { nr = clampN(d?.nr, 3); nc = clampN(d?.nc, 3); }
  const cw: Record<number, number> = {};
  for (const [k, v] of Object.entries(d?.cw || {})) { const c = Number(k); if (c < nc && Number(v) > 0) cw[c] = Math.max(MIN_W, Math.min(MAX_W, Math.round(Number(v)))); }
  return { nr: Math.min(T_MAX, nr), nc: Math.min(T_MAX, nc), cells, head: d?.head !== false, cw };
}
/** What is saved: only the parts in use. */
export const tableData = (t: Table): TableData => ({ nr: t.nr, nc: t.nc, cells: t.cells, head: t.head, ...(Object.keys(t.cw).length ? { cw: t.cw } : null) });
export const colName = (c: number) => { let s = ''; let n = c + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const width = (t: Table, c: number) => t.cw[c] ?? COL_W;

/** How large the card needs to be to show the whole table (the card stops growing at a comfortable size and scrolls). */
export function tableFit(t: Table) {
  let w = 0; for (let c = 0; c < Math.min(t.nc, 60); c++) w += width(t, c);
  return { w: Math.min(1400, Math.max(260, w + 20)), h: Math.min(900, Math.max(120, 52 + t.nr * ROW_H)) };
}

/** The filled part of a range as tab-separated text (as a spreadsheet copies it). */
export function tableTSV(t: Table, g?: Range) {
  const r0 = g?.r0 ?? 0; const c0 = g?.c0 ?? 0; const R1 = g?.r1 ?? T_MAX; const C1 = g?.c1 ?? T_MAX;
  if (g && r0 === R1 && c0 === C1) return t.cells[`${r0}:${c0}`] || '';
  // Only up to the last filled row and column of the range, so copying a whole 10,000 × 10,000 table gives what is written.
  let r1 = -1; let c1 = -1;
  for (const k of Object.keys(t.cells)) { const [r, c] = k.split(':').map(Number); if (r >= r0 && r <= R1 && c >= c0 && c <= C1) { r1 = Math.max(r1, r); c1 = Math.max(c1, c); } }
  // A range chosen by hand keeps its shape (empty cells too), so pasting it elsewhere fills the same block.
  if (g && (R1 - r0 + 1) * (C1 - c0 + 1) <= 1e6) { r1 = R1; c1 = C1; }
  if (r1 < 0) return '';
  r1 = Math.min(r1, r0 + Math.floor(4e6 / (c1 - c0 + 1))); // about 4 million cells at most in one copy
  const q = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const out: string[] = [];
  for (let r = r0; r <= r1; r++) { const row: string[] = []; for (let c = c0; c <= c1; c++) row.push(q(t.cells[`${r}:${c}`] || '')); out.push(row.join('\t').replace(/\t+$/, '')); }
  return out.join('\n');
}
/** Plain words of the table, for search and the list of removed cards. */
export const tableWords = (d: TableData | undefined, limit = 200) => { const t = tableOf(d); return Object.values(t.cells).slice(0, limit).filter(Boolean).join(' · '); };

/** Cells copied from a spreadsheet: tabs between cells, new lines between rows, quotes around cells with breaks. */
export function parseTSV(text: string, maxR = T_MAX, maxC = T_MAX): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let i = 0; let q = false;
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  while (i < s.length && rows.length < maxR) {
    const ch = s[i];
    if (q) { if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 2; continue; } if (ch === '"') { q = false; i++; continue; } cell += ch; i++; continue; }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === '\t') { if (row.length < maxC) row.push(cell); cell = ''; i++; continue; }
    if (ch === '\n') { if (row.length < maxC) row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  if (rows.length < maxR && (cell || row.length)) { if (row.length < maxC) row.push(cell); rows.push(row); }
  return rows;
}
/** Write a block of cells into the table at a cell, adding rows and columns as needed (up to 10,000 of each). */
export function tablePut(t: Table, block: string[][], r0: number, c0: number): { t: Table; range: Range } {
  const cells = { ...t.cells }; let r1 = r0; let c1 = c0;
  block.forEach((row, i) => row.forEach((v, j) => {
    const r = r0 + i; const c = c0 + j; if (r >= T_MAX || c >= T_MAX) return;
    const k = `${r}:${c}`; if (v) cells[k] = v.slice(0, 5000); else delete cells[k];
    r1 = Math.max(r1, r); c1 = Math.max(c1, c);
  }));
  return { t: { ...t, cells, nr: Math.max(t.nr, r1 + 1), nc: Math.max(t.nc, c1 + 1) }, range: { r0, c0, r1, c1 } };
}
export function tableClear(t: Table, g: Range): Table {
  const cells: Record<string, string> = {};
  for (const [k, v] of Object.entries(t.cells)) { const [r, c] = k.split(':').map(Number); if (!(r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1)) cells[k] = v; }
  return { ...t, cells };
}
export type TableOp = 'row-above' | 'row-below' | 'col-left' | 'col-right' | 'row-del' | 'col-del' | 'head';
/** Insert or remove rows and columns at the chosen cells (the rest move along with their widths). */
export function tableEdit(t: Table, op: TableOp, g: Range): Table {
  const shift = (axis: 0 | 1, at: number, by: number) => {
    const cells: Record<string, string> = {};
    for (const [k, v] of Object.entries(t.cells)) {
      const p = k.split(':').map(Number); const n = p[axis];
      if (by < 0 && n >= at && n < at - by) continue; // removed
      if (n >= at) p[axis] = n + by;
      if (p[axis] >= 0 && p[axis] < T_MAX) cells[`${p[0]}:${p[1]}`] = v;
    }
    return cells;
  };
  const shiftW = (at: number, by: number) => { const cw: Record<number, number> = {}; for (const [k, v] of Object.entries(t.cw)) { const c = Number(k); if (by < 0 && c >= at && c < at - by) continue; const n = c >= at ? c + by : c; if (n >= 0 && n < T_MAX) cw[n] = v; } return cw; };
  const rows = g.r1 - g.r0 + 1; const cols = g.c1 - g.c0 + 1;
  switch (op) {
    case 'head': return { ...t, head: !t.head };
    case 'row-above': return t.nr >= T_MAX ? t : { ...t, cells: shift(0, g.r0, 1), nr: t.nr + 1 };
    case 'row-below': return t.nr >= T_MAX ? t : { ...t, cells: shift(0, g.r1 + 1, 1), nr: t.nr + 1 };
    case 'col-left': return t.nc >= T_MAX ? t : { ...t, cells: shift(1, g.c0, 1), cw: shiftW(g.c0, 1), nc: t.nc + 1 };
    case 'col-right': return t.nc >= T_MAX ? t : { ...t, cells: shift(1, g.c1 + 1, 1), cw: shiftW(g.c1 + 1, 1), nc: t.nc + 1 };
    case 'row-del': return t.nr - rows < 1 ? { ...tableClear(t, { r0: 0, c0: 0, r1: T_MAX, c1: T_MAX }), nr: 1 } : { ...t, cells: shift(0, g.r0, -rows), nr: t.nr - rows };
    case 'col-del': return t.nc - cols < 1 ? { ...tableClear(t, { r0: 0, c0: 0, r1: T_MAX, c1: T_MAX }), nc: 1, cw: {} } : { ...t, cells: shift(1, g.c0, -cols), cw: shiftW(g.c0, -cols), nc: t.nc - cols };
    default: return t;
  }
}

/** The cell (and range) each table on the board has chosen, so the toolbar and menu act where the person is. */
export const tableCursor = new Map<number, Range & { r: number; c: number }>();
const norm = (a: { r: number; c: number }, b: { r: number; c: number }): Range => ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) });
const numeric = (v: string) => /^[-+]?[\d,.]+%?$/.test(v.trim()) && /\d/.test(v);
let measure: CanvasRenderingContext2D | null = null;

/** The table itself: chosen cell, typing, a range with Shift or by dragging, column widths, copy and paste. */
export const TableGrid = memo(function TableGrid({ id, data, autoFocus, onSave, onGrow, onFocus }: {
  id: number; data: TableData; autoFocus: boolean;
  /** later: typing (saved after a pause); otherwise saved at once. */
  onSave: (t: TableData, later: boolean) => void; onGrow: (t: Table) => void; onFocus: () => void;
}) {
  const t = useMemo(() => tableOf(data), [data]);
  const scroller = useRef<HTMLDivElement>(null); const sink = useRef<HTMLTextAreaElement>(null); const editor = useRef<HTMLTextAreaElement>(null);
  // The chosen cell (where typing goes) and the far corner of the chosen range (the same cell when only one is chosen).
  const [cur, setCur] = useState(() => { const k = tableCursor.get(id); return k ? { r: k.r, c: k.c } : { r: 0, c: 0 }; });
  const [ext, setExt] = useState(() => { const k = tableCursor.get(id); return k ? { r: k.r === k.r0 ? k.r1 : k.r0, c: k.c === k.c0 ? k.c1 : k.c0 } : { r: 0, c: 0 }; });
  const [edit, setEditS] = useState<{ v: string; typed: boolean } | null>(null);
  const editing = useRef(false);
  const setEdit = (v: { v: string; typed: boolean } | null) => { editing.current = !!v; setEditS(v); };
  const [focused, setFocused] = useState(false);
  const [resize, setResize] = useState<{ c: number; w: number } | null>(null);
  const r = Math.min(cur.r, t.nr - 1); const c = Math.min(cur.c, t.nc - 1);
  const er = Math.min(ext.r, t.nr - 1); const ec = Math.min(ext.c, t.nc - 1);
  const range = norm({ r, c }, { r: er, c: ec });
  useEffect(() => { tableCursor.set(id, { ...range, r, c }); }); // eslint-disable-line react-hooks/exhaustive-deps

  // Column positions (with any column widened or narrowed while being dragged).
  const [port, setPort] = useState({ top: 0, left: 0, w: 400, h: 200 });
  const xs = useMemo(() => {
    const a = new Float64Array(t.nc + 1);
    for (let i = 0; i < t.nc; i++) a[i + 1] = a[i] + (resize && resize.c === i ? resize.w : width(t, i));
    const room = port.w - a[t.nc]; // a narrow table stretches its columns to fill the card; a few unsized columns share it
    if (!resize && !Object.keys(t.cw).length && t.nc * 72 <= port.w && room < 0) { for (let i = 0; i < t.nc; i++) a[i + 1] = Math.floor(((i + 1) * port.w) / t.nc); }
    else if (room > 1 && !resize && t.nc <= 200) { const k = port.w / a[t.nc]; for (let i = 1; i <= t.nc; i++) a[i] = Math.floor(a[i] * k); a[t.nc] = port.w; }
    return a;
  }, [t, resize, port.w]);
  const colAt = (x: number) => { let lo = 0; let hi = t.nc - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (xs[m] <= x) lo = m; else hi = m - 1; } return lo; };
  const hOff = t.head ? ROW_H : 0;

  // The part on screen.
  useLayoutEffect(() => {
    const el = scroller.current; if (!el) return;
    let raf = 0;
    const read = () => { raf = 0; setPort((p) => (p.top === el.scrollTop && p.left === el.scrollLeft && p.w === el.clientWidth && p.h === el.clientHeight ? p : { top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight })); };
    const later = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    el.addEventListener('scroll', later, { passive: true });
    const ro = new ResizeObserver(later); ro.observe(el);
    return () => { el.removeEventListener('scroll', later); ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  const rFirst = Math.max(t.head ? 1 : 0, Math.floor(port.top / ROW_H) - 2);
  const rLast = Math.min(t.nr - 1, Math.ceil((port.top + port.h) / ROW_H) + 2);
  const cFirst = Math.max(0, colAt(port.left) - 1);
  const cLast = Math.min(t.nc - 1, colAt(port.left + port.w) + 1);

  const focusSink = () => sink.current?.focus({ preventScroll: true });
  useEffect(() => { if (autoFocus) focusSink(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Scroll so a cell is in view (the pinned header row stays on top). */
  const reveal = (rr: number, cc: number) => {
    const el = scroller.current; if (!el) return;
    const top = rr * ROW_H; const bottom = top + ROW_H; const pin = t.head && rr > 0 ? ROW_H : 0;
    if (top - pin < el.scrollTop) el.scrollTop = top - pin; else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
    const l = xs[cc]; const rt = xs[cc + 1];
    if (l < el.scrollLeft) el.scrollLeft = l; else if (rt > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(l, rt - el.clientWidth);
  };
  const go = (rr: number, cc: number, extend = false, tt: Table = t) => {
    rr = Math.max(0, Math.min(tt.nr - 1, rr)); cc = Math.max(0, Math.min(tt.nc - 1, cc));
    setExt({ r: rr, c: cc }); if (!extend) setCur({ r: rr, c: cc });
    requestAnimationFrame(() => reveal(rr, cc));
  };
  const save = (n: Table, later = false) => { onSave(tableData(n), later); if (n.nr !== t.nr || n.nc !== t.nc || n.cw !== t.cw) onGrow(n); };
  const commit = (v: string) => {
    const k = `${r}:${c}`; const old = t.cells[k] || '';
    if (v === old) return t;
    const cells = { ...t.cells }; if (v) cells[k] = v.slice(0, 5000); else delete cells[k];
    const n = { ...t, cells }; save(n); return n;
  };
  /** Move after Enter or Tab; past the last row a new row is added (up to 10,000). */
  const step = (dr: number, dc: number, tt: Table) => {
    let rr = r + dr; let cc = c + dc;
    if (dc > 0 && cc >= tt.nc) { cc = 0; rr++; }
    if (dc < 0 && cc < 0) { if (rr > 0) { cc = tt.nc - 1; rr--; } else cc = 0; }
    if (rr >= tt.nr && tt.nr < T_MAX) { tt = { ...tt, nr: tt.nr + 1 }; save(tt); }
    go(rr, cc, false, tt);
  };
  const orig = useRef('');
  /** While writing in a cell, the words are saved after a short pause (as in every card); Esc puts back what was there. */
  const live = (v: string) => { const k = `${r}:${c}`; if ((t.cells[k] || '') === v) return; const cells = { ...t.cells }; if (v) cells[k] = v.slice(0, 5000); else delete cells[k]; onSave(tableData({ ...t, cells }), true); };
  const startEdit = (v: string | null, typed: boolean) => { orig.current = t.cells[`${r}:${c}`] || ''; setEdit({ v: v ?? orig.current, typed }); if (v != null) live(v); };
  useLayoutEffect(() => { if (edit && editor.current && document.activeElement !== editor.current) { const e = editor.current; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); } }, [edit]);
  const pageRows = Math.max(1, Math.floor(port.h / ROW_H) - 1);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ctrl = e.ctrlKey || e.metaKey; const k = e.key; const sh = e.shiftKey;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl && k.toLowerCase() === 's') return; // the board saves
    if (ctrl && k.toLowerCase() === 'a') { done(); setCur({ r: 0, c: 0 }); setExt({ r: t.nr - 1, c: t.nc - 1 }); return; }
    if (ctrl && ['c', 'x', 'v'].includes(k.toLowerCase())) { e.stopPropagation(); return; } // the copy, cut and paste events follow
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[k]) {
      done(); const [dr, dc] = moves[k];
      const br = sh ? er : r; const bc = sh ? ec : c; // Shift moves the far corner of the range
      if (ctrl) go(dr < 0 ? 0 : dr > 0 ? t.nr - 1 : br, dc < 0 ? 0 : dc > 0 ? t.nc - 1 : bc, sh);
      else go(br + dr, bc + dc, sh);
      return;
    }
    if (k === 'Tab') { done(); step(0, sh ? -1 : 1, t); return; }
    if (k === 'Enter' || k === 'F2') { done(); startEdit(null, false); return; }
    if (k === 'Home') { done(); go(ctrl ? 0 : sh ? er : r, 0, sh); return; }
    if (k === 'End') { done(); go(ctrl ? t.nr - 1 : sh ? er : r, t.nc - 1, sh); return; }
    if (k === 'PageDown') { done(); go((sh ? er : r) + pageRows, sh ? ec : c, sh); return; }
    if (k === 'PageUp') { done(); go((sh ? er : r) - pageRows, sh ? ec : c, sh); return; }
    if (k === 'Delete' || k === 'Backspace') { done(); save(tableClear(t, range)); return; }
    if (k === 'Escape') { if (range.r0 !== range.r1 || range.c0 !== range.c1) { done(); go(r, c); } return; } // otherwise the board takes it
    if (k.length === 1 && !ctrl && !e.altKey) { done(); startEdit(k, true); }
  };
  const onEditKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const k = e.key; e.stopPropagation();
    if (k === 'Escape') { e.preventDefault(); setEdit(null); live(orig.current); focusSink(); return; }
    if (k === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); const n = commit(e.currentTarget.value); setEdit(null); focusSink(); step(e.ctrlKey ? 0 : 1, 0, n); return; }
    if (k === 'Tab') { e.preventDefault(); const n = commit(e.currentTarget.value); setEdit(null); focusSink(); step(0, e.shiftKey ? -1 : 1, n); return; }
    if (edit?.typed && ['ArrowUp', 'ArrowDown'].includes(k)) { e.preventDefault(); const n = commit(e.currentTarget.value); setEdit(null); focusSink(); step(k === 'ArrowUp' ? -1 : 1, 0, n); }
  };
  const onCopy = (e: React.ClipboardEvent, cut: boolean) => {
    e.preventDefault(); e.stopPropagation();
    e.clipboardData.setData('text/plain', tableTSV(t, range));
    if (cut) save(tableClear(t, range));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault(); e.stopPropagation();
    const text = e.clipboardData.getData('text/plain'); if (!text) return;
    const block = parseTSV(text, T_MAX - range.r0, T_MAX - range.c0);
    const { t: n, range: g } = tablePut(t, block, range.r0, range.c0);
    save(n); setCur({ r: g.r0, c: g.c0 }); setExt({ r: g.r1, c: g.c1 });
  };

  // Pointer: choose a cell, drag for a range, double-click to edit, drag a column's edge to widen it.
  const cellOf = (x: number, y: number) => { const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-rc]') as HTMLElement | null; if (!el || !scroller.current?.contains(el)) return null; const [a, b] = el.dataset.rc!.split(':').map(Number); return { r: a, c: b }; };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const at = cellOf(e.clientX, e.clientY); if (!at) return;
    onFocus();
    if (editing.current) { commit(editor.current?.value ?? ''); setEdit(null); }
    e.preventDefault(); focusSink();
    if (!e.shiftKey) setCur(at);
    setExt(at);
    const move = (ev: PointerEvent) => { const p = cellOf(ev.clientX, ev.clientY); if (p) setExt(p); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const sizeDown = (e: React.PointerEvent, cc: number) => {
    e.preventDefault(); e.stopPropagation(); onFocus();
    const el = scroller.current!; const scale = el.getBoundingClientRect().width / (el.offsetWidth || 1) || 1;
    const x0 = e.clientX; const w0 = Math.round(xs[cc + 1] - xs[cc]); let w = w0;
    const move = (ev: PointerEvent) => { w = Math.max(MIN_W, Math.min(MAX_W, Math.round(w0 + (ev.clientX - x0) / scale))); setResize({ c: cc, w }); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setResize(null); if (w !== w0) save({ ...t, cw: { ...t.cw, [cc]: w } }); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  /** Double-click a column's edge: as wide as its longest text. */
  const fitCol = (cc: number) => {
    measure = measure || document.createElement('canvas').getContext('2d'); if (!measure) return;
    measure.font = '13px ' + (getComputedStyle(scroller.current!).fontFamily || 'sans-serif');
    let w = MIN_W; let n = 0;
    for (const [k, v] of Object.entries(t.cells)) { if (!k.endsWith(`:${cc}`)) continue; w = Math.max(w, measure.measureText(v.split('\n')[0]).width + 20); if (++n > 20000) break; }
    save({ ...t, cw: { ...t.cw, [cc]: Math.max(MIN_W, Math.min(MAX_W, Math.ceil(w))) } });
  };

  const cell = (rr: number, cc: number, top: number) => {
    const v = t.cells[`${rr}:${cc}`] || '';
    const inR = rr >= range.r0 && rr <= range.r1 && cc >= range.c0 && cc <= range.c1;
    const cls = `mb-gc${rr === r && cc === c ? ' act' : inR ? ' in' : ''}${v && numeric(v) ? ' num' : ''}`;
    return <div key={`${rr}:${cc}`} data-rc={`${rr}:${cc}`} className={cls} style={{ left: xs[cc], top, width: xs[cc + 1] - xs[cc] }} title={v.length > 24 || v.includes('\n') ? v : undefined}>
      {v.split('\n')[0]}
      {rr === (t.head ? 0 : Math.max(0, Math.floor(port.top / ROW_H))) && <span className="mb-gc-rs" onPointerDown={(e) => sizeDown(e, cc)} onDoubleClick={(e) => { e.stopPropagation(); fitCol(cc); }} title="Drag to change the width; double-click to fit" />}
    </div>;
  };
  const body: JSX.Element[] = []; const head: JSX.Element[] = [];
  if (t.head) for (let cc = cFirst; cc <= cLast; cc++) head.push(cell(0, cc, 0));
  for (let rr = rFirst; rr <= rLast; rr++) for (let cc = cFirst; cc <= cLast; cc++) body.push(cell(rr, cc, rr * ROW_H - hOff));
  const totalW = xs[t.nc];
  const place = (rr: number) => (t.head && rr === 0 ? 'head' : 'body');
  const at = { left: xs[c], top: place(r) === 'head' ? port.top : r * ROW_H, width: xs[c + 1] - xs[c] }; // in the scrolled content (the header row stays on top)
  const editorEl = edit && <textarea ref={editor} className="mb-gedit" defaultValue={edit.v} aria-label={`Cell ${colName(c)}${r + 1}`} style={{ left: Math.min(at.left, Math.max(0, xs[t.nc] - Math.max(at.width, 220))), top: at.top, width: Math.max(at.width, 220) }}
    onKeyDown={onEditKey} onChange={(e) => live(e.currentTarget.value)} onBlur={(e) => { if (editing.current) { commit(e.currentTarget.value); setEdit(null); } }} onPointerDown={(e) => e.stopPropagation()} />;
  const sinkEl = <textarea ref={sink} className="mb-gkey" aria-label={`Table, cell ${colName(c)}${r + 1}${t.cells[`${r}:${c}`] ? `: ${t.cells[`${r}:${c}`]}` : ', empty'}. Type to write; Enter to edit.`}
    style={{ left: at.left, top: at.top }} value="" onChange={() => {}} onKeyDown={onKey} onCopy={(e) => onCopy(e, false)} onCut={(e) => onCopy(e, true)} onPaste={onPaste}
    onFocus={() => { setFocused(true); onFocus(); }} onBlur={() => setFocused(false)} />;
  return (
    <div className="mb-grid-box">
      <div className="mb-grid-pos num" aria-hidden>{range.r0 === range.r1 && range.c0 === range.c1 ? `${colName(c)}${r + 1}` : `${colName(range.c0)}${range.r0 + 1}:${colName(range.c1)}${range.r1 + 1}`} · {t.nr.toLocaleString()} × {t.nc.toLocaleString()}</div>
      <div ref={scroller} className={`mb-grid${focused || edit ? ' on' : ''}${t.head ? ' head' : ''}`} onPointerDown={down} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('.mb-gedit') && e.target !== e.currentTarget) e.preventDefault(); }} onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('[data-rc]') && !(e.target as HTMLElement).closest('.mb-gc-rs')) { e.stopPropagation(); startEdit(null, false); } }}>
        {t.head && <div className="mb-grid-head" style={{ width: totalW }}>{head}</div>}
        <div className="mb-grid-body" style={{ width: totalW, height: (t.nr - (t.head ? 1 : 0)) * ROW_H }}>{body}</div>
        {sinkEl}{editorEl}
      </div>
    </div>
  );
});
