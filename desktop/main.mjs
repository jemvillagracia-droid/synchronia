// SYNCHRONIA desktop shell (Electron).
// Starts the local data service on the loopback interface with a fresh access key, then opens the app window.
import { app, BrowserWindow, Menu, Notification, clipboard, dialog, ipcMain, session, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPdfRenderer } from './pdf.mjs';
import { registerCapture } from './snip.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;
const DEV_URL = process.env.SYNCHRONIA_DEV_URL; // Vite dev server during development

app.setName('SYNCHRONIA');
app.setAppUserModelId('app.synchronia.desktop');

// Portable copy (the ZIP): a "portable.txt" beside SYNCHRONIA.exe keeps everything (records, backups, settings and
// window state) in a "SYNCHRONIA Data" folder next to the program instead of %APPDATA%, so the folder can be carried
// on a USB drive. The installer never ships that file. Set before anything reads userData (including the
// single-instance lock, which lives there).
const exeDir = path.dirname(process.execPath);
const PORTABLE = app.isPackaged && fs.existsSync(path.join(exeDir, 'portable.txt'));
if (PORTABLE) app.setPath('userData', path.join(exeDir, 'SYNCHRONIA Data'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const dataDir = process.env.SYNCHRONIA_DATA_DIR || path.join(app.getPath('userData'), 'data');
  process.env.SYNCHRONIA_DATA_DIR = dataDir; // must be set before the server modules load
  fs.mkdirSync(dataDir, { recursive: true });

  let win = null;
  let service = null;
  let pdfRenderer = null;
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');

  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
  const saveState = () => {
    if (!win || win.isDestroyed()) return;
    try { fs.writeFileSync(stateFile, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* non-fatal */ }
  };

  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  // ── Native capabilities exposed to the window (see preload.cjs) ──
  ipcMain.handle('synchronia:pick-file', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose supporting evidence',
      properties: ['openFile'],
      filters: [
        { name: 'Documents and images', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'webp', 'txt'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('synchronia:pick-folder', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose a folder for copies of your backups (e.g. in Google Drive or OneDrive)',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  // Evidence and file references open documents with their usual app. Programs and scripts are never launched from
  // here, even if a reference points at one.
  const NEVER_OPEN = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|pif|lnk|url|hta|cpl|jar|reg|application|appref-ms|scf|inf|sys|dll|ocx)$/i;
  ipcMain.handle('synchronia:open-path', async (_e, p) => {
    if (typeof p !== 'string' || !path.isAbsolute(p)) return 'Not a valid file location';
    if (p.startsWith('\\\\')) return 'Network locations are not opened directly. Map the shared folder to a drive letter, then link the file from there.';
    if (!fs.existsSync(p)) return 'The file is no longer at that location';
    let st;
    try { st = fs.statSync(p); } catch { return 'The file cannot be read'; }
    if (!st.isFile() && !st.isDirectory()) return 'Not a regular file';
    if (st.isFile() && NEVER_OPEN.test(p)) return 'For your safety, SYNCHRONIA does not open programs or scripts. Use Show in folder instead.';
    return shell.openPath(p); // '' on success, otherwise an error message
  });
  ipcMain.handle('synchronia:open-external', async (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) await shell.openExternal(url);
  });
  ipcMain.handle('synchronia:show-data-folder', () => shell.openPath(dataDir));
  // Editing commands for toolbar buttons (Cut, Copy, Paste, Paste as plain text, Select all): the same native
  // actions as the keyboard shortcuts, so pictures and formatted text from the clipboard paste exactly as with Ctrl+V.
  const EDIT = new Set(['cut', 'copy', 'paste', 'pasteAndMatchStyle', 'selectAll', 'undo', 'redo', 'delete']);
  // System Timer alerts as Windows notifications (shown even when SYNCHRONIA is behind other windows).
  ipcMain.handle('synchronia:notify', (_e, title, body) => {
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: String(title).slice(0, 120), body: String(body).slice(0, 300), silent: false });
    n.on('click', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });
    n.show();
    return true;
  });
  ipcMain.handle('synchronia:edit', (e, action) => { if (EDIT.has(action)) e.sender[action](); });
  ipcMain.handle('synchronia:relaunch', () => { app.relaunch(); app.quit(); });
  ipcMain.handle('synchronia:show-item', (_e, p) => {
    if (typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p)) shell.showItemInFolder(p);
  });

  // Every download (CV exports, JSON export) goes through a native Save dialog that starts in Documents\SYNCHRONIA,
  // and the window is told where the file landed so it can offer Open / Show in folder.
  const FILTERS = {
    pdf: [{ name: 'PDF document', extensions: ['pdf'] }],
    docx: [{ name: 'Word document', extensions: ['docx'] }],
    json: [{ name: 'JSON data', extensions: ['json'] }],
    xlsx: [{ name: 'Excel workbook', extensions: ['xlsx'] }],
    zip: [{ name: 'ZIP archive', extensions: ['zip'] }],
    db: [{ name: 'SYNCHRONIA backup', extensions: ['db'] }],
  };
  function handleDownloads() {
    session.defaultSession.on('will-download', (_e, item) => {
      const name = item.getFilename();
      const ext = path.extname(name).slice(1).toLowerCase();
      const folder = path.join(app.getPath('documents'), 'SYNCHRONIA');
      try { fs.mkdirSync(folder, { recursive: true }); } catch { /* fall back to the dialog's default */ }
      // SYNCHRONIA_DOWNLOAD_DIR (automated tests only): save there without asking.
      const auto = process.env.SYNCHRONIA_DOWNLOAD_DIR;
      const target = auto ? path.join(auto, name) : dialog.showSaveDialogSync(win, {
        title: 'Save exported file', defaultPath: path.join(folder, name),
        filters: [...(FILTERS[ext] || []), { name: 'All files', extensions: ['*'] }],
      });
      if (!target) {
        item.cancel();
        win?.webContents.send('synchronia:download', { state: 'cancelled', name });
        return;
      }
      item.setSavePath(target);
      item.once('done', (_ev, state) => win?.webContents.send('synchronia:download', { state, name, path: target }));
    });
  }
  registerCapture(() => win);
  ipcMain.on('synchronia:info', (e) => { e.returnValue = { version: app.getVersion(), dataDir, platform: process.platform }; });

  async function createWindow() {
    // Development: the client comes from Vite (which proxies /api to port 4317); production: a random port.
    const token = DEV_URL ? process.env.SYNCHRONIA_ACCESS_TOKEN : crypto.randomBytes(32).toString('base64url');
    const { startServer } = await import('../server/src/server.js');
    pdfRenderer = createPdfRenderer();
    service = await startServer({ port: DEV_URL ? 4317 : 0, host: '127.0.0.1', accessToken: token, pdfRenderer });
    const origin = DEV_URL || `http://127.0.0.1:${service.port}`;

    const state = readState();
    win = new BrowserWindow({
      width: state.width || 1440,
      height: state.height || 920,
      x: state.x,
      y: state.y,
      minWidth: 900,
      minHeight: 600,
      show: false,
      title: 'SYNCHRONIA',
      backgroundColor: '#08080a',
      icon: path.join(here, 'icon.png'),
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0b0b0e', symbolColor: '#a7a3ad', height: 56 },
      webPreferences: {
        preload: path.join(here, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        // The System Timer must be able to sound its alarm when time runs out, without a click first.
        autoplayPolicy: 'no-user-gesture-required',
        devTools: isDev,
      },
    });
    if (state.maximized) win.maximize();

    // Keep the window on SYNCHRONIA; send any other link to the default browser.
    const sameOrigin = (url) => { try { return new URL(url).origin === new URL(origin).origin; } catch { return false; } };
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!sameOrigin(url)) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
    });

    // Window shortcuts. There is no menu bar, so these are handled here; editing keys (Ctrl+C/X/V/A/Z/Y) are Chromium's own.
    // UHD: the interface is laid out for about 1920×1080. On a bigger window at 100% Windows scaling (a 4K screen,
    // 2560×1440, ultrawide) it is enlarged in quarter steps up to 200%, so text and controls keep their size instead of
    // shrinking into a sea of space. Ctrl + / − / 0 adjust on top of that (Ctrl+0 goes back to the automatic size).
    let userZoom = 0;
    const autoScale = () => { const [w, h] = win.getContentSize(); return Math.min(2, Math.max(1, Math.floor(Math.min(w / 1920, h / 1080) * 4) / 4)); };
    const applyZoom = () => {
      if (!win || win.isDestroyed()) return;
      const f = autoScale(); const wc = win.webContents;
      wc.setZoomLevel(Math.log(f) / Math.log(1.2) + userZoom);
      try { win.setTitleBarOverlay({ height: Math.round(56 * wc.getZoomFactor()) }); } catch { /* not every platform has the overlay */ }
    };
    win.on('resize', applyZoom); win.webContents.on('did-finish-load', applyZoom);
    win.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      const ctrl = input.control || input.meta; const k = input.key;
      if (ctrl && !input.alt && (k === '=' || k === '+' || input.code === 'NumpadAdd')) { e.preventDefault(); userZoom = Math.min(userZoom + 0.5, 4); applyZoom(); }
      else if (ctrl && !input.alt && (k === '-' || k === '_' || input.code === 'NumpadSubtract')) { e.preventDefault(); userZoom = Math.max(userZoom - 0.5, -3); applyZoom(); }
      else if (ctrl && !input.alt && (k === '0' || input.code === 'Numpad0')) { e.preventDefault(); userZoom = 0; applyZoom(); }
      else if (k === 'F11' && !ctrl) { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    });
    // Right-click everywhere: editing in text boxes (with spelling suggestions), copying selected text, links and pictures.
    // Screens with their own right-click menu (the moodboard, checklist boxes) cancel the event, so this one stays away there.
    win.webContents.on('context-menu', (_e, p) => {
      const t = [];
      const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };
      if (p.isEditable && p.misspelledWord) {
        for (const w of p.dictionarySuggestions.slice(0, 5)) t.push({ label: w, click: () => win.webContents.replaceMisspelling(w) });
        if (!p.dictionarySuggestions.length) t.push({ label: 'No spelling suggestions', enabled: false });
        t.push({ label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
        sep();
      }
      if (p.linkURL && /^https?:\/\//i.test(p.linkURL) && !sameOrigin(p.linkURL)) {
        t.push({ label: 'Open link', click: () => shell.openExternal(p.linkURL) }, { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) });
        sep();
      }
      if (p.mediaType === 'image' && p.srcURL) { t.push({ label: 'Copy picture', click: () => win.webContents.copyImageAt(p.x, p.y) }); sep(); }
      if (p.isEditable) {
        const f = p.editFlags;
        t.push({ label: 'Undo', role: 'undo', enabled: f.canUndo }, { label: 'Redo', role: 'redo', enabled: f.canRedo }, { type: 'separator' },
          { label: 'Cut', role: 'cut', enabled: f.canCut }, { label: 'Copy', role: 'copy', enabled: f.canCopy },
          { label: 'Paste', role: 'paste', enabled: f.canPaste }, { label: 'Paste as plain text', role: 'pasteAndMatchStyle', enabled: f.canPaste },
          { type: 'separator' }, { label: 'Select all', role: 'selectAll', enabled: f.canSelectAll });
      } else if (p.selectionText && p.selectionText.trim()) {
        t.push({ label: 'Copy', role: 'copy' }, { label: 'Select all', role: 'selectAll' });
      }
      while (t.length && t[t.length - 1].type === 'separator') t.pop();
      if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
    });
    win.once('ready-to-show', () => win.show());
    // An editor with unsaved changes blocks closing; ask what to do instead of discarding silently.
    win.webContents.on('will-prevent-unload', (e) => {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning', buttons: ['Stay and save', 'Close anyway'], defaultId: 0, cancelId: 0,
        title: 'Unsaved changes', message: 'Some changes have not been saved yet.',
        detail: 'Stay to save them. If you close anyway, what you typed is kept as a draft on this computer and offered back the next time you open that form.',
      });
      if (choice === 1) e.preventDefault();
    });
    // Crash recovery. Saved work is already on disk (every save is written before it is confirmed), and forms keep a
    // draft of unsaved text, so when the window's page crashes or is killed it is simply loaded again and told to say
    // so. More than three crashes in a minute stop the loop and ask. A page that stops answering can be reloaded.
    const crashLog = path.join(dataDir, 'logs', 'crashes.log');
    const logCrash = (what) => { try { fs.mkdirSync(path.dirname(crashLog), { recursive: true }); fs.appendFileSync(crashLog, `${new Date().toISOString()} ${what}\n`); } catch { /* logging must never get in the way */ } };
    let crashes = []; let pendingRecovery = null;
    ipcMain.removeHandler('synchronia:take-recovery');
    ipcMain.handle('synchronia:take-recovery', () => { const r = pendingRecovery; pendingRecovery = null; return r; });
    win.webContents.on('render-process-gone', (_e, d) => {
      if (d.reason === 'clean-exit' || !win || win.isDestroyed()) return;
      logCrash(`window ${d.reason} (exit code ${d.exitCode})`);
      const now = Date.now(); crashes = crashes.filter((t) => now - t < 60000); crashes.push(now);
      if (crashes.length > 3) {
        const r = dialog.showMessageBoxSync(win, { type: 'error', buttons: ['Try again', 'Quit SYNCHRONIA'], defaultId: 0, cancelId: 1, title: 'SYNCHRONIA keeps stopping',
          message: 'The window stopped several times in a row.', detail: 'Everything you saved is safe. Try again, or quit and open SYNCHRONIA later. If it keeps happening, open System Check after restarting.' });
        if (r === 1) { app.quit(); return; }
      }
      // The count tells the page whether this is a repeat, so it can say the window is still crashing.
      pendingRecovery = { reason: d.reason, at: new Date().toISOString(), count: crashes.length };
      if (crashes.length > 3) crashes = [];
      setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 300);
    });
    win.webContents.on('unresponsive', () => {
      if (!win || win.isDestroyed()) return;
      const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Wait', 'Reload the window'], defaultId: 0, cancelId: 0, title: 'SYNCHRONIA is not responding',
        message: 'The window is not responding.', detail: 'Wait a little, or reload it. Everything you saved is safe, and unsaved text in forms is kept as a draft.' });
      if (r === 1 && win && !win.isDestroyed()) { logCrash('window not responding, reloaded'); win.webContents.forcefullyCrashRenderer(); }
    });
    win.on('close', saveState);
    win.on('closed', () => { win = null; app.quit(); }); // the hidden print window must not keep the app alive

    await win.loadURL(`${origin}/api/open?token=${encodeURIComponent(token)}&next=/`);
  }

  // Deny every permission (camera, microphone, location, notifications, clipboard read, …) in every session,
  // including the hidden PDF window. Only full screen (for the System Timer) and writing to the clipboard (the Copy
  // buttons: references with their italics, code, links) are allowed. Reading the clipboard stays denied; pasting
  // with Ctrl+V does not need a permission.
  const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write']);
  const allow = (ses) => {
    ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));
  };
  app.on('session-created', allow);
  app.whenReady().then(async () => {
    allow(session.defaultSession);
    if (!isDev) Menu.setApplicationMenu(null);
    handleDownloads();
    try {
      await createWindow();
    } catch (err) {
      dialog.showErrorBox('SYNCHRONIA could not start', String(err?.stack || err));
      app.quit();
    }
  });

  app.on('window-all-closed', () => app.quit());
  let cleaned = false;
  app.on('before-quit', (e) => {
    if (cleaned) return;
    e.preventDefault();
    cleaned = true;
    pdfRenderer?.dispose();
    Promise.resolve(service?.close()).catch(() => {}).finally(() => app.quit());
  });
}
