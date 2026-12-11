// Sound. Everything heard is made here from oscillators and noise: the DJ's five songs are a few lines of
// notes each, played by small synthesiser voices; the effects are the same voices used once. No recordings.
import { D } from './data.js';
import { R } from './engine.js';
import { G, OPT, Settings, clamp, lerp, smooth, on, emit } from './core.js';

export const Au = {
  ctx: null, ready: false, out: null,
  beat: 0,            // beats since the current song began (a float), by the shared clock
  rate: 1,            // the song's tempo / 120
  audible: false,     // whether the listener is near enough to hear the booth
  song: null, index: 0,
  level: 0,           // the music's loudness at the listener, 0..1 (drives the lights)
};

// ---------------------------------------------------------------- the songs
// Patterns are one character a step: 16 steps to a bar (12 in the 12/8 song). 'x' strikes; in note patterns a
// digit or letter (0-9, a-f) is a degree of the scale counted from the bar's chord (bass, arp) or from the
// key note (lead), and '.' is silence. `arr` lists, for every four bars, which parts play.
const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], PENTA = [0, 2, 5, 7, 9];
export const SONGS = [
  {
    title: 'Gold on Jong-ro', style: 'House', bpm: 124, steps: 16, beats: 4, root: 57, scale: MINOR, prog: [0, 5, 2, 6],
    k: 'x...x...x...x...', c: '....x.......x...', h: '..x...x...x...x.', sh: 'x.xxx.xxx.xxx.xx',
    b: '0..0..0...0..0..', s: '..x..x....x..x..', leadType: 'square',
    l: ['4...4.6.7...6.4.', '5...4.2.4.......', '4...4.6.7...9.7.', '6...4...6.4.3.4.', '7...7.9.b...9.7.', '9...7.5.7.......', '9...7.9.b...9.7.', '8...6.8.a...8.6.'],
    arr: ['kh', 'khb', 'khbc', 'khbcs', 'khbcsl', 'khbcsl', 'hbpl', 'khbcsl', 'khbcsl', 'khbc'],
  },
  {
    title: 'Ginkgo Shuffle', style: 'Disco funk', bpm: 112, steps: 16, beats: 4, root: 52, scale: DORIAN, prog: [0, 0, 3, 4],
    k: 'x...x...x...x...', c: '....x.......x...', h: 'x.x.x.x.x.x.x.o.', sh: '',
    b: '0...0.7...0.7.4.', s: '..x..x.x..x..x.x', leadType: 'saw',
    l: ['7.....6.4...6...', '7...6.4.2...4...', 'a.....7.5...7...', 'b...a.8.6...4...'],
    arr: ['kh', 'khb', 'khbc', 'khbcs', 'khbcsl', 'khbcsl', 'kbc', 'khbcsl', 'khbcsl', 'khbcs'],
  },
  {
    title: 'Night Bus 7016', style: 'Synthwave', bpm: 100, steps: 16, beats: 4, root: 50, scale: MINOR, prog: [0, 5, 3, 4],
    k: 'x.......x.......', c: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', sh: '',
    b: '0.0.0.0.0.0.0.0.', a: '0247420402474204', leadType: 'saw',
    l: ['4.......7...6...', '9.......7.......', 'a.......9...7...', '8.......6...4...'],
    arr: ['ap', 'hap', 'kap', 'khbap', 'khbcap', 'khbcapl', 'khbcapl', 'bap', 'khbcapl'],
  },
  {
    title: 'Jajinmori Walk', style: 'Korean 12/8', bpm: 100, steps: 12, beats: 4, root: 62, scale: PENTA, prog: [0],
    k: 'x.....x.....', j: ['D..k..k.dk..', 'D.dk..k.dk.d'], sh: 'x.xx.xx.xx.x', h: '',
    b: '0.....0..3..', leadType: 'pluck',
    l: ['3.35..4.3.2.', '3..2.10.....', '3.35..6.5.4.', '5..4.33.....', '5.56..7.6.5.', '6..5.43.....', '3.35..4.3.2.', '1..0.00.....'],
    arr: ['j', 'jh', 'jhb', 'jhbl', 'jkhbl', 'jkhbpl', 'jhp', 'jkhbpl', 'jkhbpl', 'jhb'],
  },
  {
    title: 'Blue Tile Breaks', style: 'Breakbeat', bpm: 96, steps: 16, beats: 4, root: 53, scale: MINOR, prog: [0, 0, 5, 6],
    k: 'x.x.......xx....', c: '....x..x.x..x...', h: 'x.x.x.x.x.x.x.x.', sh: '',
    b: '0.....0.2...4.2.', s: '....x.......x.x.', leadType: 'square',
    l: ['7.7.6.4.....4.6.', '7...6.4.2.4.....', '9.9.7.5.....5.7.', 'a.a.8.6.....8.a.'],
    arr: ['kc', 'kch', 'kchb', 'kchbs', 'kchbsl', 'kchbsl', 'kb', 'kchbsl', 'kchbsl', 'kchb'],
  },
];
for (const s of SONGS) {
  s.stepS = (60 / s.bpm) * (s.beats / s.steps);   // seconds a step
  s.barS = s.stepS * s.steps;
  s.length = s.barS * 4 * s.arr.length;
}
let at = 0;
for (const s of SONGS) { s.start = at; at += s.length; }
const TOTAL = at;

