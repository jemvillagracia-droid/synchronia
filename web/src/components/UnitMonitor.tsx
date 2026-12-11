// Central Nexus as a unit monitor: one screen, an original humanoid unit in the middle synchronised with its pilot
// (the user), the MAGI verdict, the pilot's ID card, a psychographic display and the entry-plug energy reserve.
// Everything else opens as a pop-up from the dock along the bottom.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { Nexus } from '../lib/types';
import type { Command } from './CommandDisplay';
import { useClock } from './CommandDisplay';
import { monthName, weekdayName, dueLabel } from '../lib/format';
import { EvaCalendar, useCalendar } from './EvaCalendar';
import { formatTime, remaining, useTimer } from '../lib/timer';

type Area = Command['sync']['areas'][number];
export type DockKey = 'calendar' | 'deadlines' | 'profile' | 'activity' | 'development' | 'teaching' | 'research' | 'extension' | 'pd'
  | 'recent_records' | 'accomplishments' | 'recent_cvs' | 'captures' | 'sync' | 'magi'
  | 'link-research' | 'link-professional' | 'link-teaching' | 'link-extension' | 'link-cpd';

const lvlOf = (v: number | null) => (v == null ? 'off' : v < 40 ? 'low' : v < 75 ? 'mid' : 'high');
const pad3 = (n: number) => String(Math.round(n)).padStart(3, '0');
/** Size of an element, kept up to date as the window changes. */
function useBox<T extends Element>(): [RefObject<T>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, box];
}
const press = (f: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } };

/* ───────── Status strip ───────── */
function Strip({ c }: { c: Command }) {
  const lvl = c.deadlines.level;
  const ready = c.magi.filter((m) => m.status === 'ready').length;
  const t = useTimer();
  const d = c.deadlines;
  const op = t.mode === 'running' ? ['OPERATION IN PROGRESS', (t.label || 'FOCUS SESSION').toUpperCase()]
    : t.mode === 'paused' ? ['OPERATION SUSPENDED', (t.label || 'FOCUS SESSION').toUpperCase()]
      : d.overdue ? ['EMERGENCY', `${d.overdue} DEADLINE${d.overdue === 1 ? '' : 'S'} PASSED`]
        : d.due_today ? ['COMMENCING OPERATION', `${d.due_today} DUE TODAY`]
          : d.due_week ? ['STAND BY', `${d.due_week} DUE THIS WEEK`] : ['ALL SYSTEMS NOMINAL', 'AWAITING ORDERS'];
  return (
    <div className={`eva-status unit-strip lvl-${lvl}`} role="status" aria-label={`Unit status: alert ${lvl}, synchronization ${c.sync.overall} percent`}>
      <span className="eva-status-id"><i aria-hidden />UNIT 00 · CENTRAL NEXUS</span>
      <span className="um-pat"><b>PATTERN</b>FACULTY</span>
      <span><b>ALERT</b>{lvl.toUpperCase()}{c.deadlines.overdue ? ` · ${c.deadlines.overdue} OVERDUE` : ''}</span>
      <span><b>SYNC</b>{c.sync.overall}%</span>
      <span><b>MAGI</b>{ready}/3 READY</span>
      <span className={`eva-hazard um-op ${t.mode === 'running' ? 'run' : ''}`}><b>{op[0]}</b><small>{op[1]}</small></span>
    </div>
  );
}

