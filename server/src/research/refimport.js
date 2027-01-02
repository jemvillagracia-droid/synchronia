// Reading reference files from Zotero, Mendeley, EndNote, Scopus, Web of Science and Google Scholar: RIS and BibTeX.
// Everything is read on this computer. Each reference becomes the fields of a literature record; nothing is invented:
// what the file does not say stays empty.
import { HttpError } from '../repo.js';

const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => one(s).slice(0, n) || null;
const doiOf = (s) => { const m = /\b10\.\d{4,9}\/[^\s"<>{}]+/.exec(String(s || '')); return m ? m[0].replace(/[.,;)]+$/, (t) => (t.includes(')') && m[0].includes('(') ? t.replace(/[.,;]+$/, '') : '')) : null; };
const isoDay = (s) => { const m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(s || '')); if (!m) return null; const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; const t = new Date(`${d}T00:00:00Z`); return Number.isNaN(+t) || t.toISOString().slice(0, 10) !== d ? null : d; };
const yearOf = (s) => /\b(1[4-9]\d\d|20\d\d|21\d\d)\b/.exec(String(s || ''))?.[0] || cut(String(s || '').replace(/\/+$/, ''), 20);

/** UTF-8, or the older Windows encoding some databases still save in. */
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

function finish(r) {
  const doi = doiOf(r.doi) || (/doi\.org\//i.test(r.url || '') ? doiOf(r.url) : null);
  const out = {
    item_type: r.item_type, title: one(r.title) || null, authors: (r.authors || []).map(one).filter(Boolean).join('; ') || null, editors: (r.editors || []).map(one).filter(Boolean).join('; ') || null,
    year: r.year ? yearOf(r.year) : null, source: one(r.source) || null, volume: cut(r.volume, 40), issue: cut(r.issue, 40), pages: cut(String(r.pages || '').replace(/\s*(--+|[–—])\s*/g, '-'), 40),
    edition: cut(r.edition, 40), publisher: one(r.publisher) || null, place: one(r.place) || null, doi, url: one(r.url) || null, accessed: isoDay(r.accessed),
    abstract: String(r.abstract || '').trim() || null, tags: [...new Set((r.tags || []).map(one).filter(Boolean))].join(', ') || null, notes: String(r.notes || '').trim() || null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v != null));
}

// ── RIS ──
const RIS_TYPE = { JOUR: 'journal_article', JFULL: 'journal_article', EJOUR: 'journal_article', MGZN: 'journal_article', NEWS: 'journal_article', INPR: 'journal_article', BOOK: 'book', EBOOK: 'book', EDBOOK: 'book', CHAP: 'book_chapter', ECHAP: 'book_chapter',
  CONF: 'conference_paper', CPAPER: 'conference_paper', THES: 'thesis', RPRT: 'report', GOVDOC: 'report', ELEC: 'web', WEB: 'web', BLOG: 'web' };
export function parseRis(text) {
  const items = []; let cur = null; let last = null;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = /^([A-Z][A-Z0-9]) {1,2}-(?: (.*))?$/.exec(line);
    if (!m) { if (cur && last && line.trim()) { const a = cur[last]; a[a.length - 1] += ` ${line.trim()}`; } continue; }
    const [, tag, value = ''] = m;
    if (tag === 'TY') { if (cur) items.push(cur); cur = { TY: [value.trim()] }; last = null; continue; }
    if (!cur) continue;
    if (tag === 'ER') { items.push(cur); cur = null; last = null; continue; }
    (cur[tag] ||= []).push(value.trim()); last = tag;
  }
  if (cur) items.push(cur);
  return items.map((t) => {
    const g = (...k) => { for (const x of k) { const v = (t[x] || []).find(Boolean); if (v) return v; } return ''; };
    const type = RIS_TYPE[t.TY[0].toUpperCase()] || 'other';
    const title = type === 'book' ? g('TI', 'T1', 'BT', 'CT') : g('TI', 'T1', 'CT');
    const source = [g('JO', 'JF', 'T2', 'BT', 'JA', 'J2')].map((x) => (x === title ? '' : x))[0];
    const full = type === 'journal_article' ? g('JF', 'T2', 'JO', 'JA', 'J2') : source;
    const sp = g('SP'); const ep = g('EP');
    return finish({
      item_type: type, title, authors: [...(t.AU || []), ...(t.A1 || [])], editors: [...(t.ED || []), ...(t.A2 || [])], year: g('PY', 'Y1', 'DA'), source: type === 'book' && full === title ? '' : full,
      volume: g('VL'), issue: g('IS', 'CP'), pages: sp && ep && !/[-–]/.test(sp) && ep !== sp ? `${sp}-${ep}` : sp || ep, edition: g('ET'), publisher: g('PB'), place: g('CY', 'PP'),
      doi: g('DO') || (/^(doi:)?\s*10\./i.test(g('M3')) ? g('M3') : ''), url: g('UR', 'L2'), accessed: g('Y2'), abstract: g('AB', 'N2'), tags: t.KW || [], notes: (t.N1 || []).join('\n'),
    });
  });
}

