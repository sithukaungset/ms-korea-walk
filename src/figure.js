// The body everyone shares: the walker, the DJ, the dancers and the people who join. A jointed figure of
// capsules, posed by code every frame: nothing here is recorded or key-framed by hand in a tool.
// The figure looks along +z; its left is +x. Heights are for a person of 1.74 m.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { clamp, lerp, smooth, wrapPi, TAU } from './core.js';

const HIP = 0.89;         // the hip joints above the soles
const LEG = 0.84;         // thigh + shin
const PI = Math.PI;

// The eight moves, in the order of the keys 1 to 8. `s` is the length of one round of the move in seconds
// at 120 beats a minute; with music playing the moves run at the music's tempo.
export const MOVES = [
  { id: 'backflip', name: 'Backflip', s: 2.0 },
  { id: 'headspin', name: 'Headspin', s: 4.4 },
  { id: 'freeze', name: 'Freeze', s: 3.4 },
  { id: 'cartwheel', name: 'Cartwheel', s: 2.6 },
  { id: 'moonwalk', name: 'Moonwalk', s: 4.0 },
  { id: 'robot', name: 'Robot', s: 4.0 },
  { id: 'floss', name: 'Floss', s: 3.0 },
  { id: 'toprock', name: 'Toprock', s: 4.0 },
];
export const EMOTES = ['hello', 'cheer', 'applaud', 'highfive'];
export const GROOVES = 4;

const CH = ['px', 'py', 'pz', 'prx', 'pry', 'prz', 'tx', 'ty', 'tz', 'hx', 'hy', 'hipy',
  'lf', 'lo', 'ly', 'le', 'rf', 'ro', 'ry', 're', 'Lf', 'Lo', 'Lk', 'Rf', 'Ro', 'Rk'];
const TURNS = new Set(['prx', 'pry', 'prz']);
const blank = () => Object.fromEntries(CH.map((k) => [k, 0]));

// ---------------------------------------------------------------- shared shapes and materials
let GEO = null;
function geos() {
  if (GEO) return GEO;
  const cap = (r, len, seg = 8) => { const g = new THREE.CapsuleGeometry(r, len, 3, seg); g.translate(0, -len / 2, 0); return g; };
  const torso = new THREE.CapsuleGeometry(0.15, 0.27, 4, 12);
  torso.scale(1.14, 1, 0.7); torso.translate(0, 0.25, 0);
  const hips = new THREE.SphereGeometry(0.15, 12, 8);
  hips.scale(1.1, 0.72, 0.74); hips.translate(0, -0.01, 0);
  const head = new THREE.SphereGeometry(0.108, 16, 12);
  head.scale(0.94, 1.1, 1);
  const cap2 = new THREE.SphereGeometry(0.116, 14, 8, 0, TAU, 0, PI * 0.56); // the top of the head: hair, or a cap
  cap2.scale(0.96, 1.1, 1.03);
  const foot = new THREE.BoxGeometry(0.095, 0.065, 0.25);
  foot.translate(0, -0.0125, 0.055);
  GEO = {
    upperArm: cap(0.047, 0.27), foreArm: cap(0.041, 0.25), hand: new THREE.SphereGeometry(0.05, 8, 6),
    thigh: cap(0.076, 0.43), shin: cap(0.057, 0.41), foot, torso, hips, head, hair: cap2,
    neck: new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8),
    bun: new THREE.SphereGeometry(0.058, 8, 6), curl: new THREE.SphereGeometry(0.062, 7, 5),
    long: new THREE.BoxGeometry(0.2, 0.3, 0.07), brim: new THREE.BoxGeometry(0.17, 0.016, 0.13),
  };
  return GEO;
}
const mats = new Map();
function mat(hex, rough = 0.85) {
  const key = hex + rough;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: 0 }));
  return mats.get(key);
}
// The head's skin carries the face: two eyes and a mouth, drawn where the sphere looks along +z.
function faceMat(skin) {
  const key = 'face' + skin;
  if (mats.has(key)) return mats.get(key);
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = skin; c.fillRect(0, 0, 256, 128);
  const cx = 64; // u = 0.25 is +z on a three.js sphere
  c.fillStyle = '#1d1a18';
  for (const s of [-1, 1]) { c.beginPath(); c.ellipse(cx + s * 11.5, 56, 3.4, 5, 0, 0, TAU); c.fill(); }
  c.strokeStyle = '#7a3d33'; c.lineWidth = 2.6; c.lineCap = 'round';
  c.beginPath(); c.arc(cx, 70, 9, 0.25 * PI, 0.75 * PI); c.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
  mats.set(key, m);
  return m;
}

