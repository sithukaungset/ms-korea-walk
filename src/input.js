// Keys, the touch stick, dragging the view and the buttons of the HUD. Movement is read from `In` every
// frame; everything else is announced as an 'act' event, so that a key and its button do the same thing.
import { $, G, emit, clamp, isTouch } from './core.js';

export const In = {
  fwd: 0, turn: 0, run: false, jump: false, horn: false,
  lookX: 0, lookY: 0,       // drag since the last frame, in pixels
  zoom: 0,                  // wheel since the last frame
  dragging: false, lastLook: -10,
};

const down = new Set();
const KEY_ACTS = {
  KeyJ: ['dance'], KeyR: ['song'], KeyG: ['emote', 'hello'], KeyX: ['emote', 'cheer'], KeyC: ['emote', 'applaud'], KeyB: ['emote', 'highfive'],
  KeyN: ['plane'], KeyO: ['fireworks'], KeyP: ['photo'], KeyM: ['map'], KeyF: ['drive'], KeyV: ['view'], KeyE: ['card'], KeyK: ['kick'],
  Enter: ['chat'], NumpadEnter: ['chat'], Escape: ['menu'],
};
const MOVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space'];
const typing = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };

const stick = { id: null, x: 0, y: 0 };

export function initInput() {
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (typing(e)) { if (e.code === 'Escape') e.target.blur(); return; }
    if (MOVE_KEYS.includes(e.code)) { down.add(e.code); if (G.mode === 'play' || G.mode === 'photo') e.preventDefault(); if (e.code === 'Space' && !e.repeat) In.jump = true; return; }
    if (e.repeat) return;
    if (e.code === 'KeyH') { In.horn = true; emit('act', 'horn', true); return; }
    const digit = /^(Digit|Numpad)([1-8])$/.exec(e.code);
    if (digit) { emit('act', 'move', Number(digit[2]) - 1); return; }
    const act = KEY_ACTS[e.code];
    if (act) { if (e.code === 'Enter' || e.code === 'NumpadEnter') e.preventDefault(); emit('act', act[0], act[1]); }
  });
  addEventListener('keyup', (e) => { down.delete(e.code); if (e.code === 'KeyH') { In.horn = false; emit('act', 'horn', false); } });
  addEventListener('blur', () => { down.clear(); In.horn = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) down.clear(); });

  // dragging the view
  const view = $('view');
  let drag = null;
  view.addEventListener('pointerdown', (e) => {
    if (G.mode !== 'play' && G.mode !== 'photo') return;
    if (drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { view.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    if (document.activeElement && document.activeElement !== document.body && document.activeElement !== view) document.activeElement.blur();
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    In.lookX += e.clientX - drag.x; In.lookY += e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    In.dragging = true; In.lastLook = G.now;
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; In.dragging = false; } };
  view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end); view.addEventListener('lostpointercapture', end);
  view.addEventListener('wheel', (e) => { if (G.mode === 'play' || G.mode === 'photo') { In.zoom += Math.sign(e.deltaY); e.preventDefault(); } }, { passive: false });
  view.addEventListener('contextmenu', (e) => e.preventDefault());

  // the stick
  const s = $('stick'), knob = $('stick-knob');
  const place = (e) => {
    const r = s.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / (R * 0.72), y = (e.clientY - r.top - R) / (R * 0.72);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    stick.x = x; stick.y = y;
    knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
  };
  s.addEventListener('pointerdown', (e) => { stick.id = e.pointerId; try { s.setPointerCapture(e.pointerId); } catch { /* gone */ } place(e); e.preventDefault(); });
  s.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) place(e); });
  const up = (e) => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; } };
  s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up); s.addEventListener('lostpointercapture', up);

  // buttons
  const tap = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', (e) => { fn(e); b.blur(); }); };
  tap('btn-jump', () => { In.jump = true; });
  tap('btn-menu', () => emit('act', 'menu'));
  tap('btn-view', () => emit('act', 'view'));
  tap('btn-drive', () => emit('act', 'drive'));
  tap('btn-lift', () => emit('act', 'lift'));
  tap('btn-kick', () => emit('act', 'kick'));
  const horn = $('btn-horn');
  horn.addEventListener('pointerdown', () => { In.horn = true; emit('act', 'horn', true); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) horn.addEventListener(n, () => { if (In.horn) { In.horn = false; emit('act', 'horn', false); } });
  const moves = $('moves'), btnMoves = $('btn-moves');
  // LinkedIn's in-app browser often fails (pointer: coarse), so a narrow screen also counts as compact.
  const compactHud = () => isTouch() || matchMedia('(max-width: 760px), (max-height: 560px)').matches;
  const setMovesOpen = (shown) => {
    moves.classList.toggle('closed', !shown);
    btnMoves.setAttribute('aria-expanded', String(shown));
    btnMoves.textContent = shown ? 'Hide' : 'Moves';
  };
  const syncCompact = () => {
    const compact = compactHud();
    document.body.classList.toggle('compact', compact);
    if (compact) setMovesOpen(false); else { moves.classList.remove('closed'); btnMoves.setAttribute('aria-expanded', 'true'); }
  };
  for (const b of document.querySelectorAll('#moves [data-move]')) b.addEventListener('click', () => {
    emit('act', 'move', Number(b.dataset.move)); b.blur();
    if (document.body.classList.contains('compact')) setMovesOpen(false);
  });
  for (const b of document.querySelectorAll('#moves [data-fun]')) b.addEventListener('click', () => {
    const f = b.dataset.fun;
    if (['hello', 'cheer', 'applaud', 'highfive'].includes(f)) emit('act', 'emote', f); else emit('act', f);
    b.blur();
    if (document.body.classList.contains('compact')) setMovesOpen(false);
  });
  for (const b of document.querySelectorAll('#moves [data-act]')) b.addEventListener('click', () => {
    emit('act', b.dataset.act); b.blur();
    if (document.body.classList.contains('compact') && b.dataset.act !== 'song') setMovesOpen(false);
  });
  for (const tab of document.querySelectorAll('#moves [data-tab]')) tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('#moves [data-tab]')) t.setAttribute('aria-selected', String(t === tab));
    for (const p of document.querySelectorAll('#moves [data-pane]')) p.classList.toggle('hidden', p.dataset.pane !== tab.dataset.tab);
  });
  document.body.classList.toggle('touch', isTouch());
  syncCompact();
  matchMedia('(max-width: 760px), (max-height: 560px)').addEventListener('change', syncCompact);
  tap('btn-moves', () => setMovesOpen(moves.classList.contains('closed')));
}

// Called once a frame, before anything reads `In`.
export function readInput() {
  const k = (c) => down.has(c);
  let fwd = (k('ArrowUp') || k('KeyW') ? 1 : 0) - (k('ArrowDown') || k('KeyS') ? 1 : 0);
  let turn = (k('ArrowRight') || k('KeyD') ? 1 : 0) - (k('ArrowLeft') || k('KeyA') ? 1 : 0);
  let run = k('ShiftLeft') || k('ShiftRight');
  if (stick.id != null) {
    const l = Math.hypot(stick.x, stick.y);
    // the stick: up and down walk, left and right turn; a small dead zone; the rim runs
    fwd = Math.abs(stick.y) > 0.18 ? clamp(-stick.y * 1.25, -1, 1) : 0;
    turn = Math.abs(stick.x) > 0.22 ? clamp(stick.x * 1.1, -1, 1) : 0;
    run = l > 0.93 && stick.y < -0.5;
  }
  In.fwd = fwd; In.turn = turn; In.run = run;
}
// Called at the end of a frame.
export function endInput() { In.jump = false; In.lookX = In.lookY = 0; In.zoom = 0; }
