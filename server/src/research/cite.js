// Reference styles. Every style turns a literature record into "parts" ({ t, i?, b? }: text, italic, bold) so the
// same reference can be shown on screen, copied as rich text, written to Word with real italics, or saved as plain
// text. Titles keep the capitalisation they were entered with in sentence-case styles (APA, Harvard, Vancouver,
// AMA, CSE, ACS, IEEE articles); the title-case styles (MLA, Chicago, Turabian, ASA, APSA) capitalise the major words
// and leave words already in capitals (acronyms) alone.

export const STYLES = [
  { key: 'apa7', label: 'APA 7th', group: 'Author–date' },
  { key: 'apa6', label: 'APA 6th', group: 'Author–date' },
  { key: 'harvard', label: 'Harvard (Cite Them Right)', group: 'Author–date' },
  { key: 'chicago_ad', label: 'Chicago 17th (author–date)', group: 'Author–date' },
  { key: 'asa', label: 'ASA 7th (sociology)', group: 'Author–date' },
  { key: 'apsa', label: 'APSA (political science)', group: 'Author–date' },
  { key: 'cse', label: 'CSE 8th (name–year)', group: 'Author–date' },
  { key: 'mla9', label: 'MLA 9th', group: 'Author–page and notes' },
  { key: 'chicago_nb', label: 'Chicago 17th (notes and bibliography)', group: 'Author–page and notes' },
  { key: 'turabian', label: 'Turabian 9th (bibliography)', group: 'Author–page and notes' },
  { key: 'ieee', label: 'IEEE', group: 'Numbered' },
  { key: 'vancouver', label: 'Vancouver (ICMJE / NLM)', group: 'Numbered' },
  { key: 'ama11', label: 'AMA 11th', group: 'Numbered' },
  { key: 'acs', label: 'ACS', group: 'Numbered' },
];
export const STYLE_KEYS = STYLES.map((s) => s.key);
export const styleLabel = (k) => STYLES.find((s) => s.key === k)?.label || k;
/** Numbered styles start each reference with its number in the list. */
export const NUMBERED = new Set(['ieee', 'vancouver', 'ama11', 'acs']);

const ORG = /\b(University|Institute|Department|Organi[sz]ation|Association|Commission|Council|Agency|Ministry|Office|Society|Foundation|Center|Centre|Group|Committee|Bureau|Authority|Board|Coalition|Network|Inc\.?|Ltd\.?)\b/;

/** People from "Family, Given; Family, Given" (also "and", "&", or "Family, G., Family, G."). */
export function people(raw) {
  return String(raw || '').split(/\s*;\s*|\s+and\s+|\s*&\s*|\n+/i).map((a) => a.trim()).filter(Boolean)
    // APA-style lists ("Reyes, A. C., Cruz, D. M., & Tan, L."): drop the comma before "&", then read the
    // comma-separated parts in pairs, family name then given names.
    .map((a) => a.replace(/\s*,\s*$/, ''))
    .flatMap((a) => {
      const t = a.split(/\s*,\s*/).filter(Boolean);
      if (t.length <= 2) return [a];
      if (t.length % 2 === 0) return t.flatMap((x, i) => (i % 2 ? [] : [`${x}, ${t[i + 1]}`]));
      return a.split(/,\s*(?=[^,]+,)/);
    })
    .map((a) => a.trim().replace(/\s+/g, ' ').replace(/[,.;]+$/, (m) => (/\b\p{Lu}$/u.test(a.slice(0, -m.length)) ? '.' : '')))
    .filter(Boolean)
    .map((n) => {
      if (ORG.test(n) && !n.includes(',')) return { org: n };
      let family; let given;
      if (n.includes(',')) [family, given] = n.split(/,\s*/, 2);
      else { const p = n.split(' '); family = p.pop(); given = p.join(' '); }
      return { family: (family || '').trim(), given: (given || '').trim() };
    });
}
/** "Maria Rosa" → ["M", "R"]; "Jean-Paul" → ["J.-P"]; already-initialled "M. R." works too. */
function initialList(given) {
  return String(given || '').split(/[\s.]+/).filter(Boolean).map((g) => g.split('-').map((x) => x[0]?.toUpperCase() || '').filter(Boolean).join('.-'));
}
const ini = (given, { dot = true, space = true } = {}) => initialList(given).map((x) => (dot ? `${x}.` : x.replace(/\./g, ''))).join(dot && space ? ' ' : '');
const fmt = {
  famIni: (p, o) => (p.org ? p.org : [p.family, ini(p.given, o)].filter(Boolean).join(', ')), // Santos, M. R.
  famIniNoComma: (p) => (p.org ? p.org : [p.family, ini(p.given, { dot: false, space: false })].filter(Boolean).join(' ')), // Santos MR
  iniFam: (p) => (p.org ? p.org : [ini(p.given), p.family].filter(Boolean).join(' ')), // M. R. Santos
  famGiven: (p) => (p.org ? p.org : [p.family, p.given].filter(Boolean).join(', ')), // Santos, Maria Rosa
  givenFam: (p) => (p.org ? p.org : [p.given, p.family].filter(Boolean).join(' ')), // Maria Rosa Santos
};
const joinAnd = (list, and = 'and', comma = true) => (list.length <= 1 ? list.join('') : list.length === 2 ? `${list[0]}${comma && and === '&' ? ',' : ''} ${and} ${list[1]}` : `${list.slice(0, -1).join(', ')}, ${and} ${list[list.length - 1]}`);

