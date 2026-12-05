// Colour themes (Settings › Appearance). The violet scheme is the default.
// The MAGI groups carry over the eighteen palettes of the MAGI System, with its names and grouping.
export interface Theme { key: string; label: string; note: string; swatch: [string, string, string]; group?: 'SYNCHRONIA' | 'MAGI' | 'MAGI-CHARACTER' | 'MAGI-UNIT'; tone?: 'light' | 'dark' }
export const THEMES: Theme[] = [
  { key: 'violet', label: 'Violet (default)', note: 'The SYNCHRONIA scheme', swatch: ['#080808', '#8a3ffc', '#b98aff'] },
  { key: 'violet-green', label: 'Violet and neon green', note: 'Dark · neon accents', swatch: ['#0a0812', '#6d2fd6', '#a6ff5c'] },
  { key: 'crimson-orange', label: 'Crimson and orange', note: 'Dark · neon accents', swatch: ['#0d0606', '#c4161c', '#ff9a4d'] },
  { key: 'orange-white', label: 'Orange and white', note: 'Dark · neon accents', swatch: ['#0d0805', '#c2410c', '#ffd2b0'] },
  { key: 'blue-white', label: 'Blue and white', note: 'Dark · neon accents', swatch: ['#070b12', '#2563c9', '#a9d4ff'] },
  { key: 'black-silver', label: 'Black and silver', note: 'Dark · neon accents', swatch: ['#040404', '#4b5563', '#d4d8de'] },
  { key: 'pink-green', label: 'Pink and green', note: 'Dark · neon accents', swatch: ['#0e0609', '#c2337a', '#6fe06f'] },
  { key: 'steel-grey', label: 'Steel grey', note: 'Dark · neon accents', swatch: ['#07090c', '#4f6d8a', '#c7d6e6'] },
  { key: 'light', label: 'Light', note: 'Light surfaces, violet accent', swatch: ['#ffffff', '#6d28d9', '#efedf6'], tone: 'light' },
  { key: 'sepia', label: 'Sepia', note: 'Warm paper tones for long reading', swatch: ['#fbf6ea', '#6b3fa0', '#efe5cf'], tone: 'light' },
  { key: 'magi', label: 'Default MAGI', note: 'The MAGI System default · green phosphor', group: 'MAGI', swatch: ['#05070a', '#33ff99', '#ff8a3d'], tone: 'dark' },
  { key: 'magi-mari', label: 'Mari Illustrious Makinami', note: 'Neon pink and lime', group: 'MAGI-CHARACTER', swatch: ['#0a0508', '#c6ff1a', '#ff2fb0'], tone: 'dark' },
  { key: 'magi-asuka', label: 'Asuka Langley Soryu', note: 'Flame red and gold', group: 'MAGI-CHARACTER', swatch: ['#0a0604', '#ffcc33', '#ff2b2b'], tone: 'dark' },
  { key: 'magi-rei', label: 'Rei Ayanami', note: 'Pale blue · light', group: 'MAGI-CHARACTER', swatch: ['#eef3f7', '#1f3a5f', '#3fa9d6'], tone: 'light' },
  { key: 'magi-shinji', label: 'Shinji Ikari', note: 'Cobalt and teal', group: 'MAGI-CHARACTER', swatch: ['#060a10', '#3d6fd6', '#3dbfa8'], tone: 'dark' },
  { key: 'magi-toji', label: 'Toji Suzuhara', note: 'Field green', group: 'MAGI-CHARACTER', swatch: ['#080a08', '#3f9a4a', '#8a9a3f'], tone: 'dark' },
  { key: 'magi-kaworu', label: 'Kaworu Nagisa', note: 'Moon silver and rose', group: 'MAGI-CHARACTER', swatch: ['#0a0a0c', '#d7d9e1', '#ff8a96'], tone: 'dark' },
  { key: 'magi-gendo', label: 'Gendo Ikari', note: 'Command amber', group: 'MAGI-CHARACTER', swatch: ['#0a0705', '#ff8c2e', '#e0313f'], tone: 'dark' },
  { key: 'magi-misato', label: 'Misato Katsuragi', note: 'Night violet', group: 'MAGI-CHARACTER', swatch: ['#0a0810', '#a97fff', '#8fb84f'], tone: 'dark' },
  { key: 'magi-ritsuko', label: 'Ritsuko Akagi', note: 'Laboratory gold', group: 'MAGI-CHARACTER', swatch: ['#0a0a08', '#f0d55e', '#f4f0e4'], tone: 'dark' },
  { key: 'magi-eva00', label: 'Evangelion Unit-00', note: 'Prototype orange', group: 'MAGI-UNIT', swatch: ['#0a0a0a', '#ff9a3e', '#fafafa'], tone: 'dark' },
  { key: 'magi-eva01', label: 'Evangelion Unit-01', note: 'Purple and neon green', group: 'MAGI-UNIT', swatch: ['#08060c', '#8f5fe6', '#5fff7e'], tone: 'dark' },
  { key: 'magi-eva02', label: 'Evangelion Unit-02', note: 'Battle red', group: 'MAGI-UNIT', swatch: ['#0a0604', '#ff4040', '#ff9a2e'], tone: 'dark' },
  { key: 'magi-eva03', label: 'Evangelion Unit-03', note: 'Midnight blue', group: 'MAGI-UNIT', swatch: ['#05070c', '#4a7fe6', '#d0d6dc'], tone: 'dark' },
  { key: 'magi-eva04', label: 'Evangelion Unit-04', note: 'Silver · light', group: 'MAGI-UNIT', swatch: ['#eef0f2', '#3f4750', '#5a6672'], tone: 'light' },
  { key: 'magi-mark06', label: 'Evangelion Mark.06', note: 'Ice cyan', group: 'MAGI-UNIT', swatch: ['#050a12', '#5fe6fa', '#ffffff'], tone: 'dark' },
  { key: 'magi-eva08', label: 'Evangelion Unit-08', note: 'Magenta and lime', group: 'MAGI-UNIT', swatch: ['#0c060a', '#ff7fd0', '#f040f0'], tone: 'dark' },
  { key: 'magi-eva13', label: 'Evangelion Unit-13', note: 'Twin violet', group: 'MAGI-UNIT', swatch: ['#08070a', '#a566ff', '#5fff9e'], tone: 'dark' },
];
const KEY = 'synchronia-theme';
/** Apply a theme to the page (and remember it locally so the next start shows it before the data service answers). */
export function applyTheme(theme: string | undefined) {
  const t = THEMES.some((x) => x.key === theme) ? theme! : 'violet';
  const root = document.documentElement;
  if (t === 'violet') delete root.dataset.theme; else root.dataset.theme = t;
  // Light-surface themes share the light adjustments (command deck, calendar, timer).
  if (THEMES.find((x) => x.key === t)?.tone === 'light') root.dataset.tone = 'light'; else delete root.dataset.tone;
  try { localStorage.setItem(KEY, t); } catch { /* storage unavailable: the saved preference still applies */ }
}
export function applyRememberedTheme() { try { applyTheme(localStorage.getItem(KEY) || 'violet'); } catch { /* ignore */ } }