// A look is four indexes into the lists of design.multiplayer.
export function cleanLook(look) {
  const M = D.g.multiplayer, l = look || {};
  const pick = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : 0);
  return { jacket: pick(l.jacket, M.jackets.length), skin: pick(l.skin, M.skins.length), hair: pick(l.hair, M.hair_styles.length), hairColor: pick(l.hairColor, M.hair_colors.length) };
}
export function randomLook(r = Math.random) {
  const M = D.g.multiplayer, n = (k) => Math.floor(r() * k);
  return { jacket: n(M.jackets.length), skin: n(M.skins.length), hair: n(M.hair_styles.length), hairColor: n(M.hair_colors.length) };
}

// ---------------------------------------------------------------- the figure
export class Figure {
  constructor(look) {
    const g = geos();
    this.group = new THREE.Group();
    this.pivot = new THREE.Group(); this.pivot.rotation.order = 'YXZ';
    this.hips = new THREE.Group();
    this.torso = new THREE.Group(); this.torso.rotation.order = 'YXZ';
    this.head = new THREE.Group(); this.head.position.set(0, 0.6, 0);
    this.group.add(this.pivot); this.pivot.add(this.hips, this.torso); this.torso.add(this.head);
    const mesh = (geo, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    this.m = { torso: mesh(g.torso, this.torso), hips: mesh(g.hips, this.hips), neck: mesh(g.neck, this.torso, 0, 0.55, 0), head: mesh(g.head, this.head, 0, 0.085, 0) };
    this.hair = new THREE.Group(); this.hair.position.set(0, 0.085, 0); this.head.add(this.hair);
    const limb = (parent, x, y, upper, lower, upperLen, order) => {
      const a = new THREE.Group(); a.position.set(x, y, 0); a.rotation.order = order; parent.add(a);
      const b = new THREE.Group(); b.position.set(0, -upperLen, 0); a.add(b);
      return { a, b, upper: mesh(upper, a), lower: mesh(lower, b) };
    };
    this.armL = limb(this.torso, 0.2, 0.46, g.upperArm, g.foreArm, 0.27, 'YXZ');
    this.armR = limb(this.torso, -0.2, 0.46, g.upperArm, g.foreArm, 0.27, 'YXZ');
    this.legL = limb(this.hips, 0.087, 0, g.thigh, g.shin, 0.43, 'XYZ');
    this.legR = limb(this.hips, -0.087, 0, g.thigh, g.shin, 0.43, 'XYZ');
    this.m.handL = mesh(g.hand, this.armL.b, 0, -0.29, 0); this.m.handR = mesh(g.hand, this.armR.b, 0, -0.29, 0);
    this.m.footL = mesh(g.foot, this.legL.b, 0, -0.41, 0); this.m.footR = mesh(g.foot, this.legR.b, 0, -0.41, 0);

    this.P = blank(); this.from = blank(); this.out = blank();
    this.blend = 1; this.key = 'idle';
    this.t = Math.random() * 10;    // a clock of its own, so that no two stand alike
    this.phase = 0;                 // the walk cycle
    // what the figure is doing; set by whoever owns it
    this.speed = 0; this.air = false; this.vy = 0; this.driving = false; this.steer = 0;
    this.move = -1; this.moveT = 0; this.loopMove = false;
    this.emote = null; this.emoteT = 0;
    this.groove = -1; this.dj = false;
    this.setLook(look);
  }

  setLook(look) {
    const M = D.g.multiplayer, l = (this.look = cleanLook(look)), g = geos();
    const jacket = mat(M.jackets[l.jacket]), skin = mat(M.skins[l.skin]), trousers = mat(M.trousers), shoes = mat(M.shoes, 0.6);
    this.m.torso.material = jacket; this.armL.upper.material = jacket; this.armR.upper.material = jacket; this.armL.lower.material = jacket; this.armR.lower.material = jacket;
    this.m.hips.material = trousers; for (const leg of [this.legL, this.legR]) { leg.upper.material = trousers; leg.lower.material = trousers; }
    this.m.neck.material = skin; this.m.handL.material = skin; this.m.handR.material = skin;
    this.m.head.material = faceMat(M.skins[l.skin]);
    this.m.footL.material = shoes; this.m.footR.material = shoes;
    // hair
    this.hair.clear();
    const style = M.hair_styles[l.hair], hm = mat(style === 'cap' ? M.jackets[l.jacket] : M.hair_colors[l.hairColor], 0.95);
    const add = (geo, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, hm); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; this.hair.add(m); return m; };
    const top = add(g.hair, 0, 0.004, -0.012);
    top.rotation.x = -0.32; // the hairline sits higher at the front
    if (style === 'long') add(g.long, 0, -0.12, -0.085);
    else if (style === 'bun') add(g.bun, 0, 0.1, -0.075);
    else if (style === 'curly') { top.scale.setScalar(1.08); for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU; add(g.curl, Math.cos(a) * 0.085, 0.06 + (k % 2) * 0.03, Math.sin(a) * 0.085 - 0.02); } add(g.curl, 0, 0.125, -0.01, 1.2, 1, 1.2); }
    else if (style === 'cap') { top.rotation.x = -0.12; add(g.brim, 0, 0.045, 0.14).rotation.x = 0.12; }
  }

  // Starts one of the eight moves. With loop it goes round until stopMove().
  playMove(i, loop = false) { this.move = i; this.moveT = 0; this.loopMove = loop; this.emote = null; }
  stopMove() { this.move = -1; }
  playEmote(name) { this.emote = name; this.emoteT = 0; this.move = -1; }

  // dt in seconds; beat: the music's beat count (a float) or null when no music is heard; rate: tempo / 120.
  update(dt, beat = null, rate = 1) {
    this.t += dt;
    const P = this.P;
    for (const k of CH) P[k] = 0;
    let key;
    if (this.driving) { key = 'drive'; drive(P, this.t, this.steer); }
    else if (this.move >= 0) {
      const mv = MOVES[this.move];
      this.moveT += dt * rate;
      if (this.moveT >= mv.s) { if (this.loopMove) this.moveT %= mv.s; else { this.move = -1; this.moveT = 0; } }
      if (this.move >= 0) { key = 'move' + this.move; DANCE[this.move](P, this.moveT, mv.s); }
    }
    if (!key && this.emote) {
      this.emoteT += dt;
      const len = D.g.fun.emotes[this.emote + '_s'] || 2.5;
      if (this.emoteT >= len) this.emote = null;
      else { key = 'emote' + this.emote; EMOTE[this.emote](P, this.emoteT, len); }
    }
    if (!key && this.dj) { key = 'dj'; djPose(P, beat == null ? this.t * 2 : beat, this.t); }
    if (!key && this.groove >= 0) { key = 'groove' + this.groove; GROOVE[this.groove % GROOVES](P, beat == null ? this.t * 2 : beat, this.t); }
    if (!key && this.air) { key = 'air'; airPose(P, this.vy); }
    if (!key) {
      const sp = Math.abs(this.speed);
      if (sp > 0.12) {
        key = 'walk';
        const W = D.g.player, run = smooth((sp - W.walk_mps * 1.15) / (W.sprint_mps - W.walk_mps * 1.15));
        this.phase += (this.speed * dt / lerp(1.45, 2.9, run)) * TAU;
        walkPose(P, this.phase, clamp(sp / 1.2, 0, 1), run);
      } else { key = 'idle'; idlePose(P, this.t); }
    }
    // a change of activity is eased over a fifth of a second, from wherever the body was
    if (key !== this.key) {
      for (const k of CH) this.from[k] = TURNS.has(k) ? wrapPi(this.out[k]) : this.out[k];
      this.blend = 0; this.key = key;
    }
    const O = this.out;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.2);
      const a = smooth(this.blend);
      for (const k of CH) O[k] = TURNS.has(k) ? this.from[k] + wrapPi(P[k] - this.from[k]) * a : lerp(this.from[k], P[k], a);
    } else for (const k of CH) O[k] = P[k];
    this.apply(O);
  }

  apply(O) {
    this.pivot.position.set(O.px, HIP + O.py, O.pz);
    this.pivot.rotation.set(O.prx, O.pry, O.prz);
    this.hips.rotation.y = O.hipy;
    this.torso.rotation.set(O.tx, O.ty, O.tz);
    this.head.rotation.set(O.hx, O.hy, 0);
    this.armL.a.rotation.set(-O.lf, -O.ly, O.lo); this.armL.b.rotation.x = -O.le;
    this.armR.a.rotation.set(-O.rf, O.ry, -O.ro); this.armR.b.rotation.x = -O.re;
    this.legL.a.rotation.set(-O.Lf, 0, O.Lo); this.legL.b.rotation.x = O.Lk;
    this.legR.a.rotation.set(-O.Rf, 0, -O.Ro); this.legR.b.rotation.x = O.Rk;
  }
}