// ── BibTeX / BibLaTeX ──
const COMBINE = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '"': '\u0308', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327', k: '\u0328', r: '\u030A', d: '\u0323', b: '\u0331' };
const SYMBOL = { ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å', i: 'ı', j: 'ȷ', textendash: '–', textemdash: '—', textquoteright: '’', textquoteleft: '‘', textquotedblleft: '“', textquotedblright: '”', textbackslash: '\\', textasciitilde: '~', ldots: '…', dots: '…', textregistered: '®', texttrademark: '™', textdegree: '°' };
export function latex(s) {
  return String(s)
    .replace(/\\([`'^~"=.])\s*(?:\{\s*(\\?[a-zA-Z])\s*\}|(\\?[a-zA-Z]))/g, (_, a, x, y) => (x || y).replace(/^\\/, '') + COMBINE[a])
    .replace(/\\([uvHckrdb])(?:\s*\{\s*(\\?[a-zA-Z])\s*\}|\s+([a-zA-Z]))/g, (_, a, x, y) => (x || y).replace(/^\\/, '') + COMBINE[a])
    .replace(/\\([a-zA-Z]+)(?:\{\}|\s+|(?![a-zA-Z]))/g, (m, k) => SYMBOL[k] ?? '')
    .replace(/\\([&%$#_{}])/g, (_, c) => ({ '{': '\u0001', '}': '\u0002' }[c] || c)).replace(/\\\\/g, ' ').replace(/\\-/g, '')
    .replace(/---/g, '—').replace(/--/g, '–').replace(/``/g, '“').replace(/''/g, '”').replace(/~/g, '\u00A0').replace(/\$([^$]*)\$/g, '$1')
    .replace(/[{}]/g, '').replace(/\u0001/g, '{').replace(/\u0002/g, '}').replace(/\u00A0/g, ' ').normalize('NFC');
}
const BIB_TYPE = { article: 'journal_article', book: 'book', mvbook: 'book', booklet: 'book', manual: 'book', collection: 'book', inbook: 'book_chapter', incollection: 'book_chapter', inproceedings: 'conference_paper', conference: 'conference_paper', proceedings: 'book',
  phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis', techreport: 'report', report: 'report', online: 'web', electronic: 'web', www: 'web' };
const MONTHS = Object.fromEntries(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].map((m) => [m, m]));
/** Splits at a separator outside braces. */
function splitTop(s, re) {
  const out = []; let depth = 0; let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '{') depth++; else if (s[i] === '}') depth--;
    else if (depth === 0) { re.lastIndex = i; const m = re.exec(s); if (m) { out.push(s.slice(from, i)); i += m[0].length - 1; from = i + 1; } }
  }
  out.push(s.slice(from)); return out;
}
/** "First von Last", "von Last, First" or "Last, Jr, First" → "Last, First". A name wholly in braces is an organisation. */
function bibName(raw) {
  const s = raw.trim();
  if (!s || /^others$/i.test(s)) return null;
  if (/^\{[^{}]*\}$/.test(s)) return one(latex(s));
  const parts = splitTop(s, /,/y).map((x) => one(latex(x)));
  if (parts.length >= 3) return `${parts[0]} ${parts[1]}, ${parts.slice(2).join(' ')}`;
  if (parts.length === 2) return parts.filter(Boolean).join(', ');
  const w = splitTop(s, /\s+/y).map((x) => one(latex(x))).filter(Boolean);
  if (w.length < 2) return w[0] || null;
  let i = w.findIndex((x, n) => n > 0 && n < w.length - 1 && /^\p{Ll}/u.test(x)); if (i < 0) i = w.length - 1;
  return `${w.slice(i).join(' ')}, ${w.slice(0, i).join(' ')}`;
}
export function parseBib(text) {
  const s = text.replace(/^\uFEFF/, ''); const strings = { ...MONTHS }; const entries = []; let broken = 0;
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const braced = (open, close) => { // at s[i] === open; returns the inside
    let depth = 0; const from = i + 1;
    for (; i < s.length; i++) {
      if (s[i] === '\\') { i++; continue; }
      if (open === '{') { if (s[i] === '{') depth++; else if (s[i] === '}' && --depth === 0) return s.slice(from, i++); }
      else if (s[i] === '{') depth++; else if (s[i] === '}') depth--; else if (s[i] === close && depth === 0 && i >= from) return s.slice(from, i++);
    }
    throw new Error('unclosed');
  };
  const value = () => {
    let out = '';
    for (;;) {
      ws();
      if (s[i] === '{') out += braced('{', '}');
      else if (s[i] === '"') out += braced('"', '"');
      else { const m = /[^\s,#{}()"]+/y; m.lastIndex = i; const x = m.exec(s); if (!x) throw new Error('value'); i += x[0].length; out += /^\d+$/.test(x[0]) ? x[0] : strings[x[0].toLowerCase()] ?? x[0]; }
      ws(); if (s[i] !== '#') return out; i++;
    }
  };
  while ((i = s.indexOf('@', i)) >= 0) {
    const at = i; const h = /@\s*([a-zA-Z]+)\s*([{(])/y; h.lastIndex = i; const m = h.exec(s);
    if (!m) { i++; continue; }
    const type = m[1].toLowerCase(); const end = m[2] === '{' ? '}' : ')';
    i += m[0].length;
    try {
      if (type === 'comment' || type === 'preamble') { i = at + m[0].length - 1; if (m[2] === '{') braced('{', '}'); continue; }
      const f = {};
      if (type !== 'string') { const c = /[^,}]*/y; c.lastIndex = i; i += c.exec(s)[0].length; if (s[i] === ',') i++; }
      for (;;) {
        ws(); while (s[i] === ',') { i++; ws(); }
        if (s[i] === end) { i++; break; }
        const k = /([^\s=,{}"]+)\s*=/y; k.lastIndex = i; const km = k.exec(s); if (!km) throw new Error('field');
        i += km[0].length; f[km[1].toLowerCase()] = value();
      }
      if (type === 'string') { for (const [k, v] of Object.entries(f)) strings[k] = v; } else entries.push([type, f]);
    } catch {
      // An entry that cannot be read is counted and skipped; reading goes on at the next one.
      broken++; const n = s.slice(at + 1).search(/\n\s*@/); if (n < 0) break; i = at + 1 + n;
    }
  }
  const items = entries.map(([type, f]) => {
    const t = (k) => (f[k] ? one(latex(f[k])) : ''); const raw = (k) => one(String(f[k] || '').replace(/\\([_%&#~])/g, '$1').replace(/[{}]/g, ''));
    const names = (k) => (f[k] ? splitTop(one(f[k]), /\s+and\s+/iy).map(bibName).filter(Boolean) : []);
    const how = raw('howpublished').replace(/^\\url/, '');
    const url = raw('url') || (/^https?:/i.test(how) ? how : '');
    const item = BIB_TYPE[type] || (url ? 'web' : 'other');
    const sub = t('subtitle'); const title = t('title');
    const noteDay = /access|retriev/i.test(t('note')) ? t('note') : '';
    return finish({
      item_type: item, title: sub && title ? `${title}: ${sub}` : title, authors: names('author'), editors: names('editor'), year: t('year') || t('date'),
      source: t('journal') || t('journaltitle') || t('booktitle') || (item === 'web' ? t('organization') : ''), volume: t('volume'), issue: t('number') || t('issue'), pages: t('pages'), edition: t('edition'),
      publisher: t('publisher') || t('school') || t('institution') || (item === 'web' ? '' : t('organization')), place: t('location') || t('address'), doi: raw('doi'), url, accessed: raw('urldate') || noteDay,
      abstract: t('abstract'), tags: (t('keywords') || t('keyword')).split(/[,;]/), notes: noteDay ? '' : t('note') || t('annote'),
    });
  });
  return { items, broken };
}

/** Reads a .ris or .bib file, by its contents rather than its name. */
export function readReferences(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(422, 'That file is empty');
  const text = decodeText(buf);
  const ris = /^\uFEFF?TY {1,2}-/m.test(text);
  const r = ris ? { items: parseRis(text), broken: 0 } : parseBib(text);
  if (!r.items.length) throw new HttpError(422, r.broken ? 'The references in that file are damaged and could not be read. Export it again as RIS or BibTeX.' : 'No references were found. Choose a RIS (.ris) or BibTeX (.bib) file exported from Zotero, Mendeley, EndNote, Scopus or Google Scholar.');
  if (r.items.length > 20000) throw new HttpError(422, 'That file has more than 20,000 references. Export it in smaller parts.');
  return { format: ris ? 'RIS' : 'BibTeX', ...r };
}
