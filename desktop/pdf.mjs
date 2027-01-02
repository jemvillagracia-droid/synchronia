// Prints CV HTML to a text-based, tagged PDF with Electron's Chromium (offscreen, JavaScript disabled).
import { BrowserWindow } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createPdfRenderer() {
  let win = null;
  let queue = Promise.resolve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synchronia-print-'));

  const getWindow = () => {
    if (win && !win.isDestroyed()) return win;
    win = new BrowserWindow({
      show: false, width: 900, height: 1200,
      webPreferences: { partition: 'synchronia-print', javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: false, spellcheck: false },
    });
    // Isolated session: the print window only ever shows local CV HTML; block every network request.
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_d, cb) => cb({ cancel: true }));
    return win;
  };

  const renderOnce = async (html, { footerTemplate }) => {
    const w = getWindow();
    // Windows clean-up can delete the temporary folder while the app is open: make it again when it is missing.
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${crypto.randomUUID()}.html`);
    fs.writeFileSync(file, html);
    let onGone; let timer;
    // A crashed or frozen print window never answers, so stop waiting for it.
    const lost = new Promise((_, reject) => {
      onGone = (_e, d) => reject(new Error(`The print window closed (${d?.reason || 'unknown'})`));
      w.webContents.once('render-process-gone', onGone);
      timer = setTimeout(() => reject(new Error('The print window did not answer in time')), 60000);
    });
    const print = async () => {
      await w.loadFile(file);
      return w.webContents.printToPDF({
        preferCSSPageSize: true,
        printBackground: true,
        generateTaggedPDF: true,
        displayHeaderFooter: !!footerTemplate,
        headerTemplate: '<span></span>',
        footerTemplate: footerTemplate || '<span></span>',
      });
    };
    try {
      return await Promise.race([print(), lost]);
    } finally {
      clearTimeout(timer);
      if (!w.isDestroyed()) w.webContents.removeListener('render-process-gone', onGone);
      fs.rm(file, { force: true }, () => {});
    }
  };

  // When printing fails, try again with a fresh print window before reporting a problem.
  const render = async (html, opts) => {
    try { return await renderOnce(html, opts); } catch (err) {
      console.error('PDF printing failed; trying again with a new print window:', err.message);
      if (win && !win.isDestroyed()) win.destroy();
      win = null;
      return renderOnce(html, opts);
    }
  };

  // Serialize print jobs; one failure must not block the next.
  const renderer = (html, opts = {}) => {
    const job = queue.then(() => render(html, opts));
    queue = job.catch(() => {});
    return job;
  };
  renderer.dispose = () => { if (win && !win.isDestroyed()) win.destroy(); fs.rmSync(dir, { recursive: true, force: true }); };
  return renderer;
}