// ---------------------------------------------------------------- the clock everyone shares
// The playlist began at `epoch` (in this machine's performance.now() milliseconds). Online the server tells
// when its room's music began; offline it began when the page opened.
let epoch = performance.now();
export const musicPos = () => { const p = ((performance.now() - epoch) / 1000) % TOTAL; return p < 0 ? p + TOTAL : p; };
// serverEpoch and serverNow are the server's clock; the two together place the epoch on this machine's clock.
export function setEpoch(serverEpoch, serverNow) { epoch = performance.now() - (serverNow - serverEpoch); sched.step = -1; }
// The place in the playlist where the song after the one playing begins.
export function nextSongPos() { const s = SONGS[(Au.index + 1) % SONGS.length]; return s.start + 0.02; }
export function jumpTo(pos) { epoch = performance.now() - pos * 1000; sched.step = -1; }
function songAt(pos) { for (let i = SONGS.length - 1; i >= 0; i--) if (pos >= SONGS[i].start) return i; return 0; }

// ---------------------------------------------------------------- the instrument
let ctx = null, master = null, musicBus = null, musicLP = null, musicPan = null, sfxBus = null, echo = null, noiseBuf = null;
const sched = { step: -1, index: -1 };

function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = Au.ctx = new AC({ latencyHint: 'interactive' });
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
  master = Au.out = ctx.createGain(); master.gain.value = volume();
  comp.connect(master); master.connect(ctx.destination);
  musicBus = ctx.createGain(); musicBus.gain.value = 0;
  musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 16000;
  musicPan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
  musicBus.connect(musicLP); musicLP.connect(musicPan); musicPan.connect(comp);
  // a short echo for the lead
  echo = ctx.createDelay(1); echo.delayTime.value = 0.29;
  const fb = ctx.createGain(); fb.gain.value = 0.32;
  const wet = ctx.createGain(); wet.gain.value = 0.3;
  echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(musicBus);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < d.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; d[i] = seed / 2147483648 - 1; }
  Au.ready = true;
  emit('audio-ready');
}
const volume = () => (OPT.mute || document.hidden ? 0 : clamp(Settings.v.volume, 0, 1));

