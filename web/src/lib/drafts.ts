// Drafts: what is typed into a form is copied to SYNCHRONIA's database as you type (written to disk at once), so a
// crash, a forced quit or a power cut never takes unsaved text with it. A draft is removed when the form is saved, when
// you discard it, or when you undo every change. Passwords and other secret fields are never put in a draft.
import { useEffect, useRef } from 'react';

export interface Draft<T = Record<string, any>> {
  key: string;
  /** What the form is, for the recovery message: “Training”, “Gestalt Insight”. */
  label: string;
  /** When the draft was last written (ISO). */
  at: string;
  data: T;
  /** For record forms: which record (id null for a new one). */
  type?: string | null;
  id?: number | null;
}
type DraftIn<T> = { label: string; data: T; type?: string | null; id?: number | null };

const url = (key: string) => `/api/drafts/${encodeURIComponent(key)}`;
const HEADERS = { 'Content-Type': 'application/json', 'X-Synchronia': '1' };

// Writes to one draft go one after another, so a save still on its way can never bring back a draft just cleared.
const queue = new Map<string, Promise<void>>();
const inOrder = (key: string, send: () => Promise<unknown>) => {
  const next = (queue.get(key) || Promise.resolve()).then(send).then(() => undefined, () => undefined);
  queue.set(key, next); void next.then(() => { if (queue.get(key) === next) queue.delete(key); });
  return next;
};

/** keepalive lets the last write finish even while the window is closing. */
export function saveDraft<T>(key: string, d: DraftIn<T>, keepalive = false) {
  const send = () => fetch(url(key), { method: 'PUT', credentials: 'same-origin', headers: HEADERS, body: JSON.stringify(d), keepalive });
  return keepalive ? send().then(() => undefined, () => undefined) : inOrder(key, send);
}

export async function readDraft<T = Record<string, any>>(key: string): Promise<Draft<T> | null> {
  try { const r = await fetch(url(key), { credentials: 'same-origin', headers: HEADERS }); return r.ok ? ((await r.json()) as Draft<T> | null) : null; } catch { return null; }
}

export function clearDraft(key: string) {
  return inOrder(key, () => fetch(url(key), { method: 'DELETE', credentials: 'same-origin', headers: HEADERS }));
}

/** Every draft still waiting, newest first (without their contents). */
export async function listDrafts(): Promise<Omit<Draft, 'data'>[]> {
  try { const r = await fetch('/api/drafts', { credentials: 'same-origin', headers: HEADERS }); return r.ok ? await r.json() : []; } catch { return []; }
}

/** Keep a draft of a form while it has unsaved changes. When the changes are undone (dirty goes from true to false),
 *  the draft goes too; a draft found on opening is left alone until the person restores or discards it. */
export function useDraft<T>(key: string, dirty: boolean, build: () => DraftIn<T>, deps: unknown[]) {
  const was = useRef(false);
  const latest = useRef(build); latest.current = build;
  useEffect(() => {
    if (dirty) { was.current = true; const t = window.setTimeout(() => { void saveDraft(key, latest.current()); }, 400); return () => window.clearTimeout(t); }
    if (was.current) { was.current = false; void clearDraft(key); }
    return undefined;
  }, [key, dirty, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  // Write at once if the window is closing, so the last keystrokes are kept too.
  useEffect(() => {
    const flush = () => { if (dirty) void saveDraft(key, latest.current(), true); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [key, dirty]);
}

export const draftAge = (at: string) => {
  const m = Math.round((Date.now() - Date.parse(at)) / 60000);
  return m < 1 ? 'moments ago' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(at).toLocaleDateString();
};
