// The pop-up DJ set on the plaza: a booth, a lit floor, a crew of six with a routine, and a small crowd.
// All of it is invented for the game (design.dj). The music itself is in audio.js.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R } from './engine.js';
import { W, reserved } from './world.js';
import { color } from './build.js';
import { addBox, addCircle, pushOut } from './collide.js';
import { $, G, DEG, TAU, clamp, rng, yawOf, wrapPi, headingOf, on, emit, hint, show, ease } from './core.js';
import { Figure, MOVES, GROOVES } from './figure.js';
import { Au, nextSongPos, jumpTo } from './audio.js';
import { Pl } from './player.js';
import { In } from './input.js';
import { award } from './ach.js';

export const DJ = {
  people: [],        // { fig, x, z, heading, kind: 'dj' | 'crew' | 'crowd', busy } : fun.js high-fives them
  dancing: false,    // the walker is dancing along
  dist: 1e9,         // from the walker to the booth
  near: false,
};
let floor = null, lamps = null, group = null, danced = 0, lastSongAsk = -10;
const tiles = [];
const tmpColor = new THREE.Color(), black = new THREE.Color('#14161a');
let lightColors = [];

// The crew's routine, eight beats at a time over 64: grooves with a move for everyone in between.
// A move's clock is in seconds at 120 beats a minute, so eight beats are four seconds of it.
const SEGS = [[-1, 0], [7, 0], [-1, 1], [5, 1], [-1, 2], [4, 2], [-1, 3], [0, 3]];
const out = { move: -1, groove: 0, t: 0 };
export function routine(beat, who = -1) {
  const b = ((beat % 64) + 64) % 64, k = Math.floor(b / 8), seg = SEGS[k];
  out.move = seg[0]; out.groove = seg[1]; out.t = (b - k * 8) / 2;
  // in two of the quieter stretches one of the crew takes a solo
  if (out.move < 0 && who >= 0 && (k === 2 || k === 6) && who === Math.floor(beat / 64) % 6) out.move = k === 2 ? 1 : 6;
  return out;
}
// Puts a figure in the routine (the crew, the walker dancing along, and people online who do).
export function followRoutine(fig, beat, who = -1) {
  const r = routine(beat, who);
  fig.groove = r.groove;
  if (r.move >= 0) { fig.move = r.move; fig.loopMove = true; fig.moveT = r.t % MOVES[r.move].s; fig.emote = null; } else fig.move = -1;
}