// One note of an oscillator through a low-pass filter with a simple envelope.
function tone(dest, t, freq, dur, o = {}) {
  const { type = 'sawtooth', gain = 0.2, attack = 0.004, release = 0.06, cutoff = 0, cutoffEnd = 0, q = 0.8, detune = 0, to = 0, toTime = 0.1, vibrato = 0 } = o;
  const osc = ctx.createOscillator();
  osc.type = type; osc.frequency.setValueAtTime(freq, t); osc.detune.value = detune;
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + toTime);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.setValueAtTime(gain, t + Math.max(attack, dur - release * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
  let node = osc;
  if (cutoff) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(cutoff, t);
    if (cutoffEnd) f.frequency.exponentialRampToValueAtTime(cutoffEnd, t + dur);
    osc.connect(f); node = f;
  }
  if (vibrato) {
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 5.5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(vibrato, t + Math.min(0.25, dur));
    lfo.connect(lg); lg.connect(osc.detune); lfo.start(t); lfo.stop(t + dur + release + 0.02);
  }
  node.connect(g); g.connect(dest);
  osc.start(t); osc.stop(t + dur + release + 0.02);
  return g;
}
// A burst of filtered noise.
function noise(dest, t, dur, o = {}) {
  const { gain = 0.2, type = 'highpass', freq = 6000, q = 0.7, attack = 0.001, to = 0 } = o;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random() * 0.9); src.stop(t + dur + 0.02);
}
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const V = {
  kick: (d, t, g = 1) => { tone(d, t, 150, 0.26, { type: 'sine', gain: 0.9 * g, to: 43, toTime: 0.11, release: 0.08 }); noise(d, t, 0.012, { gain: 0.15 * g, freq: 3000 }); },
  snare: (d, t, g = 1) => { noise(d, t, 0.17, { gain: 0.42 * g, type: 'bandpass', freq: 1900, q: 0.6 }); tone(d, t, 195, 0.07, { type: 'triangle', gain: 0.3 * g, to: 130, toTime: 0.06 }); },
  clap: (d, t, g = 1) => { for (const dt of [0, 0.011, 0.024]) noise(d, t + dt, 0.1, { gain: 0.3 * g, type: 'bandpass', freq: 1500, q: 1.1 }); },
  hat: (d, t, g = 1, open = false) => noise(d, t, open ? 0.2 : 0.035, { gain: 0.16 * g, freq: 7500 }),
  shaker: (d, t, g = 1) => noise(d, t, 0.03, { gain: 0.05 * g, freq: 5200, attack: 0.008 }),
  kung: (d, t, g = 1) => { tone(d, t, 118, 0.24, { type: 'sine', gain: 0.75 * g, to: 68, toTime: 0.14, release: 0.1 }); noise(d, t, 0.02, { gain: 0.12 * g, type: 'bandpass', freq: 500 }); },
  deok: (d, t, g = 1) => { noise(d, t, 0.06, { gain: 0.34 * g, type: 'bandpass', freq: 1050, q: 2.4 }); tone(d, t, 430, 0.035, { type: 'triangle', gain: 0.22 * g, to: 300, toTime: 0.03 }); },
  bass: (d, t, f, dur, g = 1) => { tone(d, t, f, dur, { type: 'sawtooth', gain: 0.3 * g, cutoff: 620, cutoffEnd: 170, q: 3, release: 0.05 }); tone(d, t, f / 2, dur, { type: 'sine', gain: 0.3 * g, release: 0.05 }); },
  stab: (d, t, fs, dur, g = 1) => { for (const f of fs) { tone(d, t, f, dur, { gain: 0.09 * g, cutoff: 2600, cutoffEnd: 700, detune: -7 }); tone(d, t, f, dur, { gain: 0.09 * g, cutoff: 2600, cutoffEnd: 700, detune: 8 }); } },
  pad: (d, t, fs, dur, g = 1) => { for (const f of fs) { tone(d, t, f, dur, { type: 'triangle', gain: 0.085 * g, attack: 0.35, release: 0.6 }); tone(d, t, f * 1.003, dur, { gain: 0.036 * g, cutoff: 900, attack: 0.35, release: 0.6 }); } },
  arp: (d, t, f, dur, g = 1) => tone(d, t, f, dur, { gain: 0.17 * g, cutoff: 2200, cutoffEnd: 600, q: 2 }),
  lead: (d, t, f, dur, kind, g = 1) => {
    if (kind === 'pluck') { // a plucked string: bright at once, dying away, the pitch settling from a little sharp
      tone(d, t, f * 1.018, Math.max(0.5, dur), { type: 'triangle', gain: 0.34 * g, to: f, toTime: 0.05, release: 0.5, attack: 0.002, vibrato: dur > 0.4 ? 14 : 0 });
      tone(d, t, f * 2, 0.16, { type: 'sine', gain: 0.1 * g, release: 0.1 });
      noise(d, t, 0.012, { gain: 0.08 * g, type: 'bandpass', freq: 2400 });
    } else tone(d, t, f, dur, { type: kind === 'saw' ? 'sawtooth' : 'square', gain: (kind === 'saw' ? 0.16 : 0.11) * g, cutoff: 3000, cutoffEnd: 1300, q: 1.5, release: 0.09, vibrato: dur > 0.3 ? 9 : 0 });
  },
};

const DEGREE = '0123456789abcdef';
function midiOf(song, degree) { const n = song.scale.length, d = ((degree % n) + n) % n; return song.root + song.scale[d] + 12 * Math.floor(degree / n); }
// how many steps a note lasts: until the next note or silence mark that is not '-'
function lengthOf(pat, i) { let n = 1; while (i + n < pat.length && pat[i + n] === '-') n++; return n; }

