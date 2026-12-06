// Capture: a screenshot of an area chosen by dragging, copied to the clipboard as a picture, so it pastes in
// SYNCHRONIA (a moodboard, a text box that takes pictures) or in any other app (Word, chat, e-mail).
// The screen is photographed first, then shown full-size in a borderless window over it; the person drags out the
// area there (Enter takes the whole screen, Esc cancels). If the screen cannot be photographed (no permission), the
// SYNCHRONIA window itself is used instead.
import { app, BrowserWindow, ClipboardItem, clipboard, desktopCapturer, globalShortcut, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let busy = false;

/** A photograph of the screen under the pointer (or of the window when that is not allowed). */
async function shoot(win) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { width, height } = display.bounds; const sf = display.scaleFactor || 1;
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * sf), height: Math.round(height * sf) } });
    const src = sources.find((s) => s.display_id === String(display.id)) || (sources.length === 1 ? sources[0] : null);
    if (src && !src.thumbnail.isEmpty()) return { image: src.thumbnail, bounds: display.bounds, whole: 'screen' };
  } catch { /* not allowed or not supported: the window below */ }
  if (!win || win.isDestroyed()) return null;
  const image = await win.webContents.capturePage();
  return image.isEmpty() ? null : { image, bounds: win.getContentBounds(), whole: 'window' };
}

/** Lets the person drag out an area over the photograph; resolves with the area (in screen points) or null. */
function choose(shot) {
  return new Promise((resolve) => {
    const b = shot.bounds;
    const pick = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, enableLargerThanScreen: true, show: false, backgroundColor: '#000000',
      title: 'Capture', webPreferences: { preload: path.join(here, 'snip-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: false },
    });
    pick.setAlwaysOnTop(true, 'screen-saver');
    let done = false;
    const finish = (r) => { if (done) return; done = true; ipcMain.removeHandler('snip:image'); ipcMain.removeAllListeners('snip:done'); if (!pick.isDestroyed()) pick.close(); resolve(r); };
    ipcMain.handle('snip:image', (e) => (e.sender === pick.webContents ? { src: shot.image.toDataURL(), whole: shot.whole } : null));
    ipcMain.on('snip:done', (e, r) => {
      if (e.sender !== pick.webContents) return;
      const ok = r && [r.x, r.y, r.w, r.h].every((v) => Number.isFinite(v)) && r.w >= 2 && r.h >= 2;
      finish(ok ? { x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(r.w, b.width), h: Math.min(r.h, b.height) } : null);
    });
    pick.on('closed', () => finish(null));
    pick.once('ready-to-show', () => { pick.setBounds(b); pick.show(); pick.focus(); });
    void pick.loadFile(path.join(here, 'snip.html'));
  });
}

/** Photograph, choose, crop at full resolution, copy. Resolves with what happened (for the message in the window). */
export async function capture(win) {
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  // Give focus back only to the app that had it: from the Capture button that is SYNCHRONIA; from the shortcut
  // pressed in Word or a browser it is that app, where the picture is about to be pasted.
  const hadFocus = !!win && !win.isDestroyed() && win.isFocused();
  const back = () => { if (hadFocus && !win.isDestroyed()) win.focus(); };
  try {
    const shot = await shoot(win);
    if (!shot) return { ok: false, reason: 'unavailable' };
    const area = await choose(shot);
    if (!area) { back(); return { ok: false, reason: 'cancelled' }; }
    const size = shot.image.getSize(); const k = size.width / shot.bounds.width;
    const rect = { x: Math.round(area.x * k), y: Math.round(area.y * k), width: Math.round(area.w * k), height: Math.round(area.h * k) };
    rect.width = Math.max(1, Math.min(rect.width, size.width - rect.x)); rect.height = Math.max(1, Math.min(rect.height, size.height - rect.y));
    const cut = shot.image.crop(rect);
    // A PNG on the clipboard: pictures paste at full quality in SYNCHRONIA and in other apps.
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([cut.toPNG()], { type: 'image/png' }) })]);
    back();
    return { ok: true, width: rect.width, height: rect.height, whole: shot.whole };
  } finally { busy = false; }
}

/** The Capture button (from the window), and Ctrl+Shift+Alt+S from anywhere, even while another app is in front. */
export function registerCapture(getWin) {
  ipcMain.handle('synchronia:capture', () => capture(getWin()));
  void app.whenReady().then(() => {
    try {
      globalShortcut.register('CommandOrControl+Shift+Alt+S', () => {
        void capture(getWin()).then((r) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('synchronia:captured', r); });
      });
    } catch { /* taken by another app: the button still works */ }
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