/* ───────── Clock + alert pattern ───────── */
function LcdClock({ c, next, onOpen }: { c: Command; next: Nexus['deadlines']['items'][number] | undefined; onOpen: (k: DockKey) => void }) {
  const now = useClock();
  const h = now.getHours() % 12 || 12;
  const pm = now.getHours() >= 12;
  const digits = `${String(h).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const d = c.deadlines;
  const lamps: [typeof d.level, string][] = [['nominal', 'Nominal'], ['caution', 'Caution'], ['danger', 'Danger']];
  return (
    <section className="eva-tile um-clock" aria-label="Current date and time">
      <div className="eva-cap"><span>ACTIVE TIME</span><span className="eva-cap-sub">{weekdayName(now).toUpperCase().slice(0, 3)} · {now.getDate()} {monthName(now).toUpperCase().slice(0, 3)} {now.getFullYear()}</span></div>
      <div className="um-clock-row">
        <div className="eva-ampm" aria-hidden><span className={pm ? '' : 'on'}>AM</span><span className={pm ? 'on' : ''}>PM</span></div>
        <div className="eva-lcd um-lcd" aria-hidden><span className="ghost">88:88:88</span><span className="live">{digits}</span></div>
      </div>
      <div className="sr-only">{now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}</div>
      <div className="eva-lamps" role="group" aria-label={`Deadline status: ${d.level}`}>
        {lamps.map(([k, l]) => <span key={k} className={`lamp ${k} ${d.level === k ? 'on' : ''}`} aria-hidden={d.level !== k}>{l}</span>)}
      </div>
      <button className={`um-pattern lvl-${d.level}`} onClick={() => onOpen('deadlines')}>
        {next ? (
          <><b>{next.overdue ? 'PATTERN RED · DEADLINE PASSED' : 'PATTERN ORANGE · DEADLINE IDENTIFIED'}</b>
            <span>{next.title} · {next.due_date ? dueLabel(next.due_date) : ''}</span></>
        ) : <><b>NO PATTERN DETECTED</b><span>Nothing due in the next 30 days</span></>}
      </button>
    </section>
  );
}

/* ───────── MAGI: Research · Professional · Teaching ───────── */
const MAGI_LINK: Record<string, string> = { research: '/research', professional: '/portfolio', teaching: '/academic' };
const MAGI_STATUS = { ready: '承認 · READY', review: '審議 · REVIEW', no_data: '待機 · NO DATA' };
export function MagiPanel({ m }: { m: Command['magi'] }) {
  const by = (k: string) => m.find((x) => x.key === k)!;
  const review = m.some((x) => x.status === 'review');
  const verdict = m.every((x) => x.status === 'no_data') ? 'STANDBY' : review ? 'DELIBERATING' : 'APPROVED';
  const Block = ({ s, cls }: { s: Command['magi'][number]; cls: string }) => (
    <Link to={MAGI_LINK[s.key]} className={`magi-block ${cls} ${s.status}`} aria-label={`${s.name}, ${s.system}: ${MAGI_STATUS[s.status]}. ${s.detail}`} title={s.detail}>
      <span className="magi-name">{s.name}</span>
      <span className="magi-sys">{s.system}</span>
      <span className="magi-status">{MAGI_STATUS[s.status]}</span>
    </Link>
  );
  return (
    <section className="eva-tile um-magi" aria-label="MAGI decision">
      <div className="eva-cap"><span>MAGI · 提訴 決議</span><span className="eva-cap-sub">FILE: NEXUS_SYS · PRIORITY AAA</span></div>
      <div className="um-magi-stage">
        <Block s={by('professional')} cls="top" />
        <Block s={by('teaching')} cls="left" />
        <Block s={by('research')} cls="right" />
        <div className={`um-magi-core ${review ? 'review' : ''}`}>MAGI<small>{verdict}</small></div>
      </div>
    </section>
  );
}

/* ───────── Workload as toxicity bars ───────── */
function Toxicity({ w }: { w: Command['workload'] }) {
  const SEG = 20;
  return (
    <section className="eva-tile um-tox" aria-label="Workload level: open tasks by area">
      <div className="eva-cap"><span>WORKLOAD</span><span className="eva-cap-sub">OPEN TASKS · CAUTION {w.limits.caution} · DANGER {w.limits.danger}</span></div>
      <div className="work-rows">
        {w.areas.map((a, i) => {
          const lit = Math.min(SEG, a.open * 2);
          const lvl = a.open >= w.limits.danger ? 'danger' : a.open >= w.limits.caution ? 'caution' : 'nominal';
          return (
            <div key={a.key} className="work-row">
              <div className="um-subj"><b>{String(i).padStart(2, '0')}</b><em>{a.label}</em></div>
              <div className="work-bar" role="meter" aria-valuemin={0} aria-valuemax={w.limits.danger} aria-valuenow={a.open} aria-label={`${a.label}: ${a.open} open`}>
                {Array.from({ length: SEG }).map((_, j) => <span key={j} className={j < lit ? `on ${lvl}` : ''} />)}
              </div>
              <div className={`work-val ${lvl}`}>{a.open}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ───────── The unit: half machine, half pilot ───────── */
// One figure split down the middle: the left half is the unit's armour, the right half is the human pilot.
// Original line art. Each body region lights with the synchronization of one area of work.
const MECH: Record<string, string[]> = {
  head: [
    'M150,18 L138,20 L126,30 L120,48 L122,70 L130,84 L142,92 L150,94',
    'M138,22 L127,3 L134,4 L145,19', 'M131,27 L122,14 L126,13 L135,25',
    'M150,50 L128,50 L124,58 L130,64 L150,64', 'M146,57 L132,57',
    'M138,57 m-3,0 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0',
    'M150,74 L134,74 L130,82 L142,90', 'M126,68 L132,70', 'M125,63 L131,65',
    'M120,52 L113,54 L113,68 L121,70', 'M150,36 L136,38 L130,46',
  ],
  core: [
    'M150,94 L140,94 L138,110', 'M144,96 L144,108', 'M141,98 L141,108',
    'M150,108 L120,110 L112,130 L114,172 L126,196 L150,200',
    'M150,120 L128,122 L124,150 L134,168 L150,170',
    'M150,127 A13,13 0 0,0 150,153', 'M150,133 A7,7 0 0,0 150,147',
    'M128,176 L146,178', 'M127,182 L146,184', 'M127,188 L146,190',
    'M150,200 L128,198 L130,212 L150,214', 'M150,216 L131,214 L133,228 L150,230',
    'M118,132 L124,134', 'M116,150 L122,151',
  ],
  armL: [
    'M118,108 L84,104 L70,112 L66,150 L78,160 L104,156 L112,132 Z', 'M80,112 L76,148', 'M90,108 L86,152', 'M98,109 L95,154',
    'M74,118 m-1.8,0 a1.8,1.8 0 1,0 3.6,0 a1.8,1.8 0 1,0 -3.6,0', 'M74,144 m-1.8,0 a1.8,1.8 0 1,0 3.6,0 a1.8,1.8 0 1,0 -3.6,0',
    'M100,160 L82,162 L78,212 L96,214 Z', 'M90,166 L88,208',
    'M88,222 m-9,0 a9,9 0 1,0 18,0 a9,9 0 1,0 -18,0', 'M88,222 m-3,0 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0',
    'M98,232 L80,234 L70,290 L90,296 Z', 'M85,244 L78,284', 'M92,246 L86,288',
    'M72,298 L90,300 L88,308 L72,306 Z', 'M72,308 L90,310 L92,326 L74,330 Z',
    'M76,330 L74,346', 'M81,330 L80,348', 'M86,329 L86,346', 'M91,326 L95,340',
    'M100,162 C108,190 106,226 96,236',
  ],
  legs: [
    'M150,232 L124,232 L114,258 L126,268 L146,262 L150,262', 'M124,240 L144,242',
    'M146,264 L124,270 L120,336 L144,338 Z', 'M133,274 L131,330', 'M121,278 L117,330',
    'M118,340 L146,342 L144,362 L126,364 L116,352 Z', 'M131,348 m-3,0 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0',
    'M124,368 L144,368 L142,426 L120,424 Z', 'M126,380 L140,380', 'M126,388 L140,388', 'M125,396 L139,396',
    'M132,430 m-5,0 a5,5 0 1,0 10,0 a5,5 0 1,0 -10,0',
    'M118,437 L148,437 L150,452 L100,452 L104,444 Z', 'M110,446 L146,446',
  ],
};
const HUMAN: Record<string, string[]> = {
  head: [
    'M150,18 C168,18 180,32 180,52 C180,64 178,74 172,82 C166,90 158,94 150,94',
    'M180,52 C187,50 188,63 181,66',
    'M150,15 C171,13 185,26 184,48 C180,36 170,30 158,30 C155,30 152,31 150,32',
    'M158,57 C162,54 168,54 172,57 C168,60 162,60 158,57', 'M165,57 m-1.6,0 a1.6,1.6 0 1,0 3.2,0 a1.6,1.6 0 1,0 -3.2,0',
    'M157,50 C162,47 168,47 174,49', 'M150,58 L154,70 L150,72', 'M150,81 C154,82 158,81 161,79',
  ],
  core: [
    'M150,94 L160,94 C160,100 162,106 166,108',
    'M152,140 C166,147 182,147 196,136', 'M176,154 C186,160 190,168 190,178',
    'M152,176 C160,178 168,178 174,176', 'M152,194 C160,196 168,196 172,194', 'M152,212 C158,214 164,214 168,212',
    'M204,160 C202,182 196,202 188,222 C185,234 186,246 188,256',
  ],
  armL: [
    'M166,108 C182,110 198,114 207,124 C214,134 215,150 212,162',
    'M212,150 C219,176 219,202 214,224', 'M196,162 C198,190 198,208 198,226',
    'M198,226 C204,232 212,232 214,224',
    'M214,226 C221,252 220,274 214,298', 'M198,230 C200,258 200,280 202,298',
    'M202,298 C199,312 202,328 206,338 C208,347 214,347 214,338 L216,330 C221,320 219,308 214,298',
    'M202,306 C195,312 193,320 196,328',
  ],
  legs: [
    'M150,256 C162,259 178,257 188,254',
    'M188,256 C197,282 196,312 190,340 C187,360 190,382 188,402 C186,420 184,428 184,436',
    'M152,264 C156,290 158,320 158,342 C158,372 160,402 162,436',
    'M162,346 C170,350 180,350 186,344',
    'M162,437 L184,437 C196,440 202,446 200,452 L160,452 Z',
  ],
};
const PART_AREA: Record<string, string> = { head: 'research', core: 'professional', armL: 'teaching', armR: 'extension', legs: 'cpd' };
const PART_DOCK: Record<string, DockKey> = { head: 'link-research', core: 'link-professional', armL: 'link-teaching', armR: 'link-extension', legs: 'link-cpd' };
const NODE: Record<string, [number, number]> = { head: [138, 57], core: [150, 140], armL: [88, 222], armR: [206, 230], legs: [131, 348] };
// Callout boxes: the machine's areas on the left, the pilot's on the right
const CALL: Record<string, [number, number]> = { head: [-142, 64], armL: [-142, 300], legs: [-142, 470], core: [252, 160], armR: [252, 380] };
const CW = 184; // callout width: code, the full area name and its rate, with room between them
/** A callout label that never runs into the rate: squeezed (never cut) if a font renders it wider than its slot. */
function FitText({ x, y, max, className, children }: { x: number; y: number; max: number; className: string; children: string }) {
  const ref = useRef<SVGTextElement>(null); const [len, setLen] = useState<number | undefined>();
  useEffect(() => { const el = ref.current; if (!el) return; el.removeAttribute('textLength'); const w = el.getComputedTextLength(); setLen(w > max ? max : undefined); }, [children, max]);
  return <text ref={ref} x={x} y={y} className={className} textLength={len} lengthAdjust={len ? 'spacingAndGlyphs' : undefined}>{children}</text>;
}
const K = 1.3; // the figure is drawn at 1.3× inside the frame
const at = ([x, y]: [number, number]): [number, number] => [150 + (x - 150) * K, 12 + y * K];

function UnitFigure({ sync, onOpen }: { sync: Command['sync']; onOpen: (k: DockKey) => void }) {
  const area = (k: string) => sync.areas.find((a) => a.key === PART_AREA[k])!;
  const groups: [string, string[], string][] = [
    ['head', MECH.head, 'mech'], ['core', MECH.core, 'mech'], ['armL', MECH.armL, 'mech'], ['legs', MECH.legs, 'mech'],
    ['head', HUMAN.head, 'flesh'], ['core', HUMAN.core, 'flesh'], ['armR', HUMAN.armL, 'flesh'], ['legs', HUMAN.legs, 'flesh'],
  ];
  const label = (a: Area) => `${a.link} ${a.label}: ${a.value == null ? 'no data' : `${a.value} percent`}. ${a.basis}`;
  const overall = lvlOf(sync.areas.some((a) => a.value != null) ? sync.overall : null);
  return (
    <svg className="um-figure" viewBox="-146 0 584 622" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Unit 00, half machine and half pilot, lit by synchronization in each area">
      <defs>
        <pattern id="um-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20,0 L0,0 0,20" fill="none" className="um-gridline" /></pattern>
        <filter id="um-glow"><feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <radialGradient id="um-halo"><stop offset="0" className="um-halo-a" /><stop offset="1" className="um-halo-b" /></radialGradient>
        <linearGradient id="um-scan-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" className="um-scan-a" /><stop offset=".85" className="um-scan-b" /><stop offset="1" className="um-scan-c" /></linearGradient>
        <linearGradient id="um-mech-g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" className="um-mech-a" /><stop offset="1" className="um-mech-b" /></linearGradient>
        <clipPath id="um-clip"><rect x="40" y="0" width="220" height="462" /></clipPath>
      </defs>
      <rect x="-146" y="0" width="584" height="622" fill="url(#um-grid)" />
      <g transform={`translate(150 12) scale(${K}) translate(-150 0)`}>
      <circle cx="150" cy="235" r="215" fill="url(#um-halo)" className="um-halo" />
      <g className="um-ring r1"><circle cx="150" cy="235" r="196" />{Array.from({ length: 72 }).map((_, i) => { const t = (i / 72) * Math.PI * 2; const r2 = i % 6 ? 190 : 182; return <line key={i} x1={150 + 196 * Math.cos(t)} y1={235 + 196 * Math.sin(t)} x2={150 + r2 * Math.cos(t)} y2={235 + r2 * Math.sin(t)} />; })}</g>
      <g className="um-ring r2"><circle cx="150" cy="235" r="168" strokeDasharray="60 14 6 14" /></g>
      <g className="um-ring r3"><path d="M150,52 A183,183 0 0,1 333,235" /><path d="M150,418 A183,183 0 0,1 -33,235" /></g>
      {groups.map(([k, ds, kind], gi) => {
        const a = area(k);
        return (
          <g key={gi} className={`um-part ${kind} ${lvlOf(a.value)}`} role="button" tabIndex={kind === 'mech' || k === 'armR' ? 0 : -1} aria-label={label(a)}
            onClick={() => onOpen(PART_DOCK[k])} onKeyDown={press(() => onOpen(PART_DOCK[k]))}>
            {ds.map((d, i) => <path key={i} d={d} />)}
            {ds.map((d, i) => <path key={`h${i}`} d={d} className="um-hit" />)}
          </g>
        );
      })}
      <g clipPath="url(#um-clip)"><rect x="40" y="-60" width="220" height="60" fill="url(#um-scan-g)" className="um-scan" /></g>
      <circle cx="150" cy="140" r="13" className={`um-core-pulse ${lvlOf(area('core').value)}`} />
      <path d="M150,6 L150,456" className={`um-seam-line ${overall}`} />
      {Array.from({ length: 22 }).map((_, i) => <path key={i} d={`M${i % 2 ? 146 : 147},${16 + i * 20} L${i % 2 ? 154 : 153},${16 + i * 20}`} className={`um-seam-tick ${overall}`} />)}
      <text x="60" y="14" className="um-tag" textAnchor="middle">UNIT 00</text>
      <text x="240" y="14" className="um-tag" textAnchor="middle">PILOT</text>
      </g>
      {Object.keys(CALL).map((k) => {
        const a = area(k); const [nx, ny] = at(NODE[k]); const [bx, by] = CALL[k]; const right = bx > 150;
        const ex = right ? bx : bx + CW; const ey = by + 14;
        return (
          <g key={`c-${k}`} className={`um-call ${lvlOf(a.value)}`} role="button" tabIndex={0} aria-label={label(a)} onClick={() => onOpen(PART_DOCK[k])} onKeyDown={press(() => onOpen(PART_DOCK[k]))}>
            <path d={`M${ex},${ey} L${right ? ex - 24 : ex + 24},${ey} L${nx},${ny}`} className="um-lead" />
            <circle cx={nx} cy={ny} r="4" className="um-node" filter="url(#um-glow)" />
            <rect x={bx} y={by} width={CW} height="28" />
            <text x={bx + 7} y={by + 19} className="um-call-code">{a.link}</text>
            <FitText x={bx + 32} y={by + 19} max={CW - 32 - 58} className="um-call-lab">{a.label.toUpperCase()}</FitText>
            <text x={bx + CW - 6} y={by + 19} className="um-call-val" textAnchor="end">{a.value == null ? '---' : `${pad3(a.value)}%`}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** A column of record lines, as many whole lines as the box holds. */
function Neuron({ title, sub, lines, dock, onOpen }: { title: string; sub: string; lines: string[]; dock: DockKey; onOpen: (k: DockKey) => void }) {
  const [ref, box] = useBox<HTMLUListElement>();
  const LINE = 15;
  const fit = Math.max(0, Math.floor(box.h / LINE));
  const shown = lines.slice(0, fit);
  return (
    <button className="um-neuron" onClick={() => onOpen(dock)} aria-label={`${title}: ${lines.length} item${lines.length === 1 ? '' : 's'}. Open`}>
      <span className="um-neuron-h">{title}<small>{sub}</small></span>
      <ul ref={ref} aria-hidden>
        {shown.map((l, i) => <li key={i}>{l}</li>)}
        {lines.length === 0 && fit > 0 && <li className="none">NO SIGNAL</li>}
      </ul>
    </button>
  );
}

function useCountUp(target: number, ms = 1200) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return undefined; }
    let raf = 0; const t0 = performance.now(); const from = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(from + (target - from) * (1 - (1 - k) ** 3)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function SyncCore({ sync, data, onOpen }: { sync: Command['sync']; data: Nexus; onOpen: (k: DockKey) => void }) {
  const v = sync.overall;
  const shown = useCountUp(v);
  const any = sync.areas.some((a) => a.value != null);
  const state = !any ? 'NO DATA · STANDBY' : v >= 75 ? 'SYNCHRONIZED' : v >= 40 ? 'PARTIAL SYNCHRONIZATION' : 'LOW SYNCHRONIZATION';
  return (
    <section className="eva-tile um-core" aria-label="Unit and pilot">
      <div className="eva-cap"><span>UNIT 00 ⇄ PILOT</span><span className="eva-cap-sub">CHOOSE A PART TO OPEN ITS RECORDS</span></div>
      <button className={`um-ratio ${lvlOf(any ? v : null)}`} onClick={() => onOpen('sync')} aria-label={`Synchronization ratio ${v} percent, ${state}. Open the synchronization report`}>
        <span className="um-ratio-cap">SYNCHRONIZATION RATIO</span>
        <span className="um-ratio-num eva-num" aria-hidden><span className="ghost">888.8</span><span className="live">{any ? shown.toFixed(1).padStart(5, '0') : '---.-'}</span></span>
        <span className="um-ratio-pct" aria-hidden>%</span>
        <span className="um-ratio-state">{state}</span>
      </button>
      <div className="um-figure-wrap"><UnitFigure sync={sync} onOpen={onOpen} /></div>
      <div className="um-neurons">
        <Neuron title="SENSORY NEURON" sub="INPUT · RECENT RECORDS" dock="recent_records" onOpen={onOpen}
          lines={data.recent_records.map((r) => `${r.label} · ${r.title}`.toUpperCase())} />
        <Neuron title="MOTOR NEURON" sub="OUTPUT · DUE" dock="deadlines" onOpen={onOpen}
          lines={data.deadlines.items.map((t) => `${t.due_date ? dueLabel(t.due_date) : ''} · ${t.title}`.toUpperCase())} />
        <Neuron title="PROTO NEURON" sub="ACHIEVEMENT" dock="accomplishments" onOpen={onOpen}
          lines={data.accomplishments.map((a) => `${a.label} · ${a.title}`.toUpperCase())} />
      </div>
    </section>
  );
}

/* ───────── Pilot ID card ───────── */
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function Barcode({ seed }: { seed: number }) {
  const bars: [number, number][] = []; let x = 0; let s = seed || 7;
  for (let i = 0; i < 34; i += 1) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const w = 1 + (s % 3); bars.push([x, w]); x += w + 1 + ((s >> 4) % 2); }
  return <svg className="um-barcode" viewBox={`0 0 ${x} 20`} preserveAspectRatio="none" aria-hidden>{bars.map(([bx, w], i) => <rect key={i} x={bx} y="0" width={w} height="20" />)}</svg>;
}
function PilotCard({ p, onOpen }: { p: Nexus['profile']; onOpen: (k: DockKey) => void }) {
  const name = p.full_name || 'UNREGISTERED PILOT';
  const parts = (p.full_name || '').trim().split(/\s+/);
  const romaji = parts.length > 1 ? `${parts[parts.length - 1].toUpperCase()},${parts.slice(0, -1).join(' ').toLowerCase()}` : name.toLowerCase();
  const id = String(hash(name) % 10_000_000).padStart(7, '0');
  const rows: [string, string | null | undefined][] = [
    ['position', p.current_position], ['designation', [p.professional_title, p.academic_designation].filter(Boolean).join(' · ')],
    ['specialization', p.specialization], ['target', p.career_goal],
  ];
  return (
    <button className="eva-tile um-pilot-card" onClick={() => onOpen('profile')} aria-label={`Pilot record: ${name}. Profile ${p.completeness.filled} of ${p.completeness.total} complete. Open the profile`}>
      <span className="um-id-photo" aria-hidden>
        <svg viewBox="0 0 80 96"><path d="M40,14 C28,14 22,24 22,36 C22,50 30,60 40,60 C50,60 58,50 58,36 C58,24 52,14 40,14 Z" /><path d="M22,34 C22,18 32,10 42,11 C54,12 60,22 58,34 C52,26 44,24 36,22 C30,26 26,30 22,34 Z" className="hair" /><path d="M33,60 L33,68 L14,74 C8,77 6,84 6,96 L74,96 C74,84 72,77 66,74 L47,68 L47,60" /><path d="M33,68 L40,80 L47,68" /></svg>
      </span>
      <span className="um-id-body">
        <span className="um-id-name">{name.toUpperCase()}</span>
        <span className="um-id-romaji">{romaji}</span>
        {rows.map(([k, v]) => <span key={k} className="um-id-row"><i>{k}:</i> {v || <em>not recorded</em>}</span>)}
      </span>
      <span className="um-id-foot">
        <Barcode seed={hash(name)} />
        <span className="um-id-no">{id}</span>
        <span className="um-id-comp">PROFILE {p.completeness.filled}/{p.completeness.total}{p.completeness.filled === p.completeness.total ? ' · CHECK O.K.' : ''}</span>
      </span>
    </button>
  );
}

/* ───────── Psychographic display ───────── */
function Psycho({ c }: { c: Command }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const W = 420; const H = Math.max(170, Math.min(520, box.w ? Math.round((W * box.h) / box.w) : 300)); const X0 = 66, CX = 190, CY = H - 30; const GAP = (CY - 60) / 5;
  const links = [...c.sync.areas].reverse();
  const tangle = useMemo(() => {
    const days = c.activity.days.map((d) => d.portfolio + d.academic + d.cv + d.other);
    const max = Math.max(1, ...days);
    let seed = 7; for (const d of days) seed = (seed * 31 + d) % 9973;
    const pts: string[] = [];
    const N = days.length * 6;
    for (let i = 0; i <= N; i += 1) {
      const t = i / N; const k = days[Math.min(days.length - 1, Math.floor(t * days.length))] / max;
      const r = 6 + k * 46; // loop size follows that day's activity
      const th = i * 0.95 + seed;
      const x = CX + 10 + t * (W - CX - 30) + r * Math.cos(th);
      const y = CY - 14 - k * (CY - 80) * (0.6 + 0.4 * Math.sin(i * 0.21 + seed)) + r * Math.sin(th) * 0.9;
      pts.push(`${x.toFixed(1)},${Math.min(CY - 2, y).toFixed(1)}`);
    }
    return `M${CX},${CY} L${pts.join(' ')}`;
  }, [c.activity.days, CY]);
  return (
    <section className="eva-tile um-psycho" aria-label={`Psychographic display: ${c.activity.this_week} record changes this week, ${c.activity.total_30} in 30 days`}>
      <div className="eva-cap"><span>PSYCHOGRAPHIC DISPLAY</span><span className="eva-cap-sub">ACTIVITY · 30 DAYS</span></div>
      <div className="um-psy-box" ref={ref}><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
        {links.map((a, i) => {
          const y = 22 + i * GAP;
          return (
            <g key={a.key} className={`um-psy-link ${lvlOf(a.value)}`}>
              <text x="2" y={y + 4}>LINK {a.link}</text>
              <text x={X0 + 4} y={y - 5} className="v">{a.value == null ? '' : `${a.value}%`}</text>
              <path d={`M${X0},${y} L${CX - 70 + i * 8},${y} Q${CX - 6},${y + 10} ${CX},${CY}`} />
            </g>
          );
        })}
        <path d={tangle} className="um-psy-tangle" pathLength={1} />
        <line x1="0" x2={W} y1={CY + 8} y2={CY + 8} className="um-psy-axis" />
        {[-50, -25, 0, 25, 50].map((v) => <text key={v} x={CX + v * 2.6} y={H - 4} className="um-psy-tick" textAnchor="middle">{v === 0 ? '±0' : v > 0 ? `+${v}` : v}</text>)}
      </svg></div>
    </section>
  );
}

/* ───────── Entry plug: the System Timer as reserve energy ───────── */
function EntryPlug() {
  useClock(); // re-render every second while a countdown runs
  const t = useTimer();
  const rem = remaining(t);
  const frac = t.mode === 'running' || t.mode === 'paused' ? rem / t.durationMs : 0;
  const lit = Math.ceil(frac * 6);
  const status = t.mode === 'running' ? 'PILOT ENGAGED' : t.mode === 'paused' ? 'SUSPENDED' : t.mode === 'down' ? 'POWER DEPLETED' : 'NO ENTRY PLUG';
  const sub = t.mode === 'idle' ? 'UNMANNED' : t.label || 'FOCUS SESSION';
  return (
    <Link to="/timer" className={`eva-tile um-plug m-${t.mode}`} aria-label={`Entry plug: ${status}. ${t.mode === 'idle' ? 'Open the System Timer' : `${formatTime(rem)} remaining`}`}>
      <span className="eva-cap"><span>{status}</span><span className="eva-cap-sub">{sub.toUpperCase()}</span></span>
      <span className="um-plug-body" aria-hidden>
        <span className="um-plug-sys">
          <span className={t.mode === 'running' ? 'on' : ''}>LIFE SUPPORT</span>
          <span className={t.mode === 'running' && t.music && !t.muted ? 'on' : ''}>LINK CONTROL</span>
          <span className={!t.muted ? 'on' : ''}>EXT. COMMS</span>
        </span>
        <span className="um-plug-segs">
          {Array.from({ length: 6 }).map((_, i) => <span key={i} className={i < lit ? 'on' : ''} style={{ bottom: `${i * 15}%` }}><i>SEG.{i + 1}</i></span>)}
        </span>
      </span>
      <span className="um-plug-foot" aria-hidden><span className="border">BORDER LINE</span><span className="eva-num">{t.mode === 'idle' ? '--:--:--' : formatTime(rem)}</span><span className="u">RESERVE ENERGY REMAINING</span></span>
    </Link>
  );
}

/* ───────── Dock ───────── */
export interface DockItem { key: DockKey; code: string; label: string; badge?: number; alert?: boolean }
function Dock({ items, onOpen }: { items: DockItem[]; onOpen: (k: DockKey) => void }) {
  return (
    <nav className="um-dock" aria-label="Open a monitor">
      {items.map((d) => (
        <button key={d.key} className={`um-dock-btn ${d.alert ? 'alert' : ''}`} onClick={() => onOpen(d.key)} data-dock={d.key}>
          <span className="code">{d.code}</span><span className="lab">{d.label}</span>
          {!!d.badge && <span className="badge num">{d.badge > 99 ? '99+' : d.badge}</span>}
        </button>
      ))}
    </nav>
  );
}

export function UnitMonitor({ data, dock, onOpen, cal, head }: { data: Nexus; dock: DockItem[]; onOpen: (k: DockKey) => void; cal: ReturnType<typeof useCalendar>; head?: ReactNode }) {
  const c = data.command!;
  return (
    <div className="unit-monitor">
      {head}
      <Strip c={c} />
      <div className="um-body">
        <div className="um-col um-left">
          <LcdClock c={c} next={data.deadlines.items[0]} onOpen={onOpen} />
          <div className="um-cal"><EvaCalendar cal={cal} /></div>
          <Toxicity w={c.workload} />
        </div>
        <SyncCore sync={c.sync} data={data} onOpen={onOpen} />
        <div className="um-col um-right">
          <PilotCard p={data.profile} onOpen={onOpen} />
          <Psycho c={c} />
          <EntryPlug />
        </div>
      </div>
      <Dock items={dock} onOpen={onOpen} />
    </div>
  );
}

/* ───────── Area synchronization alert ───────── */
const AREA_DOCK: Record<string, DockKey> = { research: 'research', professional: 'development', teaching: 'teaching', extension: 'extension', cpd: 'pd' };
const AREA_PATH: Record<string, string> = { research: '/research', professional: '/portfolio', teaching: '/academic', extension: '/academic', cpd: '/portfolio/development' };
const ADVICE: Record<string, [string, string, string, string]> = {
  // [no data, low, partial, good]
  research: ['No research projects yet. Register a project to link this area.', 'Projects sit at early stages. Move one project to its next stage.', 'Keep the active projects moving towards writing and completion.', 'Research is well along. Keep it moving.'],
  professional: ['No portfolio records yet. Add your education, trainings or awards.', 'Most records lack evidence or details. Link certificates and fill the missing fields.', 'Some records still need evidence or details.', 'Every record is evidenced and complete.'],
  teaching: ['No active classes. Add a teaching load for this term.', 'Active courses lack an approved syllabus. Finish and approve them.', 'Some active courses still need an approved syllabus.', 'Every active course has an approved syllabus.'],
  extension: ['No extension activities yet. Plan one with the community.', 'Extension activities are still at planning. Start or finish one.', 'Activities are under way. Finish them and record the results.', 'Extension work is completed and recorded.'],
  cpd: ['No training hours this year. Record a training or seminar you attended.', 'Training hours are well below the yearly target.', 'Training hours are on the way to the yearly target.', 'The yearly training target is met.'],
};
const bits = (t: string, n: number) => { let out = ''; for (let i = 0; out.length < n; i += 1) out += t.charCodeAt(i % t.length).toString(2).padStart(8, '0') + ' '; return out.slice(0, n); };

/** Progress so far: one segmented bar per part of the area, lit in turn. */
function ProgressChart({ a }: { a: Area }) {
  const ch = a.chart;
  if (!ch) return null;
  const SEG = 20;
  return (
    <section className="um-prog" aria-label={`Progress so far: ${ch.title}`}>
      <div className="um-prog-h"><span>PROGRESS SO FAR</span><small>{ch.title}</small></div>
      {ch.items.length === 0 ? <div className="um-prog-none">Nothing recorded yet.</div> : (
        <div className="um-prog-rows">
          {ch.items.map((it, i) => {
            const lit = it.value > 0 ? Math.max(1, Math.round((it.value / it.max) * SEG)) : 0;
            const lvl = lvlOf(Math.round((it.value / it.max) * 100));
            return (
              <div key={i} className="um-prog-row" role="meter" aria-valuemin={0} aria-valuemax={it.max} aria-valuenow={it.value} aria-label={`${it.label}: ${it.note || it.value}`}>
                <span className="lab" title={it.label}>{it.label}</span>
                <span className="bar" aria-hidden>
                  {Array.from({ length: SEG }).map((_, j) => <i key={j} className={j < lit ? `on ${lvl}` : ''} style={{ animationDelay: `${0.9 + i * 0.08 + j * 0.025}s` }} />)}
                </span>
                <span className="val">{it.note || it.value}</span>
              </div>
            );
          })}
        </div>
      )}
      {ch.summary && <div className="um-prog-sum">{ch.summary}</div>}
    </section>
  );
}

export function SyncAlert({ a, onOpen }: { a: Area; onOpen: (k: DockKey) => void }) {
  const lvl = lvlOf(a.value);
  const [pattern, big, box] = lvl === 'off' ? ['PATTERN: NONE', 'NO SIGNAL', 'UNLINKED']
    : lvl === 'low' ? ['PATTERN: BLUE', 'ANGEL', 'IDENTIFIED']
      : lvl === 'mid' ? ['PATTERN: ORANGE', 'CONTAMINATION', 'PSYCHOLOGICAL'] : ['PATTERN: GREEN', 'STABLE', 'SYNCHRONIZED'];
  const advice = ADVICE[a.key][lvl === 'off' ? 0 : lvl === 'low' ? 1 : lvl === 'mid' ? 2 : 3];
  const row = bits(`${a.label} ${a.link}`, 160);
  const rate = useCountUp(a.value ?? 0, 1400);
  const Bits = ({ t, rev }: { t: string; rev?: boolean }) => <span className={`um-bits-run ${rev ? 'rev' : ''}`}>{t} {t} </span>;
  return (
    <div className={`um-alert ${lvl}`} role="alert">
      <div className="um-alert-bits" aria-hidden><Bits t={row} /><br /><Bits t={bits(a.basis, 160)} rev /></div>
      <div className="um-alert-pattern">{pattern}</div>
      <div className="um-alert-big" style={{ fontSize: `min(${Math.min(76, Math.floor(540 / (big.length * 0.6)))}px, ${Math.floor(70 / (big.length * 0.6))}vw)` }}>{big}</div>
      <div className="um-alert-rule" aria-hidden><i /><i /></div>
      <div className="um-alert-box">{box}</div>
      <div className="um-alert-magi" aria-hidden>MAGI-1-2-3 · LINK {a.link}</div>
      <div className="um-alert-read">
        <span className="um-alert-area">{a.link} · {a.label.toUpperCase()}</span>
        <span className="um-alert-rate eva-num">{a.value == null ? '---.-' : rate.toFixed(1).padStart(5, '0')}<small>%</small></span>
      </div>
      <p className="um-alert-basis">{a.basis}.</p>
      <p className="um-alert-advice">{advice}</p>
      <ProgressChart a={a} />
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn btn-sm" onClick={() => onOpen(AREA_DOCK[a.key])}>Show the records</button>
        <Link className="btn btn-sm btn-primary" to={AREA_PATH[a.key]}>Open {a.label}</Link>
      </div>
      <div className="um-alert-bits" aria-hidden><Bits t={bits(a.label, 160)} /></div>
    </div>
  );
}