function playStep(song, step, t) {
  const bar = Math.floor(step / song.steps), s = step % song.steps;
  const parts = song.arr[Math.floor(bar / 4) % song.arr.length];
  const has = (c) => parts.includes(c);
  const chord = song.prog[bar % song.prog.length];
  const sd = song.stepS, d = musicBus;
  if (has('k') && song.k[s] === 'x') V.kick(d, t);
  if (has('c') && song.c && song.c[s] === 'x') (song.style === 'House' || song.style === 'Disco funk' ? V.clap : V.snare)(d, t);
  if (has('h')) {
    if (song.h && song.h[s] !== '.' && song.h[s]) V.hat(d, t, s % 4 === 2 ? 1 : 0.7, song.h[s] === 'o' || (song.style === 'House'));
    if (song.sh && song.sh[s] === 'x') V.shaker(d, t, s % (song.steps / 4) === 0 ? 1.3 : 0.8);
  }
  if (has('j') && song.j) { const c = song.j[bar % song.j.length][s]; if (c === 'D') { V.kung(d, t); V.deok(d, t, 0.8); } else if (c === 'k') V.kung(d, t, 0.8); else if (c === 'd') V.deok(d, t); }
  if (has('b') && song.b[s] !== '.') V.bass(d, t, hz(midiOf(song, chord + DEGREE.indexOf(song.b[s])) - 12), sd * 0.9);
  if (has('s') && song.s && song.s[s] === 'x') V.stab(d, t, [0, 2, 4].map((k) => hz(midiOf(song, chord + k))), sd * 0.8);
  if (has('p') && s === 0) V.pad(d, t, [0, 2, 4, 7].map((k) => hz(midiOf(song, chord + k))), song.barS * 0.96);
  if (has('a') && song.a) V.arp(d, t, hz(midiOf(song, chord + DEGREE.indexOf(song.a[s])) + 12), sd * 0.8);
  if (has('l')) {
    const pat = song.l[bar % song.l.length], c = pat[s];
    if (c !== '.' && c !== '-') {
      // a note rings until the next one, but no longer than half a bar
      let n = 1; while (s + n < pat.length && pat[s + n] === '.' && n < song.steps / 2) n++;
      const f = hz(midiOf(song, DEGREE.indexOf(c)) + (song.leadType === 'pluck' ? 0 : 12));
      V.lead(d, t, f, sd * n * 0.92, song.leadType);
      V.lead(echo, t, f, sd * Math.min(n, 2) * 0.8, song.leadType, 0.5);
    }
  }
}

// ---------------------------------------------------------------- every frame
const LOOKAHEAD = 0.22;
let told = false; // whether the song playing has been announced (to the DJ's panel) yet
export function updateAudio(dt) {
  const pos = musicPos();
  const i = songAt(pos), song = SONGS[i];
  if (i !== Au.index || !told) { told = true; Au.index = i; Au.song = song; emit('song', song, i); }
  const inSong = pos - song.start;
  Au.beat = inSong / (60 / song.bpm);
  Au.rate = song.bpm / 120;

  // how loud the booth is here, and on which side
  const B = D.g.dj, M = B.music, cam = R.camera;
  const dx = B.at.x - cam.position.x, dz = B.at.z - cam.position.z, dist = Math.hypot(dx, dz);
  let g = B.enabled ? M.level * (dist <= M.ref_m ? 1 : M.ref_m / (M.ref_m + M.rolloff * (dist - M.ref_m))) * (1 - smooth((dist - 170) / 60)) : 0;
  if (G.mode === 'boot' || Settings.v.music === false) g = 0;
  Au.audible = g > 0.012;
  Au.level = g / M.level;
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  master.gain.setTargetAtTime(volume(), now, 0.05);
  musicBus.gain.setTargetAtTime(g, now, 0.08);
  musicLP.frequency.setTargetAtTime(lerp(16000, 900, smooth((dist - 12) / 110)), now, 0.1);
  if (musicPan.pan) {
    // the camera looks along -z of its own frame; the booth's bearing from that gives the side
    const e = cam.matrixWorld.elements, rx = e[0], rz = e[2]; // the camera's right, in the world
    const side = dist > 0.5 ? (dx * rx + dz * rz) / dist : 0;
    musicPan.pan.setTargetAtTime(clamp(side * 0.75 * smooth(dist / 8), -1, 1), now, 0.08);
  }
  if (!Au.audible) { sched.step = -1; updateEngine(now); return; }
  // notes due in the next fifth of a second are handed to the audio clock
  if (sched.index !== i || sched.step < 0) { sched.index = i; sched.step = Math.ceil(inSong / song.stepS); }
  for (;;) {
    const st = sched.step * song.stepS;
    if (st > inSong + LOOKAHEAD) break;
    if (st >= song.length) { sched.step = -1; break; }
    if (st >= inSong - 0.02) playStep(song, sched.step, now + Math.max(0, st - inSong) + 0.02);
    sched.step++;
  }
  updateEngine(now);
}