// ---------------------------------------------------------------- poses
// Channels: px py pz (m) and prx pry prz move and turn the whole body about the hips; tx ty tz the trunk
// (tx > 0 leans forward); hx hy the head; for each arm (l, r): f swings it forward, o lifts it out sideways,
// y swings a lifted arm to the front, e bends the elbow; for each leg (L, R): f forward, o out, k bends the knee.

// Lowers the hips by d metres with the feet staying where they are.
function squat(P, d) {
  const f = Math.acos(clamp(1 - d / LEG, 0.2, 1));
  P.py -= d; P.Lf += f; P.Rf += f; P.Lk += 2 * f; P.Rk += 2 * f;
}
const pulse = (b) => Math.pow(0.5 + 0.5 * Math.cos(b * TAU), 2); // 1 on the beat, 0 between
const frac = (x) => x - Math.floor(x);

function idlePose(P, t) {
  const br = Math.sin(t * 1.6);
  P.py = 0.004 * br; P.tx = 0.015 * br; P.prz = 0.012 * Math.sin(t * 0.5);
  P.lo = P.ro = 0.07 + 0.01 * br; P.le = P.re = 0.14;
  P.lf = 0.03 * Math.sin(t * 0.8); P.rf = -P.lf;
  P.hy = 0.16 * Math.sin(t * 0.37) + 0.06 * Math.sin(t * 0.91); P.hx = 0.03 * Math.sin(t * 0.53);
}
function walkPose(P, ph, a, run) {
  const s = Math.sin(ph), swing = (0.5 + 0.42 * run) * a;
  P.Lf = swing * s + 0.1 * run; P.Rf = -swing * s + 0.1 * run;
  const kn = 0.85 + 0.75 * run;
  P.Lk = a * (0.1 + kn * Math.pow(Math.max(0, Math.cos(ph + 0.5)), 1.3));
  P.Rk = a * (0.1 + kn * Math.pow(Math.max(0, -Math.cos(ph + 0.5)), 1.3));
  const arm = (0.42 + 0.5 * run) * a;
  P.lf = -arm * s; P.rf = arm * s;
  P.le = 0.22 + 1.15 * run + 0.15 * a * Math.max(0, -s); P.re = 0.22 + 1.15 * run + 0.15 * a * Math.max(0, s);
  P.lo = P.ro = 0.08 + 0.05 * run;
  P.py = -0.018 * a - 0.03 * run + (0.02 + 0.035 * run) * a * Math.cos(ph * 2);
  P.tx = 0.04 * a + 0.2 * run; P.ty = -0.1 * a * s; P.hipy = 0.07 * a * s;
  P.hx = -0.1 * run; P.prz = 0.02 * a * s;
}
function airPose(P, vy) {
  const k = clamp(vy / 4, -1, 1);
  P.Lf = 0.3 + 0.2 * k; P.Rf = 0.12 + 0.1 * k; P.Lk = 0.6 + 0.3 * k; P.Rk = 0.4 + 0.2 * k;
  P.lf = P.rf = 1.2 + 0.9 * k; P.lo = P.ro = 0.35; P.le = P.re = 0.3; P.tx = 0.08;
}
function drive(P, t, steer) {
  P.py = -0.5; P.pz = -0.05;
  P.Lf = P.Rf = 1.32; P.Lk = P.Rk = 1.15; P.Lo = P.Ro = 0.1;
  P.tx = -0.12; P.lf = 0.95 + steer * 0.25; P.rf = 0.95 - steer * 0.25; P.le = P.re = 0.5; P.ly = P.ry = 0.2;
  P.hy = -steer * 0.3; P.prz = -steer * 0.04;
}