const MINOR = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'to', 'up', 'via', 'vs', 'from', 'into', 'with', 'over', 'upon', 'among', 'amongst', 'between', 'through', 'about', 'after', 'before', 'under', 'within', 'without', 'toward', 'towards', 'during', 'against', 'across', 'behind', 'beyond', 'near', 'since', 'than', 'until', 'onto', 'unto', 'versus', 'if']);
/** Title case for the title-case styles. Only lower-case words are changed, so acronyms and names stay as typed. */
export function titleCase(s) {
  const words = String(s || '').split(/(\s+)/);
  let first = true;
  return words.map((w, i) => {
    if (/^\s+$/.test(w)) return w;
    const after = i > 1 && /[:?!.—–]$/.test(words[i - 2] || '');
    const last = i === words.length - 1;
    const out = (first || after || last || !MINOR.has(w.toLowerCase())) && /^[\p{Ll}]/u.test(w)
      ? w.replace(/^(\p{Ll})/u, (c) => c.toUpperCase()).replace(/-(\p{Ll})/gu, (m, c) => `-${c.toUpperCase()}`) : w;
    first = false;
    return out;
  }).join('');
}
const cleanDoi = (d) => String(d || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
const end = (s, mark = '.') => { const t = String(s || '').trim(); return !t ? '' : /[.?!]$/.test(t) ? t : `${t}${mark}`; };
const dash = (p) => String(p || '').trim().replace(/\s*[-‐‑‒–—]+\s*/g, '–');
const hyphen = (p) => String(p || '').trim().replace(/\s*[-‐‑‒–—]+\s*/g, '-');
const isBookish = (l) => ['book', 'thesis', 'report'].includes(l.item_type);
const isChapter = (l) => l.item_type === 'book_chapter';
const isWeb = (l) => l.item_type === 'web';
const ed = (e, style) => { const n = String(e || '').trim(); if (!n) return ''; const num = n.replace(/\D/g, ''); if (!num) return n; const sfx = /1[123]$/.test(num) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[num.slice(-1)] || 'th'); return style === 'mla' ? `${num}${sfx} ed.` : `${num}${sfx} ed.`; };
const accessed = (l, kind) => {
  if (!l.accessed) return '';
  const d = new Date(`${l.accessed}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(l.accessed);
  const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (kind === 'mla') return `${d.getDate()} ${['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][d.getMonth()]} ${d.getFullYear()}`;
  if (kind === 'us') return `${M[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  if (kind === 'iso') return `${d.getFullYear()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getDate()}`;
  return `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}`;
};

/** Small builder: text runs with italic/bold flags. Empty text is dropped; adjacent plain runs merge. */
function B() {
  const out = [];
  const add = (t, f = {}) => { if (t === undefined || t === null || t === '') return api; const last = out[out.length - 1]; if (last && !last.i && !last.b && !f.i && !f.b) last.t += t; else out.push({ t: String(t), ...(f.i ? { i: true } : {}), ...(f.b ? { b: true } : {}) }); return api; };
  const api = { t: (t) => add(t), i: (t) => add(t, { i: true }), b: (t) => add(t, { b: true }), parts: () => out.map((p) => ({ ...p, t: p.t.replace(/\s+/g, ' ') })).filter((p) => p.t) };
  return api;
}

// ── Authors per style ─────────────────────────
function authorsFor(style, list) {
  const n = list.length;
  if (!n) return '';
  switch (style) {
    case 'apa7': { const f = list.map((p) => fmt.famIni(p)); return n === 1 ? f[0] : n <= 20 ? `${f.slice(0, -1).join(', ')}, & ${f[n - 1]}` : `${f.slice(0, 19).join(', ')}, . . . ${f[n - 1]}`; }
    case 'apa6': { const f = list.map((p) => fmt.famIni(p)); return n === 1 ? f[0] : n <= 7 ? `${f.slice(0, -1).join(', ')}, & ${f[n - 1]}` : `${f.slice(0, 6).join(', ')}, . . . ${f[n - 1]}`; }
    case 'harvard': { const f = list.map((p) => fmt.famIni(p, { space: false })); return n >= 4 ? `${f[0]} et al.` : joinAnd(f, 'and', false).replace(/, and /, ' and '); }
    case 'mla9': return n === 1 ? fmt.famGiven(list[0]) : n === 2 ? `${fmt.famGiven(list[0])}, and ${fmt.givenFam(list[1])}` : `${fmt.famGiven(list[0])}, et al.`;
    case 'chicago_nb': case 'turabian': case 'chicago_ad': case 'asa': case 'apsa': {
      const max = style === 'asa' || style === 'apsa' ? 99 : 10;
      const f = [fmt.famGiven(list[0]), ...list.slice(1).map((p) => fmt.givenFam(p))];
      if (n > max) return `${f.slice(0, 7).join(', ')}, et al.`;
      return n === 2 ? `${f[0]}, and ${f[1]}` : joinAnd(f);
    }
    case 'cse': { const f = list.map(fmt.famIniNoComma); return n > 10 ? `${f.slice(0, 10).join(', ')}, et al.` : f.join(', '); }
    case 'ieee': { const f = list.map(fmt.iniFam); return n > 6 ? `${f[0]} et al.` : n === 2 ? `${f[0]} and ${f[1]}` : joinAnd(f); }
    case 'vancouver': { const f = list.map(fmt.famIniNoComma); return n > 6 ? `${f.slice(0, 6).join(', ')}, et al.` : f.join(', '); }
    case 'ama11': { const f = list.map(fmt.famIniNoComma); return n > 6 ? `${f.slice(0, 3).join(', ')}, et al.` : f.join(', '); }
    case 'acs': return list.map((p) => fmt.famIni(p)).join('; ');
    default: return list.map((p) => fmt.famIni(p)).join(', ');
  }
}
const editorsFor = (style, raw) => {
  const list = people(raw); if (!list.length) return '';
  const many = list.length > 1;
  if (style.startsWith('apa')) return `In ${joinAnd(list.map(fmt.iniFam), '&', false)} (${many ? 'Eds.' : 'Ed.'}),`;
  if (style === 'harvard') return `in ${joinAnd(list.map((p) => fmt.famIni(p, { space: false })), 'and', false).replace(/, and /, ' and ')} (${many ? 'eds' : 'ed.'})`;
  if (style === 'mla9') return `edited by ${joinAnd(list.map(fmt.givenFam))},`;
  if (['chicago_nb', 'turabian', 'chicago_ad', 'asa', 'apsa'].includes(style)) return `edited by ${joinAnd(list.map(fmt.givenFam))}`;
  if (style === 'ieee') return `${joinAnd(list.map(fmt.iniFam))}, ${many ? 'Eds.' : 'Ed.'}`;
  if (style === 'acs') return `${list.map((p) => fmt.famIni(p)).join('; ')}, ${many ? 'Eds.' : 'Ed.'};`;
  return `${list.map(fmt.famIniNoComma).join(', ')}, ${many ? 'editors' : 'editor'}.`;
};

/** One reference as parts, in a style. `n` is its number in a numbered list. */
export function citeParts(l, style = 'apa7', n = 1) {
  const s = STYLE_KEYS.includes(style) ? style : 'apa7';
  const list = people(l.authors);
  const who = authorsFor(s, list);
  const year = String(l.year || '').trim();
  const title = String(l.title || '').trim();
  const tc = ['mla9', 'chicago_nb', 'turabian', 'chicago_ad', 'asa', 'apsa'].includes(s) ? titleCase : (x) => x;
  const src = String(l.source || '').trim();
  const vol = String(l.volume || '').trim(); const iss = String(l.issue || '').trim();
  const pages = dash(l.pages);
  const pub = String(l.publisher || '').trim(); const place = String(l.place || '').trim();
  const doi = cleanDoi(l.doi); const url = String(l.url || '').trim();
  const edition = ed(l.edition);
  const thesis = l.item_type === 'thesis';
  const b = B();
  const book = isBookish(l); const chap = isChapter(l); const web = isWeb(l);
  // No author: author-date styles move the title to the front (APA 9.12, Chicago 15.32, Harvard), so the
  // reference still sorts and reads by its first words.
  if (!list.length && ['apa7', 'apa6', 'harvard', 'chicago_ad', 'asa', 'apsa', 'cse'].includes(s) && title) {
    const yr = year || (s === 'harvard' ? 'no date' : s === 'cse' ? '[date unknown]' : 'n.d.');
    const lead = s === 'cse' ? title : ['chicago_ad', 'asa', 'apsa'].includes(s) ? tc(title) : title;
    const it = book || web;
    if (s.startsWith('apa')) (it ? b.i(end(lead)) : b.t(end(lead))).t(` (${yr}).`);
    else if (s === 'harvard') (it ? b.i(lead) : b.t(lead)).t(` (${yr})`);
    else (it && s !== 'cse' ? b.i(end(lead)) : b.t(end(lead))).t(` ${yr}.`);
    const rest = citeParts({ ...l, authors: 'X, Y', title: '' }, s, n);
    const txt = rest.map((p) => p.t).join('');
    // Drop the placeholder author, date and empty title from the full reference and keep what follows.
    const cut = s === 'harvard' ? txt.indexOf(')') + 1 : s.startsWith('apa') ? txt.indexOf(').') + 2 : txt.indexOf(`${yr === 'n.d.' || yr === '[date unknown]' ? yr : year}.`) + `${yr === 'n.d.' || yr === '[date unknown]' ? yr : year}.`.length;
    let skipped = 0;
    for (const p of rest) {
      const len = p.t.length;
      if (skipped + len <= cut) { skipped += len; continue; }
      const piece = skipped < cut ? p.t.slice(cut - skipped) : p.t; skipped += len;
      const cleaned = piece.replace(/^\s*(?:“”|‘’|“\.”|‘\.’|\.)?\s*/, ' ').replace(/^\s*[,.]\s*/, ' ');
      if (cleaned.trim()) (p.i ? b.i(cleaned) : p.b ? b.b(cleaned) : b.t(cleaned));
    }
    return b.parts();
  }

  switch (s) {
    case 'apa7': case 'apa6': {
      const link = doi ? (s === 'apa6' ? ` doi:${doi}` : ` https://doi.org/${doi}`) : url ? (s === 'apa6' ? ` Retrieved from ${url}` : ` ${url}`) : '';
      b.t(who ? `${end(who)} ` : '').t(`(${year || 'n.d.'}). `);
      if (book) {
        b.i(edition ? title : end(title)).t(edition ? ` (${edition})${thesis ? '' : '.'}` : '');
        if (thesis) b.t(` [${pub ? `Thesis, ${pub}` : 'Thesis'}].`);
        else if (s === 'apa6' && (place || pub)) b.t(` ${end([place, pub].filter(Boolean).join(': '))}`);
        else if (pub) b.t(` ${end(pub)}`);
      } else if (chap) {
        const paren = [edition, pages && `pp. ${pages}`].filter(Boolean).join(', ');
        b.t(`${end(title)} `).t(editorsFor(s, l.editors) ? `${editorsFor(s, l.editors)} ` : 'In ').i(src).t(paren ? ` (${paren}).` : '.').t(s === 'apa6' && (place || pub) ? ` ${end([place, pub].filter(Boolean).join(': '))}` : pub ? ` ${end(pub)}` : '');
      } else if (web) {
        b.i(end(title)).t(src ? ` ${end(src)}` : '');
      } else {
        b.t(`${end(title)} `).i(src).t(vol ? ', ' : '').i(vol).t(iss ? `(${iss})` : '').t(pages ? `, ${pages}` : '').t(src || vol || pages ? '.' : '');
      }
      return b.t(link).parts();
    }
    case 'harvard': {
      b.t(who ? `${who} ` : `${title ? '' : ''}`).t(`(${year || 'no date'}) `);
      if (book) b.i(title).t(edition ? `. ${edition}` : '').t(thesis ? `. ${pub ? `${pub}, ` : ''}Thesis` : '').t('.').t(!thesis && (place || pub) ? ` ${[place, pub].filter(Boolean).join(': ')}.` : '');
      else if (chap) b.t(`‘${title}’, `).t(editorsFor(s, l.editors) ? `${editorsFor(s, l.editors)} ` : 'in ').i(src).t('.').t(place || pub ? ` ${[place, pub].filter(Boolean).join(': ')}` : '').t(pages ? `, pp. ${pages}.` : place || pub ? '.' : '');
      else if (web) b.i(title).t('.');
      else b.t(`‘${title}’, `).i(src).t(vol ? `, ${vol}` : '').t(iss ? `(${iss})` : '').t(pages ? `, pp. ${pages}` : '').t('.');
      if (doi) b.t(` Available at: https://doi.org/${doi}.`); else if (url) b.t(` Available at: ${url}${l.accessed ? ` (Accessed: ${accessed(l)})` : ''}.`);
      return b.parts();
    }
    case 'mla9': {
      b.t(who ? `${end(who)} ` : '');
      if (book) b.i(end(tc(title))).t(edition ? ` ${edition},` : '').t(pub ? ` ${pub},` : '').t(year ? ` ${year}.` : '').t(thesis ? ' Thesis.' : '');
      else if (chap) b.t(`“${end(tc(title))}” `).i(tc(src)).t(',').t(editorsFor(s, l.editors) ? ` ${editorsFor(s, l.editors)}` : '').t(pub ? ` ${pub},` : '').t(year ? ` ${year},` : '').t(pages ? ` pp. ${pages}.` : '');
      else if (web) b.i(end(tc(title))).t(src ? ` ${src},` : '').t(year ? ` ${year},` : '').t(url ? ` ${url.replace(/^https?:\/\//, '')}.` : '').t(l.accessed ? ` Accessed ${accessed(l, 'mla')}.` : '');
      else b.t(`“${end(tc(title))}” `).i(tc(src)).t(vol ? `, vol. ${vol}` : '').t(iss ? `, no. ${iss}` : '').t(year ? `, ${year}` : '').t(pages ? `, pp. ${pages}` : '').t('.');
      if (!web) { if (doi) b.t(` https://doi.org/${doi}.`); else if (url) b.t(` ${url.replace(/^https?:\/\//, '')}.`); }
      return b.parts().map((p, i, a) => (i === a.length - 1 ? { ...p, t: p.t.replace(/,$/, '.').replace(/,\.$/, '.') } : p));
    }
    case 'chicago_nb': case 'turabian': {
      b.t(who ? `${end(who)} ` : '');
      if (book) b.i(end(tc(title))).t(edition ? ` ${edition}` : '').t(thesis ? ` PhD diss., ${pub ? `${pub}, ` : ''}${year}.` : ` ${[place && pub ? `${place}: ${pub}` : place || pub, year].filter(Boolean).join(', ')}.`);
      else if (chap) b.t(`“${end(tc(title))}” In `).i(tc(src)).t(editorsFor(s, l.editors) ? `, ${editorsFor(s, l.editors)}` : '').t(pages ? `, ${pages}` : '').t('.').t(place || pub ? ` ${[place && pub ? `${place}: ${pub}` : place || pub, year].filter(Boolean).join(', ')}.` : year ? ` ${year}.` : '');
      else if (web) b.t(`“${end(tc(title))}” `).t(src ? `${end(src)} ` : '').t(l.accessed ? `Accessed ${accessed(l, 'us')}. ` : '');
      else b.t(`“${end(tc(title))}” `).i(tc(src)).t(vol ? ` ${vol}` : '').t(iss ? `, no. ${iss}` : '').t(year ? ` (${year})` : '').t(pages ? `: ${pages}` : '').t('.');
      if (doi) b.t(` https://doi.org/${doi}.`); else if (url) b.t(` ${url}.`);
      return b.parts();
    }
    case 'chicago_ad': case 'asa': case 'apsa': {
      b.t(who ? `${end(who)} ` : '').t(`${year || 'n.d.'}. `);
      const where = [place, pub].filter(Boolean).join(': ');
      if (book) b.i(end(tc(title))).t(edition ? ` ${edition}` : '').t(thesis ? ` PhD diss., ${end(pub || 'university')}` : where ? ` ${end(where)}` : '');
      else if (chap) b.t(`“${end(tc(title))}” `).t(s === 'asa' ? 'Pp. ' : 'In ').t(s === 'asa' && pages ? `${pages} in ` : '').i(tc(src)).t(editorsFor(s, l.editors) ? `, ${editorsFor(s, l.editors)}` : '').t(s !== 'asa' && pages ? `, ${pages}` : '').t('.').t(where ? ` ${end(where)}` : '');
      else if (web) b.t(`“${end(tc(title))}” `).t(src ? `${end(src)}` : '').t(l.accessed ? ` Accessed ${accessed(l, 'us')}.` : '');
      else b.t(`“${end(tc(title))}” `).i(tc(src)).t(vol ? ` ${vol}` : '').t(iss ? (s === 'chicago_ad' ? ` (${iss})` : `(${iss})`) : '').t(pages ? `:${s === 'chicago_ad' ? ' ' : ''}${pages}` : '').t('.');
      if (doi) b.t(s === 'asa' ? ` doi:${doi}.` : ` https://doi.org/${doi}.`); else if (url) b.t(` ${url}.`);
      return b.parts();
    }
    case 'cse': {
      b.t(who ? `${end(who)} ` : '').t(`${year || '[date unknown]'}. `);
      if (book) b.t(end(title)).t(edition ? ` ${edition}` : '').t(thesis ? ` [dissertation]. ${end(pub)}` : ` ${end([place, pub].filter(Boolean).join(': '))}`);
      else if (chap) b.t(`${end(title)} In: ${editorsFor(s, l.editors)} ${end(src)} ${end([place, pub].filter(Boolean).join(': '))}`).t(pages ? ` p. ${hyphen(pages)}.` : '');
      else if (web) b.t(`${end(title)} ${src ? end(src) : ''}`).t(l.accessed ? ` [accessed ${accessed(l, 'iso')}].` : '');
      else b.t(`${end(title)} ${src ? `${end(src)} ` : ''}`).t(vol).t(iss ? `(${iss})` : '').t(pages ? `:${hyphen(pages)}` : '').t(vol || pages ? '.' : '');
      if (doi) b.t(` doi:${doi}.`); else if (url) b.t(` ${url}`);
      return b.parts();
    }
    case 'ieee': {
      b.t(`[${n}] `).t(who ? `${who}, ` : '');
      if (book) b.i(tc(title)).t(edition ? `, ${edition}` : '').t('. ').t(thesis ? `${pub ? `${pub}, ` : ''}${year}.` : `${[place && pub ? `${place}: ${pub}` : place || pub, year].filter(Boolean).join(', ')}.`);
      else if (chap) b.t(`“${title},” in `).i(tc(src)).t(editorsFor(s, l.editors) ? `, ${editorsFor(s, l.editors)}` : '').t('. ').t(`${[place && pub ? `${place}: ${pub}` : place || pub, year].filter(Boolean).join(', ')}`).t(pages ? `, pp. ${pages}.` : '.');
      else if (web) b.t(`“${title}.” `).t(src ? `${src}. ` : '').t(url ? `${url}` : '').t(l.accessed ? ` (accessed ${accessed(l, 'us')}).` : '.');
      else if (l.item_type === 'conference_paper') b.t(`“${title},” in `).i(src ? `Proc. ${src}` : 'Proc.').t(year ? `, ${year}` : '').t(pages ? `, pp. ${pages}` : '').t('.');
      else b.t(`“${title},” `).i(src).t(vol ? `, vol. ${vol}` : '').t(iss ? `, no. ${iss}` : '').t(pages ? `, pp. ${pages}` : '').t(year ? `, ${year}` : '').t('.');
      if (doi) b.t(` doi: ${doi}.`); else if (url && !web) b.t(` [Online]. Available: ${url}`);
      return b.parts();
    }
    case 'vancouver': case 'ama11': {
      const it = s === 'ama11' ? 'i' : 't';
      b.t(s === 'vancouver' ? `${n}. ` : `${n}. `).t(who ? `${end(who)} ` : '');
      if (book) b[it](end(title)).t(edition ? ` ${edition}` : '').t(thesis ? (s === 'vancouver' ? ' [dissertation].' : ' Dissertation.') : '').t(` ${[place && pub ? `${place}: ${pub}` : place || pub].filter(Boolean).join('')}`).t(year ? `${place || pub ? '; ' : ''}${year}.` : '.');
      else if (chap) b.t(`${end(title)} In: ${editorsFor(s, l.editors)} `)[it](end(src)).t(` ${[place && pub ? `${place}: ${pub}` : place || pub].filter(Boolean).join('')}`).t(year ? `; ${year}` : '').t(pages ? (s === 'vancouver' ? `. p. ${hyphen(pages)}.` : `:${pages}.`) : '.');
      else if (web && s === 'vancouver') b.t(`${title} [Internet]. `).t(src ? `${src}; ` : '').t(year || '').t(l.accessed ? ` [cited ${accessed(l, 'iso')}]` : '').t('.').t(url ? ` Available from: ${url}` : '');
      else if (web) b.t(`${end(title)} `).t(src ? `${end(src)} ` : '').t(s === 'ama11' ? `${year ? `${end(year)} ` : ''}${l.accessed ? `Accessed ${accessed(l, 'us')}. ` : ''}${url}` : '');
      else b.t(`${end(title)} `)[it](src ? end(src) : '').t(year ? ` ${year}` : '').t(vol ? `;${vol}` : '').t(iss ? `(${iss})` : '').t(pages ? `:${s === 'vancouver' ? hyphen(pages) : pages}` : '').t('.');
      if (doi) b.t(` doi:${doi}`); else if (url && !web) b.t(s === 'vancouver' ? ` Available from: ${url}` : ` ${url}`);
      return b.parts();
    }
    case 'acs': {
      b.t(`(${n}) `).t(who ? `${end(who)} ` : '');
      if (book) b.i(tc(title)).t(edition ? `, ${edition}` : '').t(pub || place ? `; ${[pub, place].filter(Boolean).join(': ')}` : '').t(year ? `${pub || place ? ',' : '.'} ${year}` : '').t('.');
      else if (chap) b.t(`${title}. In `).i(tc(src)).t('; ').t(editorsFor(s, l.editors) ? `${editorsFor(s, l.editors)} ` : '').t([pub, place].filter(Boolean).join(': ')).t(year ? `, ${year}` : '').t(pages ? `; pp ${pages}.` : '.');
      else if (web) b.t(`${title}. `).t(src ? `${src}. ` : '').t(url ? `${url}` : '').t(l.accessed ? ` (accessed ${accessed(l, 'iso')}).` : '.');
      else b.t(`${title}. `).i(src).t(' ').b(year).t(vol ? ', ' : '').i(vol).t(iss ? ` (${iss})` : '').t(pages ? `, ${pages}` : '').t('.');
      if (doi) b.t(` DOI: ${doi}.`); else if (url && !web) b.t(` ${url}`);
      return b.parts();
    }
  }
  return b.t(title).parts();
}
/** Tidy runs: one space between words, no space before punctuation, no doubled full stops or ",." across runs. */
export function normParts(parts) {
  const out = [];
  for (const p of parts) {
    let t = String(p.t).replace(/\s+/g, ' ');
    const prev = out[out.length - 1];
    if (prev) {
      if (/\s$/.test(prev.t) && /^\s/.test(t)) t = t.replace(/^\s+/, '');
      if (/\s$/.test(prev.t) && /^[.,;:]/.test(t)) prev.t = prev.t.replace(/\s+$/, '');
      if (/[.?!]$/.test(prev.t) && /^\.(?!\.)/.test(t)) t = t.slice(1);
      if (/,$/.test(prev.t) && /^\./.test(t)) prev.t = prev.t.slice(0, -1);
    } else t = t.replace(/^\s+/, '');
    t = t.replace(/\s+([.,;:])/g, '$1').replace(/([^.])\.\.(?!\.)/g, '$1.').replace(/,\./g, '.')
      .replace(/([.?!][”’"])[.,]/g, '$1').replace(/,([”’])[.,]/g, ',$1').replace(/;,/g, ',').replace(/;\s*\./g, '.');
    if (t) out.push({ ...p, t });
  }
  if (out.length) out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, '').replace(/,([”’])$/, '.$1').replace(/[,;:]$/, '.')
    .replace(/([^.?!”’\s])$/, (m, c, off, str) => (/(?:https?:\/\/|doi:|\b10\.\d{4,})\S*$/.test(str) ? m : `${c}.`));
  return out.filter((p) => p.t);
}
export const plain = (parts) => normParts(parts).map((p) => p.t).join('');
/** The reference as plain text. A reference saved by hand for that style wins over the generated one. */
export function cite(l, style = 'apa7', n = 1) {
  const saved = savedRefs(l)[style];
  return saved && saved.trim() ? saved.trim() : plain(citeParts(l, style, n));
}
export function savedRefs(l) {
  const v = l?.saved_refs_json;
  if (!v) return {};
  if (typeof v === 'object') return v;
  try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
/** Rich parts for a reference, honouring a saved one (which is plain text, shown as typed). */
export function refParts(l, style = 'apa7', n = 1) {
  const saved = savedRefs(l)[style];
  if (saved && saved.trim()) return [{ t: saved.trim() }];
  return normParts(citeParts(l, style, n));
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const toHtml = (parts) => parts.map((p) => { let h = esc(p.t); if (p.i) h = `<i>${h}</i>`; if (p.b) h = `<b>${h}</b>`; return h; }).join('');
/** Every style for one source, generated and saved. */
export function allStyles(l) {
  const saved = savedRefs(l);
  return STYLES.map((st) => { const parts = citeParts(l, st.key, 1); return { ...st, generated: plain(parts), html: toHtml(refParts({ ...l, saved_refs_json: null }, st.key, 1)), saved: saved[st.key] || '' }; });
}

// ── Interchange formats (reference managers) ─────────────────
export const EXCHANGE = [
  { key: 'ris', label: 'RIS (EndNote, Zotero, Mendeley)', ext: 'ris', mime: 'application/x-research-info-systems' },
  { key: 'bibtex', label: 'BibTeX (LaTeX)', ext: 'bib', mime: 'application/x-bibtex' },
  { key: 'biblatex', label: 'BibLaTeX', ext: 'bib', mime: 'application/x-bibtex' },
  { key: 'csl', label: 'CSL-JSON (Zotero, Pandoc)', ext: 'json', mime: 'application/json' },
  { key: 'endnote', label: 'EndNote tagged (.enw)', ext: 'enw', mime: 'application/x-endnote-refer' },
  { key: 'refworks', label: 'RefWorks tagged', ext: 'txt', mime: 'text/plain' },
];
const plainAuthors = (a) => people(a).map((p) => (p.org ? p.org : [p.family, p.given].filter(Boolean).join(', ')));
export function exchange(items, format) {
  if (format === 'ris') {
    const TY = { journal_article: 'JOUR', book: 'BOOK', book_chapter: 'CHAP', conference_paper: 'CPAPER', thesis: 'THES', report: 'RPRT', web: 'ELEC', other: 'GEN' };
    return items.map((l) => {
      const [sp, ep] = dash(l.pages).split('–');
      return [`TY  - ${TY[l.item_type] || 'GEN'}`, ...plainAuthors(l.authors).map((a) => `AU  - ${a}`), ...plainAuthors(l.editors).map((a) => `ED  - ${a}`), `TI  - ${one(l.title)}`, l.year && `PY  - ${l.year}`,
        l.source && `${l.item_type === 'journal_article' ? 'JO' : 'T2'}  - ${one(l.source)}`, l.volume && `VL  - ${l.volume}`, l.issue && `IS  - ${l.issue}`, sp && `SP  - ${sp}`, ep && `EP  - ${ep}`,
        l.edition && `ET  - ${l.edition}`, l.publisher && `PB  - ${one(l.publisher)}`, l.place && `CY  - ${one(l.place)}`, l.doi && `DO  - ${cleanDoi(l.doi)}`, l.url && `UR  - ${l.url}`, l.accessed && `Y2  - ${l.accessed}`,
        l.abstract && `AB  - ${one(l.abstract)}`, ...String(l.tags || '').split(/[,;]/).map((k) => k.trim()).filter(Boolean).map((k) => `KW  - ${k}`), 'ER  - '].filter(Boolean).join('\r\n');
    }).join('\r\n\r\n');
  }
  if (format === 'bibtex' || format === 'biblatex') {
    const lx = format === 'biblatex';
    const TY = lx ? { journal_article: 'article', book: 'book', book_chapter: 'incollection', conference_paper: 'inproceedings', thesis: 'thesis', report: 'report', web: 'online' }
      : { journal_article: 'article', book: 'book', book_chapter: 'incollection', conference_paper: 'inproceedings', thesis: 'phdthesis', report: 'techreport', web: 'misc' };
    const e = (s) => one(s).replace(/([&%$#_])/g, '\\$1').replace(/[{}]/g, '');
    const used = new Set();
    return items.map((l) => {
      const first = (people(l.authors)[0]?.family || people(l.authors)[0]?.org || 'ref').normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '') || 'ref';
      let key = `${first}${l.year || 'nd'}`; for (let i = 0; used.has(key); i += 1) key = `${first}${l.year || 'nd'}${String.fromCharCode(97 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`; used.add(key);
      const container = l.item_type === 'journal_article' ? (lx ? 'journaltitle' : 'journal') : 'booktitle';
      const f = [['author', plainAuthors(l.authors).join(' and ')], ['editor', plainAuthors(l.editors).join(' and ')], ['title', l.title], [lx ? 'date' : 'year', l.year], [container, l.source],
        ['volume', l.volume], ['number', l.issue], ['pages', hyphen(l.pages).replace('-', '--')], ['edition', l.edition], [l.item_type === 'thesis' && !lx ? 'school' : l.item_type === 'report' && !lx ? 'institution' : 'publisher', l.publisher],
        [lx ? 'location' : 'address', l.place], ['doi', l.doi && cleanDoi(l.doi)], ['url', l.url], [lx ? 'urldate' : 'note', l.accessed && (lx ? l.accessed : `Accessed ${l.accessed}`)],
        ...(lx && l.item_type === 'thesis' ? [['type', 'phdthesis']] : [])].filter(([, v]) => v);
      return `@${TY[l.item_type] || 'misc'}{${key},\n${f.map(([k, v]) => `  ${k} = {${k === 'url' || k === 'doi' ? String(v).replace(/[{}]/g, '') : e(v)}}`).join(',\n')}\n}`;
    }).join('\n\n');
  }
  if (format === 'csl') {
    const TY = { journal_article: 'article-journal', book: 'book', book_chapter: 'chapter', conference_paper: 'paper-conference', thesis: 'thesis', report: 'report', web: 'webpage', other: 'document' };
    const who = (raw) => people(raw).map((p) => (p.org ? { literal: p.org } : { family: p.family, given: p.given }));
    return JSON.stringify(items.map((l) => {
      const y = parseInt(l.year, 10);
      const o = { id: `ref${l.id}`, type: TY[l.item_type] || 'document', title: l.title, author: who(l.authors), editor: who(l.editors), ...(y ? { issued: { 'date-parts': [[y]] } } : {}),
        'container-title': l.source || undefined, volume: l.volume || undefined, issue: l.issue || undefined, page: l.pages ? dash(l.pages) : undefined, edition: l.edition || undefined,
        publisher: l.publisher || undefined, 'publisher-place': l.place || undefined, DOI: l.doi ? cleanDoi(l.doi) : undefined, URL: l.url || undefined, abstract: l.abstract || undefined,
        ...(l.accessed ? { accessed: { 'date-parts': [String(l.accessed).split('-').map(Number)] } } : {}) };
      if (!o.editor.length) delete o.editor;
      return o;
    }), null, 2);
  }
  if (format === 'endnote') {
    const TY = { journal_article: 'Journal Article', book: 'Book', book_chapter: 'Book Section', conference_paper: 'Conference Paper', thesis: 'Thesis', report: 'Report', web: 'Web Page', other: 'Generic' };
    return items.map((l) => [`%0 ${TY[l.item_type] || 'Generic'}`, ...plainAuthors(l.authors).map((a) => `%A ${a}`), ...plainAuthors(l.editors).map((a) => `%E ${a}`), `%T ${one(l.title)}`, l.year && `%D ${l.year}`,
      l.source && `${l.item_type === 'journal_article' ? '%J' : '%B'} ${one(l.source)}`, l.volume && `%V ${l.volume}`, l.issue && `%N ${l.issue}`, l.pages && `%P ${dash(l.pages)}`, l.edition && `%7 ${l.edition}`,
      l.publisher && `%I ${one(l.publisher)}`, l.place && `%C ${one(l.place)}`, l.doi && `%R ${cleanDoi(l.doi)}`, l.url && `%U ${l.url}`, l.abstract && `%X ${one(l.abstract)}`].filter(Boolean).join('\n')).join('\n\n');
  }
  if (format === 'refworks') {
    const TY = { journal_article: 'Journal Article', book: 'Book, Whole', book_chapter: 'Book, Section', conference_paper: 'Conference Proceedings', thesis: 'Dissertation/Thesis', report: 'Report', web: 'Web Page', other: 'Generic' };
    return items.map((l) => [`RT ${TY[l.item_type] || 'Generic'}`, ...plainAuthors(l.authors).map((a) => `A1 ${a}`), ...plainAuthors(l.editors).map((a) => `A2 ${a}`), `T1 ${one(l.title)}`, l.year && `YR ${l.year}`,
      l.source && `JF ${one(l.source)}`, l.volume && `VO ${l.volume}`, l.issue && `IS ${l.issue}`, l.pages && `SP ${dash(l.pages).split('–')[0]}`, dash(l.pages).split('–')[1] && `OP ${dash(l.pages).split('–')[1]}`,
      l.edition && `ED ${l.edition}`, l.publisher && `PB ${one(l.publisher)}`, l.place && `PP ${one(l.place)}`, l.doi && `DO ${cleanDoi(l.doi)}`, l.url && `UL ${l.url}`, l.abstract && `AB ${one(l.abstract)}`].filter(Boolean).join('\n')).join('\n\n');
  }
  return null;
}
const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