// ---------------------------------------------------------------- effects
// sfx('name', { at: {x, z}, gain }) plays one at a place (or, without `at`, right here).
export function sfx(name, o = {}) {
  if (!ctx || ctx.state !== 'running' || !FX[name]) return;
  let g = o.gain == null ? 1 : o.gain, delay = o.delay || 0;
  if (o.at) {
    const cam = R.camera, d = Math.hypot(o.at.x - cam.position.x, o.at.z - cam.position.z, (o.at.y || 0) - cam.position.y);
    g *= clamp(6 / (6 + Math.max(0, d - 4) * (o.far ? 0.12 : 1)), 0, 1);
    if (o.sound) delay += d / 343; // thunder after lightning
    if (g < 0.01) return;
  }
  const dest = ctx.createGain(); dest.gain.value = g; dest.connect(sfxBus);
  FX[name](dest, ctx.currentTime + 0.005 + delay, o);
  setTimeout(() => dest.disconnect(), (delay + 4) * 1000);
}
const FX = {
  step: (d, t, o) => noise(d, t, 0.05, { gain: o.run ? 0.1 : 0.06, type: 'bandpass', freq: 500 + Math.random() * 500, q: 0.9, attack: 0.004 }),
  jump: (d, t) => tone(d, t, 210, 0.1, { type: 'sine', gain: 0.1, to: 340, toTime: 0.1 }),
  land: (d, t) => { noise(d, t, 0.09, { gain: 0.16, type: 'lowpass', freq: 500 }); tone(d, t, 90, 0.07, { type: 'sine', gain: 0.2, to: 55, toTime: 0.07 }); },
  blip: (d, t) => tone(d, t, 880, 0.05, { type: 'sine', gain: 0.1 }),
  whoosh: (d, t) => noise(d, t, 0.3, { gain: 0.1, type: 'bandpass', freq: 700, to: 2600, q: 1.2, attack: 0.08 }),
  thud: (d, t) => { tone(d, t, 170, 0.09, { type: 'sine', gain: 0.5, to: 70, toTime: 0.08 }); noise(d, t, 0.05, { gain: 0.2, type: 'lowpass', freq: 1200 }); },
  bounce: (d, t) => tone(d, t, 240, 0.05, { type: 'sine', gain: 0.22, to: 140, toTime: 0.05 }),
  slap: (d, t) => { noise(d, t, 0.07, { gain: 0.5, type: 'bandpass', freq: 2100, q: 0.8 }); noise(d, t + 0.004, 0.03, { gain: 0.3, freq: 4000 }); },
  ding: (d, t) => { for (const [k, f] of [1047, 1319, 1568].entries()) tone(d, t + k * 0.07, f, 0.22, { type: 'sine', gain: 0.16, release: 0.25 }); },
  chime: (d, t) => { for (const [k, f] of [784, 988, 1175, 1568].entries()) tone(d, t + k * 0.09, f, 0.3, { type: 'triangle', gain: 0.17, release: 0.4 }); },
  gate: (d, t) => { tone(d, t, 1175, 0.07, { type: 'sine', gain: 0.18 }); tone(d, t + 0.07, 1568, 0.12, { type: 'sine', gain: 0.18, release: 0.15 }); },
  count: (d, t) => tone(d, t, 660, 0.12, { type: 'square', gain: 0.08, cutoff: 1800 }),
  go: (d, t) => tone(d, t, 1320, 0.35, { type: 'square', gain: 0.08, cutoff: 2600, release: 0.2 }),
  fanfare: (d, t) => { for (const [k, f] of [523, 659, 784, 1047, 784, 1047].entries()) tone(d, t + k * 0.13, f, k === 5 ? 0.6 : 0.11, { type: 'sawtooth', gain: 0.12, cutoff: 2600, release: 0.15 }); },
  shutter: (d, t) => { noise(d, t, 0.03, { gain: 0.3, freq: 3000 }); noise(d, t + 0.07, 0.04, { gain: 0.22, freq: 2000 }); },
  door: (d, t) => { tone(d, t, 120, 0.06, { type: 'sine', gain: 0.4, to: 70, toTime: 0.06 }); noise(d, t, 0.06, { gain: 0.25, type: 'lowpass', freq: 900 }); },
  bump: (d, t) => { tone(d, t, 80, 0.14, { type: 'sine', gain: 0.5, to: 45, toTime: 0.12 }); noise(d, t, 0.12, { gain: 0.3, type: 'lowpass', freq: 700 }); },
  whistle: (d, t) => { tone(d, t, 500, 1.1, { type: 'sine', gain: 0.05, to: 1700, toTime: 1.1, attack: 0.1 }); noise(d, t, 1.1, { gain: 0.03, type: 'bandpass', freq: 3000, q: 2 }); },
  boom: (d, t) => { noise(d, t, 1.1, { gain: 0.8, type: 'lowpass', freq: 900, to: 90 }); tone(d, t, 70, 0.5, { type: 'sine', gain: 0.7, to: 32, toTime: 0.4, release: 0.3 }); for (let k = 0; k < 7; k++) noise(d, t + 0.25 + Math.random() * 0.9, 0.04, { gain: 0.07, freq: 3500 }); },
  pop: (d, t) => { noise(d, t, 0.12, { gain: 0.35, type: 'bandpass', freq: 1400, q: 0.7 }); for (let k = 0; k < 5; k++) noise(d, t + 0.05 + Math.random() * 0.3, 0.02, { gain: 0.06, freq: 5000 }); },
  message: (d, t) => { tone(d, t, 740, 0.06, { type: 'sine', gain: 0.1 }); tone(d, t + 0.08, 990, 0.09, { type: 'sine', gain: 0.1 }); },
  horn: (d, t) => { tone(d, t, 415, 0.32, { type: 'square', gain: 0.1, cutoff: 1600, attack: 0.01, release: 0.05 }); tone(d, t, 494, 0.32, { type: 'square', gain: 0.1, cutoff: 1600, attack: 0.01, release: 0.05 }); },
};