const EMOTE = {
  hello(P, t, len) {
    const e = smooth(Math.min(t / 0.3, (len - t) / 0.3, 1));
    idlePose(P, t);
    P.ro = lerp(P.ro, 2.45 + 0.32 * Math.sin(t * 11), e); P.re = lerp(P.re, 0.3, e);
    P.hy = 0; P.tz = 0.05 * e; P.hx = -0.05 * e;
  },
  cheer(P, t, len) {
    const e = smooth(Math.min(t / 0.25, (len - t) / 0.3, 1)), hop = Math.abs(Math.sin(t * 6.4));
    P.lo = P.ro = e * (2.55 + 0.2 * Math.sin(t * 12.8)); P.le = P.re = 0.25 * e;
    squat(P, e * 0.1 * (1 - hop)); P.py += e * 0.13 * hop;
    P.hx = -0.25 * e; P.tx = -0.05 * e;
  },
  applaud(P, t, len) {
    const e = smooth(Math.min(t / 0.25, (len - t) / 0.3, 1)), c = 0.5 + 0.5 * Math.sin(t * 15);
    P.lf = P.rf = 0.85 * e; P.le = P.re = 1.45 * e; P.ly = P.ry = e * (0.2 + 0.36 * c); P.lo = P.ro = 0.1;
    P.tx = 0.04 * e; P.hx = 0.05 * Math.sin(t * 3) * e; P.py = 0.006 * Math.sin(t * 15);
  },
  highfive(P, t, len) {
    const e = smooth(Math.min(t / 0.25, (len - t) / 0.35, 1));
    const slap = smooth((t - 0.7) / 0.14) * (1 - smooth((t - 0.95) / 0.4));
    P.rf = e * (2.75 - 0.75 * slap); P.ro = 0.22 * e; P.re = e * (0.55 - 0.45 * slap);
    P.lo = 0.1; P.le = 0.2; P.tx = 0.1 * slap * e; P.ty = -0.2 * slap * e; P.py = 0.03 * slap;
  },
};

