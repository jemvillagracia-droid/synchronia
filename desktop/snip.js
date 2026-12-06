// The area picker: drag a rectangle over the screen photograph; release copies it (see snip.mjs).
(async () => {
  const shot = document.getElementById('shot'); const box = document.getElementById('box'); const size = document.getElementById('size'); const hint = document.getElementById('hint');
  const got = await window.snip.image();
  if (!got) { window.snip.done(null); return; }
  shot.src = got.src;
  if (got.whole === 'window') hint.innerHTML = 'Drag to choose an area of the SYNCHRONIA window to copy · <b>Enter</b> whole window · <b>Esc</b> cancel';
  let a = null; let r = null;
  const k = () => shot.naturalWidth / innerWidth || 1;
  const draw = () => {
    box.classList.toggle('on', !!r);
    if (!r) return;
    Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    size.textContent = `${Math.round(r.w * k())} × ${Math.round(r.h * k())}`;
    size.style.top = r.y < 30 ? `${r.h + 6}px` : '-26px';
  };
  addEventListener('pointerdown', (e) => {
    if (e.button === 2) { window.snip.done(null); return; }
    if (e.button !== 0) return;
    document.body.setPointerCapture?.(e.pointerId);
    a = { x: e.clientX, y: e.clientY }; r = { x: a.x, y: a.y, w: 0, h: 0 }; document.body.classList.add('drag'); hint.style.display = 'none'; draw();
  });
  addEventListener('pointermove', (e) => {
    if (!a) return;
    const x = Math.max(0, Math.min(innerWidth, e.clientX)); const y = Math.max(0, Math.min(innerHeight, e.clientY));
    r = { x: Math.min(a.x, x), y: Math.min(a.y, y), w: Math.abs(x - a.x), h: Math.abs(y - a.y) }; draw();
  });
  addEventListener('pointerup', () => {
    if (!a) return; a = null;
    if (r && r.w >= 4 && r.h >= 4) window.snip.done(r);
    else { r = null; draw(); document.body.classList.remove('drag'); hint.style.display = ''; }
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.snip.done(null);
    else if (e.key === 'Enter') window.snip.done({ x: 0, y: 0, w: 1e6, h: 1e6 }); // the whole photograph (clamped to the screen)
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
})();
