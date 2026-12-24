import { api } from './api';

export interface RefStyle { key: string; label: string; group: string }
export interface RefExchange { key: string; label: string; ext: string }
export interface StyleRef extends RefStyle { generated: string; html: string; saved: string }
export interface SourceRefs { id: number; style: string; styles: StyleRef[] }
export interface StyleList { styles: RefStyle[]; exchange: RefExchange[]; style: string }

let cache: Promise<StyleList> | null = null;
/** The reference styles and reference-manager formats (fetched once), plus the preferred style. */
export function loadStyles(fresh = false): Promise<StyleList> {
  if (!cache || fresh) cache = api.get<StyleList>('/research/literature/styles').catch((e) => { cache = null; throw e; });
  return cache;
}
export async function setPreferredStyle(style: string) {
  await api.put('/research/literature/styles', { style });
  cache = null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/**
 * Copy references so they paste properly everywhere: as formatted text (italics kept, each reference its own
 * paragraph with a hanging indent) into Word or Google Docs, and as plain text (a blank line between references)
 * into plain-text places. Falls back to plain text when the system clipboard refuses rich text.
 */
export async function copyReferences(items: { html?: string; text: string }[]): Promise<void> {
  const text = items.map((i) => i.text).join('\n\n');
  const html = `<div>${items.map((i) => `<p style="margin:0 0 12pt 0;padding-left:0.5in;text-indent:-0.5in;line-height:2">${i.html || esc(i.text)}</p>`).join('')}</div>`;
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('no rich clipboard');
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };
/** Prefixes that keep their hyphen when a word is split across lines ("self-\nefficacy" → "self-efficacy"). */
const KEEP_HYPHEN = /(?:^|[\s(])(self|well|non|cross|co|semi|anti|multi|socio|long|short|high|low|full|part|mid|first|second|third|meta|quasi|pre|post|inter|intra|counter|over|under|ill|cost|time|age|peer|evidence|school|community|gender|test|data)-$/i;
const BULLET = /^\s*(?:[•●▪◦‣∙·*–—-]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;

/**
 * Clean text pasted from a PDF, a web page or Word. Lines broken only to fit the page are joined again, words split
 * with a hyphen at a line end are put back together, ligatures (ﬁ, ﬂ) and invisible characters are replaced, and
 * runs of spaces are collapsed. Blank lines (paragraphs) and bulleted or numbered lines are kept as they are.
 * With oneLine, everything becomes a single line (titles, authors, journal names).
 */
export function unwrapPasted(raw: string, { oneLine = false }: { oneLine?: boolean } = {}): string {
  let t = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ') // non-breaking spaces
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '') // soft hyphens, zero-width characters
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[ﬀﬁﬂﬃﬄﬅﬆ]/g, (c) => LIGATURES[c])
    .replace(/\t/g, ' ');
  const paras = t.split(/\n[ \t]*\n+/);
  const out = paras.map((p) => {
    const lines = p.split('\n').map((l) => l.replace(/\s+$/g, ''));
    let acc = '';
    for (const line of lines) {
      const l = line.replace(/^\s+/, '');
      if (!l) continue;
      if (!acc) { acc = l; continue; }
      if (!oneLine && BULLET.test(line)) { acc += `\n${l}`; continue; }
      if (/[A-Za-z\u00C0-\u024F]-$/.test(acc) && /^[a-z\u00DF-\u00FF]/.test(l)) {
        acc = KEEP_HYPHEN.test(acc) ? acc + l : acc.slice(0, -1) + l; // join the split word
      } else acc += ` ${l}`;
    }
    return acc.replace(/[ ]{2,}/g, ' ').trim();
  }).filter(Boolean);
  t = oneLine ? out.join(' ') : out.join('\n\n');
  return t.replace(/[ ]{2,}/g, ' ').trim();
}

/** Insert text at the cursor of a text field the way a paste would, so React and undo both see the change. */
export function insertAtCursor(el: HTMLTextAreaElement | HTMLInputElement, text: string) {
  el.focus();
  // execCommand keeps the browser's undo history; fall back to setting the value directly.
  if (!document.execCommand?.('insertText', false, text)) {
    const s = el.selectionStart ?? el.value.length; const e = el.selectionEnd ?? el.value.length;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, el.value.slice(0, s) + text + el.value.slice(e));
    el.setSelectionRange(s + text.length, s + text.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
/** onPaste handler: cleans pasted plain text (keeps line breaks of list fields). Returns true when it handled it. */
export function cleanPaste(e: React.ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>, { oneLine = false, list = false } = {}) {
  const raw = e.clipboardData.getData('text/plain');
  if (!raw) return false;
  const cleaned = list
    ? raw.replace(/\r\n?/g, '\n').split('\n').map((l) => unwrapPasted(l, { oneLine: true })).filter(Boolean).join('\n')
    : unwrapPasted(raw, { oneLine });
  if (cleaned === raw) return false;
  e.preventDefault();
  insertAtCursor(e.currentTarget, cleaned);
  return true;
}