// The horn of the car being driven sounds while its key is held; the motor hums with the speed.
let horn = null, motor = null;
export function setHorn(onNow) {
  if (!ctx || ctx.state !== 'running') return;
  if (onNow && !horn) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + 0.02);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1700;
    const oscs = [415, 494].map((fr) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr; o.connect(f); o.start(); return o; });
    f.connect(g); g.connect(sfxBus);
    horn = { g, oscs };
  } else if (!onNow && horn) {
    const h = horn; horn = null;
    h.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
    for (const o of h.oscs) o.stop(ctx.currentTime + 0.2);
  }
}
const engine = { speed: 0, throttle: 0, on: false };
export function setEngine(speedShare, throttle, onNow) { engine.speed = speedShare; engine.throttle = throttle; engine.on = onNow; }
function updateEngine(now) {
  if (!engine.on && !motor) return;
  if (!motor) {
    const g = ctx.createGain(); g.gain.value = 0.0001;
    const o = ctx.createOscillator(); o.type = 'triangle';
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 600; nf.Q.value = 0.5;
    const ng = ctx.createGain(); ng.gain.value = 0;
    o.connect(g); o2.connect(g); n.connect(nf); nf.connect(ng); ng.connect(sfxBus); g.connect(sfxBus);
    o.start(); o2.start(); n.start();
    motor = { g, o, o2, ng, nf };
  }
  const s = Math.abs(engine.speed);
  // an electric motor: a whine that climbs with the speed, and the tyres on the road
  motor.o.frequency.setTargetAtTime(140 + s * 520, now, 0.08);
  motor.o2.frequency.setTargetAtTime(70 + s * 260, now, 0.08);
  motor.g.gain.setTargetAtTime(engine.on ? 0.012 + 0.03 * s + 0.02 * Math.abs(engine.throttle) : 0.0001, now, 0.1);
  motor.ng.gain.setTargetAtTime(engine.on ? 0.05 * s : 0, now, 0.1);
  motor.nf.frequency.setTargetAtTime(400 + 900 * s, now, 0.1);
}

export function initAudio() {
  for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (master) master.gain.setTargetAtTime(volume(), ctx.currentTime, 0.05); });
  on('step', (run) => sfx('step', { run, gain: 0.8 }));
  on('jump', () => sfx('jump'));
  on('land', () => sfx('land'));
  Au.index = songAt(musicPos()); Au.song = SONGS[Au.index];
}
