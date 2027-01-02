import { CalData, KIND_LABEL, todayIso } from '../lib/calendar';
import { useEffect, useMemo, useState } from 'react';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-BoldItalic.woff2?url';
import { plural } from '../lib/format';

// Seven-segment LCD face (DSEG, SIL Open Font License), loaded locally.
if (typeof FontFace !== 'undefined') {
  new FontFace('DSEG7', `url(${dsegUrl}) format('woff2')`).load().then((f) => document.fonts.add(f)).catch(() => {});
}

export interface Command {
  deadlines: { overdue: number; due_today: number; due_week: number; level: 'nominal' | 'caution' | 'danger' };
  activity: { days: { date: string; portfolio: number; academic: number; cv: number; other: number }[]; this_week: number; last_week: number; total_30: number };
  workload: { areas: { key: string; label: string; open: number }[]; limits: { caution: number; danger: number } };
  magi: { key: string; name: string; system: string; status: 'ready' | 'review' | 'no_data'; detail: string }[];
  sync: { overall: number; cpd_target: number; cpd_period: string; areas: { key: string; label: string; link: string; value: number | null; basis: string;
    chart?: { title: string; unit: string; summary?: string; items: { label: string; value: number; max: number; note?: string }[] } }[] };
}

export function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: number;
    const tick = () => { setNow(new Date()); t = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5); };
    t = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    return () => window.clearTimeout(t);
  }, []);
  return now;
}

const SERIES: { key: 'portfolio' | 'academic' | 'cv' | 'other'; label: string; color: string }[] = [
  { key: 'academic', label: 'Academic', color: '#c4a3ff' },
  { key: 'portfolio', label: 'Portfolio', color: '#ff9f43' },
  { key: 'cv', label: 'CV Studio', color: '#e05aa8' },
  { key: 'other', label: 'Other', color: '#6f7cff' },
];

function smooth(points: [number, number][]) {
  if (points.length < 2) return '';
  let p = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1]; const [x1, y1] = points[i]; const mx = (x0 + x1) / 2;
    p += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return p;
}

export function SyncGraph({ a }: { a: Command['activity'] }) {
  const W = 600, H = 220, PAD = 26;
  const { layers, max } = useMemo(() => {
    const totals = a.days.map((d) => d.portfolio + d.academic + d.cv + d.other);
    const m = Math.max(4, ...totals);
    let base = a.days.map(() => 0);
    const ls = SERIES.map((s) => {
      const top = a.days.map((d, i) => base[i] + d[s.key]);
      const x = (i: number) => PAD + (i * (W - PAD * 2)) / (a.days.length - 1);
      const y = (v: number) => H - PAD - (v / m) * (H - PAD * 2);
      const upper = top.map((v, i) => [x(i), y(v)] as [number, number]);
      const lower = base.map((v, i) => [x(i), y(v)] as [number, number]).reverse();
      const path = `${smooth(upper)} L${lower[0][0]},${lower[0][1]} ${smooth(lower).replace(/^M[^C]*/, '')} Z`;
      base = top;
      return { ...s, path, line: smooth(upper) };
    });
    return { layers: ls, max: m };
  }, [a.days]);
  const delta = a.this_week - a.last_week;
  return (
    <section className="eva-tile eva-sync" aria-label="Synchronization graph: record activity in the last 30 days">
      <div className="eva-cap"><span>SYNCHRONIZATION GRAPH</span><span className="eva-cap-sub">RECORD ACTIVITY · LAST 30 DAYS</span></div>
      <div className="eva-sync-body">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${plural(a.total_30, 'change')} in 30 days; ${a.this_week} this week`}>
          <defs>
            <filter id="glow"><feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
            {layers.map((l) => (
              <linearGradient key={l.key} id={`g-${l.key}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={l.color} stopOpacity=".85" /><stop offset="1" stopColor={l.color} stopOpacity=".15" /></linearGradient>
            ))}
          </defs>
          {Array.from({ length: 9 }).map((_, i) => (
            <line key={i} x1="0" x2={W} y1={PAD + (i * (H - PAD * 2)) / 8} y2={PAD + (i * (H - PAD * 2)) / 8} style={{ stroke: i < 4 ? 'var(--accent)' : 'var(--nx-magenta)' }} strokeOpacity=".35" strokeWidth="1" />
          ))}
          {layers.map((l) => <path key={l.key} d={l.path} fill={`url(#g-${l.key})`} />)}
          {layers.map((l) => <path key={`${l.key}-l`} d={l.line} fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="1.2" filter="url(#glow)" />)}
          <text x={W - 4} y={PAD - 6} textAnchor="end" className="eva-axis">+{max}</text>
          <text x={W - 4} y={H - PAD + 14} textAnchor="end" className="eva-axis">±00</text>
        </svg>
        <div className="eva-readouts">
          <div><span className="eva-num">{String(a.this_week).padStart(3, '0')}</span><span>THIS WEEK</span></div>
          <div><span className="eva-num dim">{String(a.last_week).padStart(3, '0')}</span><span>LAST WEEK</span></div>
          <div><span className={`eva-num ${delta < 0 ? 'neg' : ''}`}>{delta >= 0 ? '+' : '−'}{String(Math.abs(delta)).padStart(2, '0')}</span><span>CHANGE</span></div>
        </div>
      </div>
      <div className="eva-legend">{SERIES.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
    </section>
  );
}

const dayDiff = (iso: string) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((new Date(`${iso}T00:00:00`).getTime() - t.getTime()) / 86400000); };

/** "Time remaining" readouts: days to the next open item and to the next holiday. */
export function Countdown({ cal }: { cal: CalData | null }) {
  if (!cal) return null;
  const today = todayIso();
  const nextEv = cal.events.filter((e) => e.date >= today && !e.done).sort((a, b) => a.date.localeCompare(b.date))[0];
  const nextHol = cal.holidays.filter((h) => h.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const cell = (label: string, item: { date: string; title: string; tag: string } | null) => {
    const n = item ? dayDiff(item.date) : null;
    return (
      <div className="eva-count" role="group" aria-label={item ? `${label}: ${item.title}, ${n === 0 ? 'today' : `in ${n} day${n === 1 ? '' : 's'}`}` : `${label}: none`}>
        <div className="eva-count-cap">{label}</div>
        <div className="eva-count-row" aria-hidden>
          <span className="eva-num">{item ? String(Math.min(n!, 999)).padStart(3, '0') : '---'}</span><span className="u">{n === 0 ? 'TODAY' : 'DAYS'}</span>
        </div>
        <div className="eva-count-t">{item ? <><b>{item.tag}</b> {item.title}</> : 'Nothing scheduled'}</div>
      </div>
    );
  };
  return (
    <div className="eva-countdown">
      {cell('NEXT ITEM', nextEv ? { date: nextEv.date, title: nextEv.title, tag: (KIND_LABEL[nextEv.kind] || nextEv.kind).toUpperCase() } : null)}
      {cell('NEXT HOLIDAY', nextHol ? { date: nextHol.date, title: nextHol.name, tag: nextHol.region } : null)}
    </div>
  );
}
