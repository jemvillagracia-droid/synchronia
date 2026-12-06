// Renders the alarm music from scripts/alarm/score.ts in Chromium's audio engine and saves lossless FLAC files to
// web/public/sounds. The battle march is written with its exact loop length, so it repeats without a gap.
//   node scripts/alarm/render.cjs                 (all sounds; needs Playwright's Chromium and ffmpeg)
//   node scripts/alarm/render.cjs focus-loop      (only the named ones; the timpani differ slightly on each render)
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..', '..'); const OUT = path.join(ROOT, 'web', 'public', 'sounds');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alarm-'));
  execFileSync(path.join(ROOT, 'node_modules', '.bin', 'esbuild'), [path.join(__dirname, 'score.ts'), '--bundle', '--format=iife', '--global-name=Score', `--outfile=${tmp}/score.js`]);
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<html></html>'); await p.addScriptTag({ path: `${tmp}/score.js` });
  const only = process.argv.slice(2);
  const files = await p.evaluate(async (only) => {
    const pcm = (buf) => { const L = buf.getChannelData(0), R = buf.getChannelData(1); const out = new Int16Array(buf.length * 2); for (let i = 0; i < buf.length; i++) { out[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; out[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; } return Array.from(new Uint8Array(out.buffer)); };
    const all = { 'battle-loop': Score.renderBattleLoop, warning: Score.renderWarning, restored: Score.renderRestored, engage: Score.renderEngage, 'focus-loop': Score.renderFocusLoop };
    const out = {};
    for (const [name, render] of Object.entries(all)) if (!only.length || only.includes(name)) out[name] = pcm(await render());
    return out;
  }, only);
  await b.close();
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    const raw = `${tmp}/${name}.raw`; fs.writeFileSync(raw, Buffer.from(bytes));
    // The alarm sounds are short and kept lossless. The 71-second countdown music is Opus (a quarter of the size);
    // Chromium decodes it to exactly the original length and alignment, so it still loops without a gap.
    const file = name === 'focus-loop' ? `${name}.opus` : `${name}.flac`;
    const codec = name === 'focus-loop' ? ['-c:a', 'libopus', '-b:a', '160k'] : ['-c:a', 'flac', '-compression_level', '12'];
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', raw, ...codec, path.join(OUT, file)]);
    console.log(`${file}  ${(fs.statSync(path.join(OUT, file)).size / 1024).toFixed(0)} KB  ${bytes.length / 4} samples`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
