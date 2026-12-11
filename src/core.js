// Shared helpers, URL options, settings and the small event bus every module talks through.

export const DEG = Math.PI / 180, TAU = Math.PI * 2;
export const $ = (id) => document.getElementById(id);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt); // frame-rate independent easing factor
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const angleLerp = (a, b, t) => a + wrapPi(b - a) * t;
export const fmtTime = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s - m * 60)).padStart(2, '0')}`; };
export const fmtLap = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

// A small repeatable random source (mulberry32), so that scattered things are the same on every machine.
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (list) => list[Math.floor(f() * list.length) % list.length];
  f.int = (lo, hi) => Math.floor(f.range(lo, hi + 1));
  return f;
}
export const hash01 = (n, salt = 0) => { let h = (Math.round(n) ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// Headings are bearings: 0 = north (-z), clockwise, in radians. The way a heading points, on the ground:
export const dirX = (h) => Math.sin(h), dirZ = (h) => -Math.cos(h);
export const headingOf = (dx, dz) => Math.atan2(dx, -dz);
// A model whose front is +z turns to heading h with rotation.y = PI - h.
export const yawOf = (h) => Math.PI - h;

// ---------------------------------------------------------------- URL options
const QS = new URLSearchParams(location.search);
export const OPT = {
  data: QS.get('data') || './data/kr_game_data.json',
  quality: QS.get('quality'),          // low | medium | high | ultra
  cam: QS.get('cam'),                  // aerial | top | plaza | gate | x,y,z,tx,ty,tz[,fov]: a fixed view, for checks
  offline: QS.has('offline'),
  debug: QS.has('debug'),
  autostart: QS.get('go'),             // tour | roam: skip the title card (for checks)
  at: QS.get('at'),                    // x,z[,heading_deg]: start somewhere else (for checks)
  mute: QS.has('mute'),
};

// A touch screen is the main way in when the primary pointer is coarse; ?touch forces the touch controls on (for checks).
export const isTouch = () => QS.has('touch') || matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- events
const listeners = new Map();
export function on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); }
export function emit(name, a, b, c) {
  const list = listeners.get(name);
  if (!list) return;
  for (const fn of list) { try { fn(a, b, c); } catch (e) { reportError(`event ${name}`, e); } }
}
const reported = new Set();
export const errors = []; // each kind of error once, for ?debug
export function reportError(where, e) {
  const key = where + (e && e.message);
  if (reported.has(key)) return;
  reported.add(key);
  errors.push(`${where}: ${(e && e.stack) || e}`);
  console.error(`[${where}]`, e);
}

// ---------------------------------------------------------------- the game's shared state
export const G = {
  mode: 'boot',        // boot | title | play | pause | photo
  kind: 'roam',        // tour | roam
  time: 0,             // seconds of play
  now: 0,              // seconds since the page opened (keeps running in menus)
  dt: 0,
  quality: 'high',
  frame: 0,
};

// ---------------------------------------------------------------- settings, kept on this device
const DEFAULTS = { quality: 'auto', sens: 1, volume: 0.7, fov: 70, invert: false, bob: true, chat: true, map: true, name: '', look: null, online: true, ach: {}, bestLap: 0, bestTour: 0, hunt: [] };
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('mskr.walk.v1') || '{}') }; } catch { return { ...DEFAULTS }; }
}
export const Settings = {
  v: loadSettings(),
  save() { try { localStorage.setItem('mskr.walk.v1', JSON.stringify(this.v)); } catch { /* private mode: nothing is kept */ } },
  set(key, value) { this.v[key] = value; this.save(); emit('setting', key, value); },
};

// ---------------------------------------------------------------- small DOM helpers
export function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); }
  if (text != null) e.textContent = text;
  return e;
}
export const show = (id, yes = true) => { const e = typeof id === 'string' ? $(id) : id; if (e) e.classList.toggle('hidden', !yes); };
let hintTimer = 0;
export function hint(text, seconds = 3.2) {
  const h = $('hint');
  if (!text) { h.classList.add('hidden'); return; }
  h.textContent = text;
  h.classList.remove('hidden');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => h.classList.add('hidden'), seconds * 1000);
}
