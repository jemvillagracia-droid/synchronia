import { useMemo, useState } from 'react';
import { Overlay } from './Overlay';
import { Icon } from './Icon';

/** Every keyboard shortcut, from the simplest single keys to the moodboard's power keys. */
export const SHORTCUTS: { level: string; title: string; note?: string; keys: [string, string][] }[] = [
  { level: '1', title: 'Basics', note: 'Single keys, anywhere outside a text field.', keys: [
    ['?  or  F1', 'Keyboard shortcuts (this list)'],
    ['/  or  Ctrl K', 'Global search'],
    ['C', 'Gestalt Insight: jot down an idea, task or accomplishment'],
    ['Ctrl+Shift+S', 'Capture: drag over the screen to copy a screenshot'],
    ['Ctrl+Shift+Alt+S', 'Capture from anywhere, even with another app in front'],
    ['Esc', 'Close the dialog or menu'],
  ] },
  { level: '2', title: 'Go to', note: 'Press G, then a letter, or Alt with the number shown in the sidebar.', keys: [
    ['G  N', 'Central Nexus'], ['G  C', 'Academic Calendar'], ['G  T', 'System Timer'], ['G  M', 'Idea Moodboard'],
    ['G  R', 'Research Development'], ['G  E', 'Extension and Engagement'], ['G  P', 'Professional Portfolio'], ['G  K', 'DBM-CHED Joint Circular (JC) No. 03, s. 2022'],
    ['G  V', 'Curriculum Vitae Studio'], ['G  I', 'Reports and Analytics'], ['G  L', 'Knowledge and References'], ['G  S', 'Settings'], ['G  H', 'System Check'],
    ['Alt 0 … Alt 9', 'The sidebar entry with that number (00–09)'],
  ] },
  { level: '3', title: 'Window and navigation', keys: [
    ['Alt ←  /  Alt →', 'Back, forward'],
    ['Ctrl \\', 'Show or hide the sidebar'],
    ['Ctrl .', 'Context panel: pending tasks and recent changes'],
    ['Ctrl +  /  Ctrl −  /  Ctrl 0', 'Zoom in, out, back to the automatic size'],
    ['F11', 'Full screen window'],
    ['Right-click', 'Cut, copy, paste and spelling in any text field'],
  ] },
  { level: '4', title: 'Editing', keys: [
    ['Ctrl C  /  X  /  V', 'Copy, cut, paste (text and pictures)'],
    ['Ctrl A', 'Select all'],
    ['Ctrl Z  /  Ctrl Y', 'Undo, redo'],
    ['Ctrl B  /  I  /  U', 'Bold, italic, underline'],
    ['Ctrl S', 'Save the syllabus now (and the moodboard)'],
    ['Ctrl Enter', 'Save the open dialog'],
  ] },
  { level: '5', title: 'Page tools', keys: [
    ['Space', 'System Timer: start or pause'],
    ['F', 'System Timer: full screen'],
    ['R', 'System Timer: reset'],
    ['M', 'System Timer: music on or off'],
  ] },
  { level: '6', title: 'Idea Moodboard', note: 'On a board, outside a card’s text.', keys: [
    ['N  T  H  K', 'Add a note, text, heading, to-do list'],
    ['L  P  U  B', 'Add a link, picture, column, board link'],
    ['W  A  D', 'Add a colour swatch, line, sketch'],
    ['E  I  M', 'Add a table, a picture with a title (figure), a comment'],
    ['Q  X  J  V', 'Add a quote, code, date, timeline'],
    ['Y  R  S  O  Z', 'Add a number, rating, shape, sticker, section'],
    ['Shift N  K  L  H', 'Add a callout, progress bar, reference, divider'],
    ['Shift E  U  W', 'Add a 2 × 2 matrix, pros and cons, palette'],
    ['Arrows, Shift arrows (in a table)', 'Move between cells; choose a range'],
    ['Type  /  Enter  /  F2 (in a table)', 'Write in the cell; Enter again saves and goes down'],
    ['Tab  (in a table)', 'Next cell; past the end adds a row (up to 10,000)'],
    ['Ctrl Home  /  Ctrl End (in a table)', 'First or last cell'],
    ['Ctrl C  /  V (in a table)', 'Copy cells; paste cells from a spreadsheet (the table grows)'],
    ['Double-click a picture', 'See it at full quality'],
    ['Shift while sizing a picture', 'Change its shape (it keeps its shape otherwise)'],
    ['Alt ↑  /  Alt ↓ (in a to-do list)', 'Move the task up or down'],
    ['Drag the ● beside a card', 'Join it to another card with a line'],
    ['Double-click', 'Add a note there'],
    ['Right-click  /  Shift F10', 'Everything you can add here, or do with a card'],
    ['Enter', 'Edit the chosen card (or open a board link, or draw)'],
    ['Esc', 'Leave the card’s text, then clear the selection'],
    ['Tab  /  Shift Tab', 'Choose the next or previous card'],
    ['Shift-click  /  Ctrl A', 'Choose several cards, or all of them'],
    ['Arrows  (Shift: further)', 'Move the chosen cards; in a column, ↑ ↓ change the order'],
    ['Delete', 'Remove the chosen cards (Undo, or Recently removed)'],
    ['Ctrl C  X  V  D', 'Copy, cut, paste, duplicate cards (between boards too)'],
    ['] [', 'Bring to front, send to back'],
    ['F  /  1  /  +  −', 'Fit all cards, actual size, zoom'],
    ['Ctrl scroll', 'Zoom where the pointer is'],
    ['Drag the ◆ in a line', 'Bend the line (double-click it to straighten)'],
    ['Ctrl Z (drawing)', 'Undo the last sketch stroke'],
  ] },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return SHORTCUTS.map((g) => ({ ...g, keys: t ? g.keys.filter(([k, d]) => `${k} ${d} ${g.title}`.toLowerCase().includes(t)) : g.keys })).filter((g) => g.keys.length);
  }, [q]);
  return (
    <Overlay onClose={onClose} label="Keyboard shortcuts">
      <div className="modal sc-modal">
        <div className="modal-head"><h2>Keyboard shortcuts</h2><button className="icon-btn sm" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body stack" style={{ gap: 'var(--s-3)' }}>
          <input className="input" data-autofocus placeholder="Find a shortcut… (for example: paste, timer, column)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a shortcut" />
          {groups.length === 0 && <div className="empty">No shortcut matches “{q}”.</div>}
          <div className="sc-grid">
            {groups.map((g) => (
              <section key={g.title} className="sc-group" aria-label={g.title}>
                <h3><span className="sc-lv num">{g.level}</span>{g.title}</h3>
                {g.note && <p className="faint">{g.note}</p>}
                <dl>{g.keys.map(([k, d]) => <div key={k + d}><dt>{k.split(/\s{2,}/).map((p, i) => (p === 'or' || p === '/' ? <span key={i} className="faint">{p}</span> : <kbd key={i} className="kbd">{p}</kbd>))}</dt><dd>{d}</dd></div>)}</dl>
              </section>
            ))}
          </div>
        </div>
      </div>
    </Overlay>
  );
}
