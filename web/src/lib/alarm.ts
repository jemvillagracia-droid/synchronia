// Plays the System Timer's sounds, all original (scripts/alarm/score.ts): the battle march "Operation Sortie" for
// time-up, a short warning call, a "systems restored" cue, and "Standby", the calmer music under a running countdown.
const BASE = `${import.meta.env.BASE_URL}sounds/`;
const FILES = { loop: 'battle-loop.flac', warning: 'warning.flac', restored: 'restored.flac', engage: 'engage.flac', music: 'focus-loop.opus' } as const;
type Cue = keyof typeof FILES;

let ctx: AudioContext | null = null;
const buffers: Partial<Record<Cue, Promise<AudioBuffer>>> = {};
let playing: { src: AudioBufferSourceNode; gain: GainNode; stopTimer: number } | null = null;
const listeners = new Set<(on: boolean) => void>();
const emit = () => listeners.forEach((f) => f(!!playing));

function audio() {
  ctx ||= new AudioContext({ latencyHint: 'playback' });
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}
/** Waits until the audio engine is actually running (a suspended engine plays silently). */
async function running() {
  const a = audio();
  if (a.state !== 'running') { try { await Promise.race([a.resume(), new Promise((r) => setTimeout(r, 800))]); } catch { /* reported below */ } }
  return a.state === 'running' ? a : null;
}
/** Unlocks audio on the first click or key press, so a later alarm can always sound. */
function unlockOnce() {
  const go = () => { void running(); window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); };
  window.addEventListener('pointerdown', go, true); window.addEventListener('keydown', go, true);
}
function load(cue: Cue) {
  return (buffers[cue] ||= fetch(BASE + FILES[cue]).then((r) => { if (!r.ok) throw new Error(`Sound ${FILES[cue]} missing`); return r.arrayBuffer(); })
    .then((b) => audio().decodeAudioData(b))
    .catch((e) => { delete buffers[cue]; throw e; }));
}
/** Perceptual volume: 0–100 → gain (quieter steps at the low end). */
const gainOf = (v: number) => Math.max(0.0001, (Math.max(0, Math.min(100, v)) / 100) ** 2);

export const onAlarmChange = (f: (on: boolean) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const alarmPlaying = () => !!playing;

/** Decodes the sounds ahead of time (when the browser is idle) so an alarm starts instantly. */
export function prepareAlarm() {
  unlockOnce();
  const go = () => { for (const c of Object.keys(FILES) as Cue[]) void load(c).catch(() => {}); };
  const w = window as Window & { requestIdleCallback?: (f: () => void) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(go); else window.setTimeout(go, 1500);
}

/** The battle march, looping seamlessly until stopAlarm() — or `maxSeconds`, as a safety stop. */
export async function playBattleLoop(volume = 70, maxSeconds = 300) {
  stopAlarm(0.05);
  try {
    const a = await running(); if (!a) return false; const buf = await load('loop');
    const src = a.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = 0; src.loopEnd = buf.duration;
    const gain = a.createGain(); const t = a.currentTime;
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(gainOf(volume), t + 0.05);
    src.connect(gain); gain.connect(a.destination); src.start(t);
    playing = { src, gain, stopTimer: window.setTimeout(() => stopAlarm(), maxSeconds * 1000) };
    emit();
    return true;
  } catch { return false; }
}

/** Fades the march out. */
export function stopAlarm(fade = 0.6) {
  if (!playing || !ctx) return;
  const { src, gain, stopTimer } = playing; playing = null; window.clearTimeout(stopTimer);
  const t = ctx.currentTime; const f = Math.max(0.02, fade);
  gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t); gain.gain.exponentialRampToValueAtTime(0.0001, t + f);
  try { src.stop(t + f + 0.02); } catch { /* already stopped */ }
  emit();
}

export async function playCue(cue: 'warning' | 'restored' | 'engage', volume = 70) {
  try {
    const a = await running(); if (!a) return false; const buf = await load(cue);
    const src = a.createBufferSource(); src.buffer = buf; const g = a.createGain(); g.gain.value = gainOf(volume);
    src.connect(g); g.connect(a.destination); src.start();
    return true;
  } catch { return false; }
}

// ── Music while the timer runs: "Standby", on its own channel so the warning calls and the time-up march still sound
// over it. It is a different, calmer piece than the march on purpose, so time-up stands out. Pausing keeps the place
// in the music and starting again carries on from there; a new countdown starts it from the beginning.
let music: { src: AudioBufferSourceNode; gain: GainNode; startedAt: number; from: number; length: number } | null = null;
let musicWanted = false;
let musicPlace = 0; // seconds into the piece where it was left off
const musicListeners = new Set<(on: boolean) => void>();
const musicEmit = () => musicListeners.forEach((f) => f(!!music));
export const onMusicChange = (f: (on: boolean) => void) => { musicListeners.add(f); return () => { musicListeners.delete(f); }; };
export const musicPlaying = () => !!music;
/** The music's level: the piece is mixed well below the march already, so it follows the volume setting directly. */
const musicGain = (volume: number) => gainOf(volume);

/** Starts the music (fading in), from where it was left off. Resolves false if this computer cannot play sound now. */
export async function playMusic(volume = 70) {
  musicWanted = true;
  if (music) { setMusicVolume(volume); return true; }
  try {
    const a = await running(); if (!a) return false; const buf = await load('music');
    if (!musicWanted || music) return !!music; // turned off (or started) while loading
    const src = a.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = 0; src.loopEnd = buf.duration;
    const gain = a.createGain(); const t = a.currentTime; const from = musicPlace % buf.duration;
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(musicGain(volume), t + 1.5);
    src.connect(gain); gain.connect(a.destination); src.start(t, from);
    music = { src, gain, startedAt: t, from, length: buf.duration }; musicEmit();
    return true;
  } catch { return false; }
}
export function setMusicVolume(volume: number) {
  if (!music || !ctx) return; const t = ctx.currentTime;
  music.gain.gain.cancelScheduledValues(t); music.gain.gain.setTargetAtTime(musicGain(volume), t, 0.15);
}
/** Fades the music out. `keepPlace` remembers where it was (pause, Music off); otherwise the next start is from the top. */
export function stopMusic(fade = 0.8, keepPlace = false) {
  musicWanted = false;
  if (!music || !ctx) { if (!keepPlace) musicPlace = 0; return; }
  const { src, gain, startedAt, from, length } = music; music = null;
  const t = ctx.currentTime; const f = Math.max(0.02, fade);
  musicPlace = keepPlace ? (from + (t - startedAt)) % length : 0;
  gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t); gain.gain.exponentialRampToValueAtTime(0.0001, t + f);
  try { src.stop(t + f + 0.02); } catch { /* already stopped */ }
  musicEmit();
}