export function buildDJ() {
  const C = D.g.dj;
  if (!C.enabled) return;
  const B = W.B, at = C.at, h = C.facing_bearing_deg * DEG, along = h + Math.PI / 2;
  const fx = Math.sin(h), fz = -Math.cos(h), ax = Math.sin(along), az = -Math.cos(along);
  const { width_m: bw, depth_m: bd, height_m: bh } = C.booth;
  const dark = color(C.booth.color), grey = color('#3a3f47'), steel = color('#8d9094');
  lightColors = C.lights.map((c) => new THREE.Color(c));
  const P = (f, s) => [at.x + fx * f + ax * s, at.z + fz * f + az * s]; // f metres in front of the booth, s to the DJ's right

  // the booth: a table with a front panel, two decks, a mixer and a laptop
  B.plain.box(at.x, 0, at.z, bw, bd, bh, along, dark);
  B.metal.box(at.x, bh, at.z, bw + 0.08, bd + 0.08, 0.04, along, steel);
  for (const s of [-0.78, 0.78]) { const [x, z] = P(-0.05, s); B.plain.box(x, bh + 0.04, z, 0.62, 0.62, 0.07, along, grey); B.metal.disc(x, z, 0.24, bh + 0.115, color('#17191c'), 0, 20); B.metal.disc(x, z, 0.07, bh + 0.12, color('#d8dadc'), 0, 10); }
  { const [x, z] = P(-0.05, 0); B.plain.box(x, bh + 0.04, z, 0.5, 0.56, 0.09, along, color('#25282e')); }
  { const [x, z] = P(-0.42, 0.36); B.metal.box(x, bh + 0.04, z, 0.36, 0.02, 0.24, along, color('#c9ccd0')); }
  addBox(at.x, at.z, bw / 2, bd / 2, along, bh, 'booth');
  // the four squares on its front; seen from the front, `along` points to the viewer's left
  const t = 0.3, gap = 0.03;
  [[1, 1, 0], [-1, 1, 1], [1, 0, 2], [-1, 0, 3]].forEach(([side, row, k]) => {
    const s = (side * (t + gap)) / 2;
    B.plain.box(at.x + fx * (bd / 2 + 0.02) + ax * s, 0.2 + row * (t + gap), at.z + fz * (bd / 2 + 0.02) + az * s, t, 0.04, t, along, color(D.g.sign.logo_colors[k]));
  });
  // speakers either side: a sub with a top on it
  for (const side of [-1, 1]) {
    const [x, z] = P(0.1, side * C.booth.speaker_offset_m);
    B.plain.box(x, 0, z, 0.78, 0.7, 0.9, along, color('#17191c'));
    B.plain.box(x, 0.9, z, 0.62, 0.56, C.booth.speaker_h_m - 0.9, along, color('#1f2226'));
    for (const [y, r] of [[0.45, 0.5], [1.22, 0.36], [1.62, 0.2]]) B.plain.box(x + fx * 0.36, y - r / 2, z + fz * 0.36, r, 0.03, r, along, color('#3b4047'));
    addBox(x, z, 0.4, 0.36, along, C.booth.speaker_h_m, 'speaker');
    // a light stand behind each
    const [lx, lz] = P(-0.5, side * (C.booth.speaker_offset_m + 0.9));
    B.metal.post(lx, 0, lz, 0.035, 3.3, steel, 6);
    B.metal.box(lx, 3.3, lz, 1.5, 0.07, 0.07, along, steel);
    addCircle(lx, lz, 0.08, 3.3, 'pole');
  }

  group = new THREE.Group(); group.name = 'dj';
  R.scene.add(group);

  // the lit floor: tiles of a metre in front of the booth, coloured by the beat
  const cols = 8, rows = 6;
  floor = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.03, 0.96), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), cols * rows);
  floor.name = 'dance floor'; floor.frustumCulled = false; floor.receiveShadow = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawOf(along)), one = new THREE.Vector3(1, 1, 1);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const [x, z] = P(2.3 + j, i - (cols - 1) / 2);
    m.compose(new THREE.Vector3(x, 0.015, z), q, one);
    floor.setMatrixAt(tiles.length, m); floor.setColorAt(tiles.length, black);
    tiles.push({ i, j });
  }
  const [ex, ez] = P(2.3 + (rows - 1) / 2, 0);
  B.metal.box(ex, 0, ez, cols + 0.16, rows + 0.16, 0.022, along, color('#2a2d33'));
  group.add(floor);

  // the lamps on the stands: four heads a side, one for each colour
  lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.2, 0.26), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 8);
  lamps.name = 'stage lamps'; lamps.frustumCulled = false;
  let n = 0;
  for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
    const [x, z] = P(-0.5, side * (C.booth.speaker_offset_m + 0.9) + (k - 1.5) * 0.4);
    m.compose(new THREE.Vector3(x, 3.14, z), q, one);
    lamps.setMatrixAt(n, m); lamps.setColorAt(n, lightColors[k]); n++;
  }
  group.add(lamps);

  // the DJ, behind the decks
  const add = (kind, x, z, heading, look, extra = {}) => {
    const fig = new Figure(look);
    fig.group.position.set(x, 0, z); fig.group.rotation.y = yawOf(heading);
    group.add(fig.group);
    const p = { fig, x, z, heading, home: heading, kind, busy: -1, ...extra };
    DJ.people.push(p);
    return p;
  };
  { const [x, z] = P(-0.95, 0); add('dj', x, z, h, { jacket: 6, skin: 2, hair: 4, hairColor: 0 }).fig.dj = true; }
  // the crew dance on the floor, facing the plaza
  C.crew.forEach((c, k) => {
    const [x, z] = P(c.f_m, c.s_m);
    add('crew', x, z, h, { jacket: c.jacket, skin: c.skin, hair: c.hair, hairColor: c.hair_color }, { who: k });
    addCircle(x, z, 0.26, 1.7, 'person');
  });
  // the crowd stand round the floor and face the booth
  const r = rng(C.crowd.seed), M = D.g.multiplayer, probe = { x: 0, z: 0, hit: false };
  const most = Math.max(...Object.values(C.crowd.count_by_quality));
  const spots = [];
  for (let tries = 0; tries < 600 && spots.length < most; tries++) {
    const flank = r() < 0.3;
    const f = flank ? r.range(1.6, 8.2) : r.range(8.9, 12.6), s = flank ? (r() < 0.5 ? -1 : 1) * r.range(5.1, 7.4) : r.range(-7, 7);
    const [x, z] = P(f, s);
    if (reserved(x, z, 2.3) || spots.some((o) => Math.hypot(o[0] - x, o[1] - z) < 1.25)) continue;
    pushOut(x, z, 0.5, probe, 0);
    if (probe.hit) continue;
    spots.push([x, z]);
    const face = headingOf(at.x + fx * 1.5 - x, at.z + fz * 1.5 - z) + r.range(-0.22, 0.22);
    add('crowd', x, z, face, { jacket: Math.floor(r() * M.jackets.length), skin: Math.floor(r() * M.skins.length), hair: Math.floor(r() * M.hair_styles.length), hairColor: Math.floor(r() * M.hair_colors.length) },
      { groove: Math.floor(r() * GROOVES), order: spots.length - 1 });
    addCircle(x, z, 0.26, 1.7, 'person');
  }

  on('act', (what) => {
    if (G.mode !== 'play') return;
    if (what === 'dance') toggleDance();
    if (what === 'song') askSong();
  });
  on('move-stopped', () => setDancing(false));
  on('begin', () => setDancing(false));
  on('end', () => setDancing(false));
  on('song', (song) => { $('dj-title').textContent = song.title; $('dj-meta').textContent = `${song.style} · ${song.bpm} BPM · made in your browser`; });
}