// The eight moves. t runs from 0 to S (the move's length), then starts again.
const DANCE = [
  // 1 Backflip: crouch, throw the arms, turn over backwards in a tuck, land, arms out.
  (P, t, S) => {
    const u = t / S;
    if (u < 0.22) {
      const c = smooth(u / 0.22);
      squat(P, 0.3 * c); P.tx = 0.4 * c; P.lf = P.rf = -0.75 * c; P.le = P.re = 0.2;
    } else if (u < 0.7) {
      const a = (u - 0.22) / 0.48, tuck = Math.sin(PI * a), up = smooth(Math.min(1, a * 5)), land = smooth((a - 0.8) / 0.2);
      squat(P, 0.3 * (1 - up) + 0.34 * tuck + 0.2 * land);
      P.py += 0.34 * tuck + 4 * 1.05 * a * (1 - a);
      P.prx = -TAU * (a - Math.sin(TAU * a) / TAU * 0.35);
      P.tx = 0.4 * (1 - up) + 0.45 * tuck;
      const arms = lerp(-0.75, 2.9, up) - 1.9 * smooth((a - 0.25) / 0.2) * (1 - smooth((a - 0.75) / 0.2));
      P.lf = P.rf = lerp(arms, 0.5, land); P.lo = P.ro = 0.9 * land;
      P.le = P.re = 0.2 + 0.5 * tuck;
    } else if (u < 0.84) {
      const c = (u - 0.7) / 0.14; // the landing gives, then starts to rise
      squat(P, lerp(0.2, 0.1, c) + 0.14 * Math.sin(PI * c)); P.tx = 0.3 * Math.sin(PI * c); P.lo = P.ro = 0.9; P.lf = P.rf = 0.5 * (1 - c); P.le = P.re = 0.2;
    } else {
      const e = (u - 0.84) / 0.16;
      squat(P, 0.1 * (1 - e)); P.lo = P.ro = 0.9 + 1.6 * Math.sin(PI * e); P.le = P.re = 0.2; P.hx = -0.15 * Math.sin(PI * e);
    }
  },
  // 2 Headspin: down onto the head, five turns with the legs in a V, and up again.
  (P, t, S) => {
    const d = smooth(Math.min(t / 0.6, (S - t) / 0.6, 1));
    const sp = clamp((t - 0.6) / (S - 1.2), 0, 1);
    P.prx = PI * d; P.py = -0.085 * d - 0.3 * Math.sin(PI * d) * (d < 1 ? 1 : 0);
    P.pry = TAU * 5 * sp;
    P.lf = P.rf = 2.75 * d; P.lo = P.ro = 0.45 * d; P.le = P.re = 1.25 * d;
    P.Lo = P.Ro = d * (0.62 + 0.14 * Math.sin(t * 3.1)); P.Lk = P.Rk = 0.25 * d;
    P.Lf = d * 0.35 * Math.sin(t * 4.2); P.Rf = -P.Lf;
    P.tx = 0.5 * Math.sin(PI * d) * (d < 1 ? 1 : 0);
  },
  // 3 Freeze: over onto the right hand, the body held level, one leg kicked out; hold; back up.
  (P, t, S) => {
    const d = smooth(Math.min(t / 0.5, (S - t) / 0.6, 1)), w = Math.sin(t * 5.3) * 0.025;
    P.prz = d * (1.72 + w); P.py = -0.02 * d; P.px = 0.12 * d;
    P.ro = 1.72 * d; P.re = 0.05; P.lo = 0.5 * d; P.le = 1.1 * d; P.lf = 0.3 * d;
    P.Lo = 0.65 * d; P.Lk = 0.05; P.Rf = 0.75 * d; P.Rk = 1.7 * d; P.Ro = -0.1 * d;
    P.hy = -0.5 * d; P.tz = -0.12 * d;
  },
  // 4 Cartwheel: one to the right, and one back.
  (P, t, S) => {
    const half = S / 2, second = t >= half, s = clamp((second ? t - half : t) / (half - 0.12), 0, 1);
    const roll = TAU * (s - Math.sin(TAU * s) / TAU * 0.4), dir = second ? -1 : 1;
    const e = smooth(Math.min(s / 0.12, (1 - s) / 0.12, 1));
    P.prz = dir * roll; P.px = second ? -1.75 * (1 - s) : -1.75 * s;
    P.py = 0.13 * Math.pow(Math.sin(roll / 2), 2);
    P.lo = P.ro = lerp(0.1, 2.75, e); P.Lo = P.Ro = 0.55 * e; P.le = P.re = 0.1;
  },
  // 5 Moonwalk: the steps of a walk while the body slides the other way; a turn; and back.
  (P, t, S) => {
    const q = S / 10; // slide 4q, turn q, slide 4q, turn q
    const seg = t < 4 * q ? 0 : t < 5 * q ? 1 : t < 9 * q ? 2 : 3;
    const slide = seg === 0 ? t / (4 * q) : seg === 2 ? (t - 5 * q) / (4 * q) : 1;
    const turn = seg === 1 ? smooth((t - 4 * q) / q) : seg === 3 ? smooth((t - 9 * q) / q) : 0;
    P.pz = seg < 2 ? -1.5 * slide : -1.5 * (1 - slide);
    P.pry = (seg >= 2 ? PI : 0) + turn * PI;
    if (seg === 0 || seg === 2) {
      const ph = slide * TAU * 4, s = Math.sin(ph);
      P.Lf = 0.34 * s; P.Rf = -0.34 * s;
      P.Lk = 0.08 + 0.75 * Math.pow(Math.max(0, Math.cos(ph + 0.5)), 1.3); P.Rk = 0.08 + 0.75 * Math.pow(Math.max(0, -Math.cos(ph + 0.5)), 1.3);
      P.py = -0.02 + 0.012 * Math.cos(ph * 2);
      P.lf = -0.22 * s; P.rf = 0.22 * s; P.le = P.re = 0.55;
    } else { P.py = 0.05 * Math.sin(PI * turn); P.le = P.re = 1.3; P.lf = P.rf = 0.3; P.rf += seg === 3 ? 1.5 * Math.sin(PI * turn) : 0; }
    P.tx = 0.1; P.hx = 0.28; P.lo = P.ro = 0.12;
  },
  // 6 Robot: four stiff poses, snapped to on each beat, with a shudder as each one stops.
  (P, t, S) => {
    const b = (t / S) * 8, k = Math.floor(b) % 4, f = frac(b), a = smooth(Math.min(1, f / 0.22));
    const K = [
      { lf: 1.57, le: 1.57, re: 1.57, ty: 0.5, hy: -0.6 },
      { rf: 1.57, re: 1.57, le: 1.57, ty: -0.5, hy: 0.6 },
      { lo: 1.57, ro: 1.57, le: 1.57, tx: 0.3, hx: 0.2 },
      { lf: 1.57, rf: 1.57, hy: 0.7, sq: 0.07 },
    ];
    const A = K[(k + 3) % 4], B = K[k], jit = 0.05 * Math.sin(f * 44) * Math.exp(-f * 11);
    for (const key of ['lf', 'le', 'rf', 're', 'lo', 'ro', 'tx', 'ty', 'hx', 'hy']) P[key] = lerp(A[key] || 0, B[key] || 0, a) + (key === 'hx' || key === 'tx' ? 0 : jit);
    squat(P, lerp(A.sq || 0, B.sq || 0, a) + 0.01);
    P.lo += 0.06; P.ro += 0.06;
  },
  // 7 Floss: straight arms swung from side to side, the hips going the other way, one arm passing in
  // front of the body and the other behind, changing over on every swing.
  (P, t) => {
    const n = t * 3.4, k = Math.floor(n), f = frac(n), a = smooth(Math.min(1, f / 0.55));
    const side = (i) => (i % 2 ? 1 : -1), front = (i) => ((i >> 1) % 2 ? 1 : -1);
    const s = lerp(side(k - 1), side(k), a), fb = lerp(front(k - 1), front(k), a);
    P.lo = 0.5 * s + 0.08; P.ro = -0.5 * s + 0.08; P.lf = 0.4 * fb; P.rf = -0.4 * fb; P.le = P.re = 0.06;
    P.px = -0.075 * s; P.prz = 0.05 * s; P.tz = -0.1 * s; P.hipy = 0.12 * s * fb;
    squat(P, 0.035 + 0.015 * Math.sin(PI * a)); P.hx = 0.05;
  },
  // 8 Toprock: a step across on each beat, the arms opening on the step and crossing as the foot comes home.
  (P, t, S) => {
    const b = (t / S) * 8, k = Math.floor(b), f = frac(b), e = Math.sin(PI * f), left = k % 2 === 0;
    const F = 0.6 * e, O = -0.28 * e, K2 = 0.25 * e;
    if (left) { P.Lf = F; P.Lo = O; P.Lk = K2; P.Rk = 0.3 * e; P.Rf = 0.08 * e; } else { P.Rf = F; P.Ro = O; P.Rk = K2; P.Lk = 0.3 * e; P.Lf = 0.08 * e; }
    P.py = -0.045 * e + 0.02 * Math.abs(Math.cos(PI * f));
    P.lo = P.ro = 0.2 + 1.05 * e; P.le = P.re = 0.9 - 0.6 * e; P.ly = P.ry = 0.75 * (1 - e); P.lf = P.rf = 0.45 * (1 - e) + 0.1;
    P.ty = (left ? 0.38 : -0.38) * e; P.tx = -0.07 * e; P.hy = -P.ty * 0.5; P.hipy = -P.ty * 0.4;
  },
];