export const stopDance = () => setDancing(false);
function setDancing(yes) {
  if (DJ.dancing === yes) return;
  DJ.dancing = yes;
  if (!yes && Pl.fig) { Pl.fig.groove = -1; if (Pl.fig.loopMove) Pl.fig.stopMove(); }
  $('moves-dance').textContent = yes ? 'Stop dancing' : 'Dance along';
  $('moves-dance').closest('button').classList.toggle('on', yes);
}
function toggleDance() {
  if (DJ.dancing) { setDancing(false); return; }
  if (Pl.car) { hint('Get out of the car to dance'); return; }
  if (DJ.dist > 70) { hint('Go nearer the DJ on the plaza to dance along'); return; }
  setDancing(true);
  hint('Dancing along with the crew. Walk off to stop.', 2.6);
}
function askSong() {
  if (!D.g.dj.enabled) return;
  if (DJ.dist > 70) { hint('The DJ cannot hear you from here'); return; }
  if (G.now - lastSongAsk < 1.2) return;
  lastSongAsk = G.now;
  const pos = nextSongPos();
  if (G.online) emit('net-send', { t: 'song', pos }); else jumpTo(pos);
}

export function updateDJ(dt) {
  const C = D.g.dj;
  if (!C.enabled || !group) return;
  const cam = R.camera, beat = Au.beat;
  DJ.dist = Math.hypot(Pl.x - C.at.x, Pl.z - C.at.z);
  const camDist = Math.hypot(cam.position.x - C.at.x, cam.position.z - C.at.z);
  const near = G.mode === 'play' && DJ.dist < C.prompt_radius_m;
  if (near !== DJ.near) { DJ.near = near; show('dj', near); }

  // the walker dancing along
  if (DJ.dancing) {
    if (In.fwd !== 0 || In.jump || Pl.car || G.mode !== 'play' && G.mode !== 'photo' && G.mode !== 'pause') setDancing(false);
    else {
      followRoutine(Pl.fig, beat);
      if (G.mode === 'play') { danced += dt; if (danced >= 60) award('dance'); }
    }
  }

  group.visible = camDist < 260;
  if (!group.visible) return;
  const live = camDist < 130;
  const count = C.crowd.count_by_quality[G.quality] || 8;
  for (const p of DJ.people) {
    if (p.kind === 'crowd') { p.fig.group.visible = p.order < count; if (!p.fig.group.visible) continue; }
    if (!live) continue;
    const busy = G.now < p.busy;
    if (p.kind === 'crew') { if (busy) p.fig.move = -1; else followRoutine(p.fig, beat, p.who); }
    else if (p.kind === 'crowd') p.fig.groove = (p.groove + Math.floor(beat / 32)) % GROOVES;
    // someone who has just been greeted turns to whoever it was, then back
    const want = busy && p.face != null ? p.face : p.home;
    if (p.heading !== want) { p.heading += wrapPi(want - p.heading) * ease(7, dt); if (Math.abs(wrapPi(want - p.heading)) < 0.005) p.heading = want; p.fig.group.rotation.y = yawOf(p.heading); }
    p.fig.update(dt, beat, Au.rate);
  }

  // the floor and the lamps
  const b = Math.floor(beat), fr = beat - b, hit = Math.pow(1 - fr, 1.6), mode = Math.floor(beat / 16) % 4;
  for (let n = 0; n < tiles.length; n++) {
    const { i, j } = tiles[n];
    let k, lit;
    if (mode === 0) { k = (i + j + b) & 3; lit = ((i + j + b) & 1) === 0 ? 1 : 0.16; }
    else if (mode === 1) { k = (j + b) & 3; lit = (j + b) % 3 === 0 ? 1 : 0.2; }
    else if (mode === 2) { const ring = Math.max(Math.abs(i - 3.5), Math.abs(j - 2.5) + 1) | 0; k = (ring + b) & 3; lit = (ring + b) % 2 === 0 ? 1 : 0.22; }
    else { const hsh = ((i * 73856093) ^ (j * 19349663) ^ (b * 83492791)) >>> 0; k = hsh & 3; lit = (hsh >> 3) % 3 === 0 ? 1 : 0.14; }
    tmpColor.copy(lightColors[k]).lerp(black, 1 - lit * (0.45 + 0.55 * hit));
    floor.setColorAt(n, tmpColor);
  }
  floor.instanceColor.needsUpdate = true;
  for (let n = 0; n < 8; n++) {
    const k = n % 4, onNow = ((b + k) & 3) === 0 || (b & 7) === 7;
    tmpColor.copy(lightColors[k]).lerp(black, onNow ? 0.1 * (1 - hit) : 0.72);
    lamps.setColorAt(n, tmpColor);
  }
  lamps.instanceColor.needsUpdate = true;
}