// What the crowd does to the music. b is the beat count, so that everyone moves on the same beat.
const GROOVE = [
  (P, b) => { // bounce, one fist in the air
    const p = pulse(b);
    squat(P, 0.03 + 0.075 * p);
    P.rf = 2.5 + 0.35 * p; P.re = 0.95 - 0.5 * p; P.ro = 0.15; P.lf = 0.35; P.le = 0.9; P.lo = 0.15;
    P.ty = 0.12 * Math.sin(b * PI); P.hx = 0.12 * p;
  },
  (P, b) => { // two-step, side to side
    const s = Math.sin(b * PI / 2), st = Math.sin(b * PI), p = pulse(b);
    P.px = 0.2 * s; P.prz = -0.05 * s; squat(P, 0.03 + 0.04 * p);
    P.Lo += 0.14 * Math.max(0, s); P.Ro += 0.14 * Math.max(0, -s);
    P.le = P.re = 1.35; P.lf = 0.35 + 0.3 * st; P.rf = 0.35 - 0.3 * st; P.lo = P.ro = 0.22;
    P.ty = 0.2 * st; P.hy = 0.15 * s;
  },
  (P, b) => { // both hands up, swaying
    const s = Math.sin(b * PI / 2), p = pulse(b);
    P.lo = 2.6 + 0.3 * s; P.ro = 2.6 - 0.3 * s; P.le = P.re = 0.25; P.tz = -0.1 * s; P.px = 0.05 * s;
    squat(P, 0.02 + 0.045 * p); P.hx = -0.12;
  },
  (P, b) => { // clapping on the beat
    const p = pulse(b + 0.5), on = pulse(b);
    P.lf = P.rf = 1.0; P.le = P.re = 1.4; P.ly = P.ry = 0.14 + 0.44 * on; P.lo = P.ro = 0.1;
    squat(P, 0.025 + 0.05 * p); P.ty = 0.1 * Math.sin(b * PI / 2); P.hx = 0.08 * on;
  },
];
function djPose(P, b, t) {
  const p = pulse(b), bar = Math.floor(b / 8) % 2;
  squat(P, 0.02 + 0.04 * p);
  P.tx = 0.16 + 0.05 * p; P.hx = 0.1 + 0.16 * p;
  P.lf = 0.62; P.le = 0.62; P.ly = 0.25 + 0.1 * Math.sin(t * 2.1); P.lo = 0.12; // a hand on the deck
  if (bar) { P.rf = 2.6 + 0.3 * p; P.re = 0.5 - 0.3 * p; P.ro = 0.2; }                 // the other in the air
  else { P.rf = 0.62; P.re = 0.66; P.ry = 0.25 + 0.12 * Math.sin(t * 2.7 + 1); P.ro = 0.12; } // or on the other deck
}
