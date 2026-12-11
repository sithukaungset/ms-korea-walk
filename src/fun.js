// The things to do besides walking: the eight moves, waves and high fives, fireworks from Tower A's roof,
// paper planes, the football, the hunt for twelve logos, and photo mode. All invented for the game (design.fun).
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R, render } from './engine.js';
import { reserved } from './world.js';
import { labelTexture } from './build.js';
import { pushOut, firstHit } from './collide.js';
import { $, G, DEG, TAU, clamp, lerp, rng, dirX, dirZ, yawOf, headingOf, on, emit, hint, show, el, Settings, isTouch } from './core.js';
import { Pl } from './player.js';
import { MOVES, EMOTES } from './figure.js';
import { sfx } from './audio.js';
import { award } from './ach.js';
import { DJ, stopDance } from './dj.js';
import { Cars } from './car.js';

export const Fun = { ball: null, tiles: [], found: 0, fireworksReadyAt: 0 };
const probe = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
const timers = []; // things to do a little later: { at, fn }
const later = (s, fn) => timers.push({ at: G.now + s, fn });
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

// ================================================================ sparks: fireworks and confetti
// One set of points for all of them. Sizes are in metres; colours are given as they should look on screen.
const CAP = 5200;
const S = { n: 0, p: new Float32Array(CAP * 3), v: new Float32Array(CAP * 3), c: new Float32Array(CAP * 4), s: new Float32Array(CAP), life: new Float32Array(CAP), max: new Float32Array(CAP), grav: new Float32Array(CAP), drag: new Float32Array(CAP), size: new Float32Array(CAP), kind: new Uint8Array(CAP), mesh: null };
const ROUND = 0, SQUARE = 1, TWINKLE = 2;
function initSparks() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(S.p, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('pcolor', new THREE.BufferAttribute(S.c, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('psize', new THREE.BufferAttribute(S.s, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { scale: { value: 700 } }, transparent: true, depthWrite: false,
    vertexShader: 'attribute float psize; attribute vec4 pcolor; uniform float scale; varying vec4 vc; varying float sq;\nvoid main() { vc = pcolor; sq = psize < 0.0 ? 1.0 : 0.0; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.5, abs(psize) * scale / max(0.1, -mv.z)); }',
    fragmentShader: 'varying vec4 vc; varying float sq;\nvoid main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); float a = sq > 0.5 ? 1.0 : smoothstep(0.25, 0.07, r); if (a < 0.02) discard; gl_FragColor = vec4(vc.rgb, vc.a * a); }',
  });
  S.mesh = new THREE.Points(geo, mat);
  S.mesh.frustumCulled = false; S.mesh.renderOrder = 5; S.mesh.name = 'sparks';
  R.scene.add(S.mesh);
}
function spark(x, y, z, vx, vy, vz, col, size, life, grav, drag, kind = ROUND) {
  if (S.n >= CAP) return;
  const i = S.n++;
  S.p[i * 3] = x; S.p[i * 3 + 1] = y; S.p[i * 3 + 2] = z;
  S.v[i * 3] = vx; S.v[i * 3 + 1] = vy; S.v[i * 3 + 2] = vz;
  S.c[i * 4] = col[0]; S.c[i * 4 + 1] = col[1]; S.c[i * 4 + 2] = col[2]; S.c[i * 4 + 3] = 1;
  S.size[i] = size; S.life[i] = life; S.max[i] = life; S.grav[i] = grav; S.drag[i] = drag; S.kind[i] = kind;
}
const size2 = new THREE.Vector2();
function updateSparks(dt) {
  if (!S.n) { if (S.mesh.geometry.drawRange.count) S.mesh.geometry.setDrawRange(0, 0); return; }
  for (let i = 0; i < S.n; i++) {
    S.life[i] -= dt;
    if (S.life[i] <= 0 || S.p[i * 3 + 1] < 0) { // the last one takes its place
      const j = --S.n;
      if (i !== j) {
        for (let k = 0; k < 3; k++) { S.p[i * 3 + k] = S.p[j * 3 + k]; S.v[i * 3 + k] = S.v[j * 3 + k]; }
        for (let k = 0; k < 4; k++) S.c[i * 4 + k] = S.c[j * 4 + k];
        S.size[i] = S.size[j]; S.life[i] = S.life[j]; S.max[i] = S.max[j]; S.grav[i] = S.grav[j]; S.drag[i] = S.drag[j]; S.kind[i] = S.kind[j];
      }
      i--; continue;
    }
    const k = Math.exp(-S.drag[i] * dt);
    S.v[i * 3] *= k; S.v[i * 3 + 1] = S.v[i * 3 + 1] * k - S.grav[i] * dt; S.v[i * 3 + 2] *= k;
    S.p[i * 3] += S.v[i * 3] * dt; S.p[i * 3 + 1] += S.v[i * 3 + 1] * dt; S.p[i * 3 + 2] += S.v[i * 3 + 2] * dt;
    const left = S.life[i] / S.max[i], kind = S.kind[i];
    let a = Math.min(1, left * 3.2);
    if (kind === TWINKLE) a *= 0.55 + 0.45 * Math.sin(S.life[i] * 38 + i);
    S.c[i * 4 + 3] = a;
    S.s[i] = kind === SQUARE ? -S.size[i] * (0.6 + 0.4 * Math.abs(Math.sin(S.life[i] * 9 + i))) : S.size[i] * (0.55 + 0.45 * left);
  }
  const g = S.mesh.geometry;
  g.attributes.position.needsUpdate = true; g.attributes.pcolor.needsUpdate = true; g.attributes.psize.needsUpdate = true;
  g.setDrawRange(0, S.n);
  R.renderer.getDrawingBufferSize(size2);
  S.mesh.material.uniforms.scale.value = size2.y / (2 * Math.tan((R.camera.fov * DEG) / 2));
}

function confetti(x, y, z) {
  const cols = D.g.sign.logo_colors.map(rgb), n = D.g.fun.high_five.confetti;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * TAU, up = 2.2 + Math.random() * 3.4, out = 0.5 + Math.random() * 2.2;
    spark(x, y, z, Math.cos(a) * out, up, Math.sin(a) * out, cols[k % cols.length], 0.075, 1.5 + Math.random() * 1.1, 6.5, 2.4, SQUARE);
  }
}

// ---------------------------------------------------------------- fireworks
let showNow = null;
function startShow(seed) {
  const F = D.g.fun.fireworks, r = rng(seed), A = D.towers[0];
  const roof = A.height_m + 2, [cx, cz] = A.center_xz, n = r.int(F.shells[0], F.shells[1]);
  const shells = [];
  for (let k = 0; k < n; k++) {
    const finale = k >= n - 3;
    shells.push({
      at: finale ? F.length_s - 4.2 + r.range(0, 1.3) : (k / Math.max(1, n - 3)) * (F.length_s - 7) + r.range(0, 1.2),
      x: cx + r.range(-F.spread_m, F.spread_m), z: cz + r.range(-F.spread_m, F.spread_m),
      top: roof + r.range(F.burst_above_roof_m[0], F.burst_above_roof_m[1]) + (finale ? 6 : 0), radius: r.range(F.burst_radius_m[0], F.burst_radius_m[1]) * (finale ? 1.15 : 1),
      col: rgb(r.pick(F.colors)), col2: rgb(r.pick(F.colors)), type: finale ? k % 3 : r.int(0, 3), seed: r.int(1, 1e9), state: 0, t: 0,
    });
  }
  showNow = { t: 0, shells, from: [cx, roof, cz], length: F.length_s + 4 };
  Fun.fireworksReadyAt = G.now + F.cooldown_s;
}
function burst(s) {
  const r = rng(s.seed), q = { low: 0.45, medium: 0.7, high: 1, ultra: 1.3 }[G.quality] || 1;
  const white = [1, 0.97, 0.88], gold = [1, 0.78, 0.3];
  spark(s.x, s.top, s.z, 0, 0, 0, white, 16, 0.2, 0, 0);
  const star = (dx, dy, dz, speed, col, life, size, grav, drag, kind) => spark(s.x, s.top, s.z, dx * speed, dy * speed, dz * speed, col, size, life, grav, drag, kind);
  const ball = (n, radius, col, col2, life, size, grav = 2.6, drag = 1.5, kind = ROUND) => {
    for (let k = 0; k < n; k++) {
      const u = r.range(-1, 1), a = r.range(0, TAU), w = Math.sqrt(1 - u * u);
      star(w * Math.cos(a), u, w * Math.sin(a), radius * drag * r.range(0.86, 1.05), col2 && k % 2 ? col2 : col, life * r.range(0.8, 1.1), size, grav, drag, kind);
    }
  };
  if (s.type === 0) ball(Math.round(180 * q), s.radius, s.col, null, 2.4, 2.3);
  else if (s.type === 1) { ball(Math.round(150 * q), s.radius, s.col, s.col2, 2.4, 2.3); ball(Math.round(50 * q), s.radius * 0.45, white, null, 1.5, 1.6, 2.6, 1.5, TWINKLE); }
  else if (s.type === 2) { // a ring, tilted, with a small ball inside
    const tilt = r.range(0.3, 1.1), turn = r.range(0, TAU), n = Math.round(110 * q);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU, x0 = Math.cos(a), z0 = Math.sin(a), y1 = -z0 * Math.sin(tilt), z1 = z0 * Math.cos(tilt);
      star(x0 * Math.cos(turn) - z1 * Math.sin(turn), y1, x0 * Math.sin(turn) + z1 * Math.cos(turn), s.radius * 1.5, s.col, 2.4, 2.4, 2.2, 1.5);
    }
    ball(Math.round(60 * q), s.radius * 0.4, s.col2, null, 1.8, 1.9);
  } else ball(Math.round(200 * q), s.radius * 0.9, gold, null, 3.3, 1.8, 4.2, 1.1, TWINKLE); // a willow
  sfx(s.type === 3 ? 'pop' : 'boom', { at: { x: s.x, y: s.top, z: s.z }, far: true, sound: true, gain: 0.9 });
}
// While the rockets fly the afternoon is turned down, so that they show against the sky (the sparks keep their own light).
let dusk = 0;
function updateDusk(dt) {
  const want = showNow && showNow.t < showNow.length - 2.5 ? 1 : 0;
  if (dusk === want) return;
  dusk = want ? Math.min(1, dusk + dt / 1.4) : Math.max(0, dusk - dt / 2.5);
  const e = dusk * dusk * (3 - 2 * dusk);
  R.renderer.toneMappingExposure = D.g.look.exposure * (1 - D.g.fun.fireworks.dusk * e);
}
function updateShow(dt) {
  const sh = showNow;
  updateDusk(dt);
  if (!sh) return;
  sh.t += dt;
  const RISE = 1.5;
  for (const s of sh.shells) {
    if (s.state === 2 || sh.t < s.at) continue;
    if (s.state === 0) { s.state = 1; s.t = 0; sfx('whistle', { at: { x: sh.from[0], y: sh.from[1], z: sh.from[2] }, far: true, gain: 0.7 }); }
    s.t += dt;
    const k = Math.min(1, s.t / RISE), e = 1 - (1 - k) * (1 - k); // the rocket slows as it climbs
    const x = lerp(sh.from[0], s.x, k), y = lerp(sh.from[1], s.top, e), z = lerp(sh.from[2], s.z, k);
    spark(x, y, z, (Math.random() - 0.5) * 1.5, -3 - Math.random() * 3, (Math.random() - 0.5) * 1.5, [1, 0.8, 0.45], 0.9, 0.5 + Math.random() * 0.3, 2, 1);
    if (k >= 1) { s.state = 2; burst(s); }
  }
  if (sh.t > sh.length) showNow = null;
}
function askFireworks() {
  if (showNow) { hint('The fireworks are in the sky: look up at Tower A'); return; }
  const wait = Fun.fireworksReadyAt - G.now;
  if (wait > 0) { hint(`The next fireworks are ready in ${Math.ceil(wait)} s`); return; }
  if (G.online) { emit('net-send', { t: 'fw' }); return; }
  startShow((Math.random() * 4294967295) >>> 0);
  award('fireworks');
  hint('Fireworks from the roof of Tower A', 3);
}

// ================================================================ moves and waves
let shownMove = -2;
function doMove(i) {
  if (Pl.car) { hint('Get out of the car to dance'); return; }
  if (!Pl.onGround || !MOVES[i]) return;
  stopDance();
  Pl.fig.playMove(i);
  award('move');
  const done = new Set(Settings.v.moves || []);
  if (!done.has(i)) { done.add(i); Settings.set('moves', [...done]); }
  if (done.size >= MOVES.length) award('moves');
}
function doEmote(name) {
  if (Pl.car || !EMOTES.includes(name)) return;
  if (!Pl.onGround) return;
  stopDance();
  Pl.fig.playEmote(name);
  if (name === 'applaud') for (let k = 0; k < 7; k++) later(0.35 + k * 0.36, () => { if (Pl.fig.emote === 'applaud') sfx('slap', { gain: 0.35 }); });
  if (name === 'highfive') highFive();
}
function highFive() {
  const H = D.g.fun.high_five;
  let best = null, bd = 1e9;
  for (const p of DJ.people) { const d = Math.hypot(p.x - Pl.x, p.z - Pl.z); if (p.kind !== 'dj' && p.fig.group.visible && d < H.crowd_reach_m && d < bd) { bd = d; best = { x: p.x, z: p.z, npc: p }; } }
  for (const o of G.others || []) { const d = Math.hypot(o.x - Pl.x, o.z - Pl.z); if (!o.car && d < H.reach_m && d < bd) { bd = d; best = { x: o.x, z: o.z, other: o }; } }
  if (G.online) emit('net-send', { t: 'five' });
  if (!best) return;
  Pl.heading = headingOf(best.x - Pl.x, best.z - Pl.z);
  if (best.npc) { const p = best.npc; p.face = headingOf(Pl.x - p.x, Pl.z - p.z); p.busy = G.now + D.g.fun.emotes.highfive_s; p.fig.playEmote('highfive'); }
  celebrate(best.x, best.z);
}
function celebrate(x, z) {
  const mx = (Pl.x + x) / 2, mz = (Pl.z + z) / 2;
  later(0.5, () => { confetti(mx, 1.78, mz); sfx('slap', { gain: 0.9 }); award('five'); });
}

// ================================================================ paper planes
const planes = [];
let planeGeo = null, planeMat = null, planeNext = 0;
const TRIM = 4.5, LIFT_EXTRA = 0.1, DRAG_EXTRA = 0.25; // tried out so that a throw from standing glides about 11 m and one from a running jump over 30
function throwPlane() {
  const P = D.g.fun.planes;
  if (G.now < planeNext) return;
  planeNext = G.now + 0.45;
  if (!planeGeo) {
    // a dart: two wings and a keel, nose along +z
    const v = [0, 0, 0.17, 0.1, 0.012, -0.14, 0.012, 0, -0.14, 0, 0, 0.17, -0.012, 0, -0.14, -0.1, 0.012, -0.14, 0, 0, 0.17, 0, 0, -0.14, 0, -0.035, -0.14];
    planeGeo = new THREE.BufferGeometry();
    planeGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    planeGeo.computeVertexNormals();
    planeMat = new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 0.9, side: THREE.DoubleSide });
  }
  let p = planes.find((q) => !q.live && !q.mesh.visible);
  if (!p) {
    if (planes.length < P.max) { p = { mesh: new THREE.Mesh(planeGeo, planeMat) }; p.mesh.castShadow = true; p.mesh.scale.setScalar(1.5); R.scene.add(p.mesh); planes.push(p); }
    else p = planes.reduce((a, b) => (a.born < b.born ? a : b)); // the oldest is picked up and thrown again
  }
  const body = Pl.car || Pl, h = body.heading, own = Pl.car ? Pl.car.speed : Math.max(0, Pl.speed);
  Object.assign(p, {
    live: true, born: G.now, x: Pl.x + dirX(h) * 0.45 - dirZ(h) * 0.25, y: Pl.y + (Pl.car ? 1.7 : 1.55), z: Pl.z + dirZ(h) * 0.45 + dirX(h) * 0.25,
    h, hs: P.throw_mps + own, vy: 1.2 + Math.max(0, Pl.vy) * 0.5, curl: (Math.random() - 0.5) * 0.22, from: [Pl.x, Pl.z], rest: 0, roll: 0, mine: true,
  });
  p.mesh.visible = true;
  if (!Pl.car && Pl.fig.move < 0) Pl.fig.playEmote('hello');
  sfx('whoosh', { gain: 0.7 });
}
function updatePlanes(dt) {
  const glide = D.g.fun.planes.glide_ratio;
  for (const p of planes) {
    if (!p.mesh.visible) continue;
    if (!p.live) { p.rest += dt; if (p.rest > 25) p.mesh.visible = false; continue; }
    const v = Math.hypot(p.hs, p.vy) || 1e-6, q = (v / TRIM) ** 2;
    const lift = 9.81 * (q < 1 ? q : Math.min(1 + LIFT_EXTRA * (q - 1), 2.4)), drag = (9.81 / glide) * (q < 1 ? q : 1 + DRAG_EXTRA * (q - 1));
    p.hs += ((-p.vy / v) * lift - (p.hs / v) * drag) * dt;
    p.vy += ((p.hs / v) * lift - (p.vy / v) * drag - 9.81) * dt;
    if (p.hs < 0.4) p.hs = 0.4;
    p.h += p.curl * dt;
    const nx = p.x + dirX(p.h) * p.hs * dt, nz = p.z + dirZ(p.h) * p.hs * dt;
    // a wall stops it: it drops where it met it
    if (firstHit(p.x, p.z, nx, nz, p.y, 0.05) < 1) { p.hs = 0.4; p.vy = Math.min(p.vy, -1.5); p.curl = 2.5; } else { p.x = nx; p.z = nz; }
    p.y += p.vy * dt;
    p.roll = lerp(p.roll, clamp(p.curl * 1.6, -0.5, 0.5), 1 - Math.exp(-3 * dt));
    if (p.y <= 0.03 || Math.abs(p.x) > D.half + 40 || Math.abs(p.z) > D.half + 40) {
      p.y = 0.03; p.live = false; p.rest = 0;
      const d = Math.hypot(p.x - p.from[0], p.z - p.from[1]);
      if (p.mine) {
        if (d >= 30) award('plane');
        hint(`Paper plane: ${Math.round(d)} m${d < 30 ? '. A running jump carries one further.' : ''}`, 3);
      }
      p.mesh.rotation.set(0, yawOf(p.h), 0.12, 'YXZ');
    } else {
      p.mesh.rotation.set(-Math.atan2(p.vy, p.hs), yawOf(p.h), p.roll, 'YXZ');
    }
    p.mesh.position.set(p.x, p.y, p.z);
  }
}

// ================================================================ the football
const BALL_G = 9.81;
function makeBall() {
  const B = D.g.fun.ball, r = B.diameter_m / 2;
  const tex = labelTexture(256, 128, (c, w, h) => {
    c.fillStyle = '#f7f7f4'; c.fillRect(0, 0, w, h); c.fillStyle = '#1c1e22';
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { c.beginPath(); c.arc((i + (j % 2) * 0.5) * (w / 6) + 12, (j + 0.5) * (h / 4), 11, 0, TAU); c.fill(); }
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
  mesh.castShadow = true; mesh.name = 'football';
  R.scene.add(mesh);
  Fun.ball = { x: B.home.x, y: r, z: B.home.z, vx: 0, vy: 0, vz: 0, r, mesh, moving: false, kick: null, sentAt: 0, mine: false };
  mesh.position.set(B.home.x, r, B.home.z);
}
function resetBall() { const b = Fun.ball, B = D.g.fun.ball; if (!b) return; Object.assign(b, { x: B.home.x, y: b.r, z: B.home.z, vx: 0, vy: 0, vz: 0, moving: false, kick: null }); b.mesh.position.set(b.x, b.y, b.z); }
function sendBall(force = false) {
  const b = Fun.ball;
  if (!G.online || (!force && G.now - b.sentAt < 0.14)) return;
  b.sentAt = G.now;
  const q = (v) => Math.round(v * 100) / 100;
  emit('net-send', { t: 'ball', p: [q(b.x), q(b.y), q(b.z)], v: [q(b.vx), q(b.vy), q(b.vz)] });
}
function kick() {
  const b = Fun.ball, B = D.g.fun.ball;
  if (!b || Pl.car) return;
  const d = Math.hypot(b.x - Pl.x, b.z - Pl.z);
  if (d > B.kick_reach_m || b.y > 1.4) { hint(d > 12 ? 'The football lies on the plaza, near the Microsoft sign' : 'Go nearer the ball to kick it'); return; }
  const h = Pl.heading, v = B.kick_mps + Math.max(0, Pl.speed) * 0.6;
  b.vx = dirX(h) * v; b.vz = dirZ(h) * v; b.vy = B.kick_up_mps; b.moving = true; b.mine = true;
  b.kick = { x: b.x, z: b.z };
  sfx('thud');
  sendBall(true);
}
const axis = new THREE.Vector3();
function updateBall(dt) {
  const b = Fun.ball, B = D.g.fun.ball;
  if (!b) return;
  const onFoot = !Pl.car;
  // feet: walking into the ball rolls it along
  if (onFoot && b.y < 0.7 && Pl.y < 0.5) {
    const dx = b.x - Pl.x, dz = b.z - Pl.z, d = Math.hypot(dx, dz), reach = D.g.player.radius_m + b.r;
    if (d < reach && d > 1e-4) {
      const nx = dx / d, nz = dz / d, into = Pl.speed * (dirX(Pl.heading) * nx + dirZ(Pl.heading) * nz);
      b.x = Pl.x + nx * reach; b.z = Pl.z + nz * reach;
      if (into > 0.2) { const v = into * 1.25 + 0.5; b.vx = nx * v; b.vz = nz * v; b.moving = true; b.mine = true; b.kick = null; if (into > 2) sfx('bounce', { gain: 0.6 }); sendBall(); }
    }
  }
  // cars knock it away
  for (const car of Cars.list) {
    if (Math.abs(car.speed) < 0.5 || Math.hypot(car.x - b.x, car.z - b.z) > 4 || b.y > 1.5) continue;
    const fx = dirX(car.heading), fz = dirZ(car.heading);
    for (const k of [-1.2, 0, 1.2]) {
      const cx = car.x + fx * k, cz = car.z + fz * k, dx = b.x - cx, dz = b.z - cz, d = Math.hypot(dx, dz), reach = 0.95 + b.r;
      if (d < reach && d > 1e-4) { const v = Math.abs(car.speed) * 1.15 + 1; b.x = cx + (dx / d) * reach; b.z = cz + (dz / d) * reach; b.vx = (dx / d) * v; b.vz = (dz / d) * v; b.vy = 1.6; b.moving = true; b.kick = null; if (car === Pl.car) { b.mine = true; sendBall(); } sfx('thud', { at: b, gain: 0.7 }); }
    }
  }
  if (!b.moving) return;
  const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vz) * dt) / 0.08)), h = dt / steps;
  for (let s = 0; s < steps; s++) {
    b.vy -= BALL_G * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    if (b.y <= b.r) {
      b.y = b.r;
      if (b.vy < -0.9) { b.vy = -b.vy * B.restitution; b.vx *= 0.84; b.vz *= 0.84; sfx('bounce', { at: b, gain: clamp(b.vy / 4, 0.15, 0.8) }); }
      else { // rolling
        b.vy = 0;
        const sp = Math.hypot(b.vx, b.vz), slow = 1.5 * h;
        if (sp <= slow) { b.vx = b.vz = 0; } else { b.vx -= (b.vx / sp) * slow; b.vz -= (b.vz / sp) * slow; }
      }
    }
    pushOut(b.x, b.z, b.r, probe, b.y - b.r + 0.02);
    if (probe.hit) {
      const into = b.vx * probe.nx + b.vz * probe.nz;
      b.x = probe.x; b.z = probe.z;
      if (into < 0) { b.vx -= (1 + B.restitution) * into * probe.nx; b.vz -= (1 + B.restitution) * into * probe.nz; if (into < -1.5) sfx('bounce', { at: b, gain: clamp(-into / 8, 0.15, 0.8) }); }
    }
    const lim = D.half - 1;
    if (Math.abs(b.x) > lim) { b.x = clamp(b.x, -lim, lim); b.vx = -b.vx * 0.5; }
    if (Math.abs(b.z) > lim) { b.z = clamp(b.z, -lim, lim); b.vz = -b.vz * 0.5; }
  }
  const sp = Math.hypot(b.vx, b.vz);
  if (sp > 0.01) { axis.set(b.vz / sp, 0, -b.vx / sp); b.mesh.rotateOnWorldAxis(axis, (sp * dt) / b.r); }
  b.mesh.position.set(b.x, b.y, b.z);
  if (sp < 0.02 && b.y <= b.r + 0.001 && Math.abs(b.vy) < 0.05) {
    b.moving = false;
    if (b.kick && b.mine) {
      const d = Math.hypot(b.x - b.kick.x, b.z - b.kick.z);
      if (d >= 25) award('kick');
      hint(`Kick: ${Math.round(d)} m`, 2.5);
    }
    b.kick = null;
    if (b.mine) sendBall(true);
  }
}

// ================================================================ the logo hunt
// Where a walker can get to from the start: a flood over a grid of two-metre cells, so that no logo ends up
// in a walled court.
function reachable() {
  const cell = 2, n = Math.floor((2 * D.half) / cell), seen = new Uint8Array(n * n);
  const cx = (i) => -D.half + (i + 0.5) * cell;
  const free = (i, j) => { pushOut(cx(i), cx(j), 0.42, probe, 0.3); return !probe.hit; };
  const s = D.g.player.start, si = Math.floor((s.x + D.half) / cell), sj = Math.floor((s.z + D.half) / cell);
  const queue = new Int32Array(n * n);
  let head = 0, tail = 0;
  seen[sj * n + si] = 1; queue[tail++] = sj * n + si;
  while (head < tail) {
    const k = queue[head++], i = k % n, j = (k - i) / n;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n || seen[b * n + a]) continue;
      if (!free(a, b) || firstHit(cx(i), cx(j), cx(a), cx(b), 0.5, 0.05) < 1) { continue; }
      seen[b * n + a] = 1; queue[tail++] = b * n + a;
    }
  }
  return (x, z) => { const i = Math.floor((x + D.half) / cell), j = Math.floor((z + D.half) / cell); return i >= 0 && j >= 0 && i < n && j < n && seen[j * n + i] === 1; };
}
function buildHunt() {
  const H = D.g.fun.hunt, r = rng(H.seed), can = reachable();
  const what = { tree: 'a mapped tree', statue: 'a monument', bus_stop: 'a bus stop', bench: 'a mapped bench', subway_entrance: 'a subway entrance', bicycle_rental: 'a bike dock', crossing: 'a mapped crossing', traffic_signals: 'a traffic light', flagpole: 'a flagpole' };
  const lists = { tree: D.trees.filter((t) => t.status === 'mapped').map((t) => ({ x: t.x, z: t.z, kind: 'tree' })) };
  for (const p of D.points) if (what[p.kind]) (lists[p.kind] = lists[p.kind] || []).push({ x: p.x, z: p.z, kind: p.kind, name: p.name_en || p.name });
  const kinds = Object.keys(what).filter((k) => lists[k] && lists[k].length);
  // each list in a repeatable shuffled order
  for (const k of kinds) { const l = lists[k]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } }
  const picked = [];
  for (let turn = 0; picked.length < H.count && turn < H.count * 40; turn++) {
    const l = lists[kinds[turn % kinds.length]];
    while (l.length) {
      const c = l.pop();
      if (Math.hypot(c.x, c.z) > H.within_m || picked.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < H.spacing_m)) continue;
      // a place to stand beside it
      let spot = null;
      const a0 = r() * TAU, away = c.kind === 'tree' ? 1.3 : c.kind === 'statue' ? 2.6 : 2.2;
      for (let k = 0; k < 8 && !spot; k++) {
        const a = a0 + (k / 8) * TAU, x = c.x + Math.cos(a) * away, z = c.z + Math.sin(a) * away;
        pushOut(x, z, 0.45, probe, 0.3);
        if (!probe.hit && can(x, z) && !reserved(x, z, 5)) spot = [x, z];
      }
      if (!spot) continue;
      picked.push({ x: spot[0], z: spot[1], by: c.kind === 'statue' && c.name ? c.name : what[c.kind] });
      break;
    }
    if (kinds.every((k) => !lists[k].length)) break;
  }
  // the tiles: four squares on a white card, turning
  const t = H.size_m, q = t * 0.44, geo = new THREE.BoxGeometry(q, q, 0.03), back = new THREE.BoxGeometry(t * 1.12, t * 1.12, 0.018);
  const mats = D.g.sign.logo_colors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: 0.35 }));
  const white = new THREE.MeshStandardMaterial({ color: '#fbfbf8', roughness: 0.6 });
  const found = new Set(Settings.v.hunt || []);
  picked.forEach((p, i) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(back, white));
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], k) => { const m = new THREE.Mesh(geo, mats[k]); m.position.set(sx * t * 0.25, sy * t * 0.25, 0); m.castShadow = true; g.add(m); });
    g.position.set(p.x, 1.15, p.z); g.visible = !found.has(i);
    R.scene.add(g);
    Fun.tiles.push({ ...p, i, group: g, found: found.has(i) });
  });
  Fun.found = Fun.tiles.filter((t2) => t2.found).length;
}
function updateHunt(dt) {
  const H = D.g.fun.hunt;
  for (const t of Fun.tiles) {
    if (t.found) continue;
    const d = Math.hypot(t.x - Pl.x, t.z - Pl.z);
    t.group.visible = d < 160;
    if (!t.group.visible) continue;
    t.group.rotation.y = G.now * 1.4 + t.i;
    t.group.position.y = 1.15 + 0.08 * Math.sin(G.now * 2 + t.i);
    if (d < H.reach_m + (Pl.car ? 1.2 : 0) && G.mode === 'play') {
      t.found = true; t.group.visible = false;
      Fun.found++;
      Settings.set('hunt', Fun.tiles.filter((q) => q.found).map((q) => q.i));
      sfx('ding');
      const cols = D.g.sign.logo_colors.map(rgb);
      for (let k = 0; k < 28; k++) { const a = Math.random() * TAU; spark(t.x, 1.2, t.z, Math.cos(a) * 1.6, 1.5 + Math.random() * 2.5, Math.sin(a) * 1.6, cols[k % 4], 0.07, 1 + Math.random() * 0.6, 6, 2.2, SQUARE); }
      hint(`Logo ${Fun.found} of ${Fun.tiles.length}, by ${t.by}`, 4);
      huntPill(6);
      if (Fun.found >= Fun.tiles.length) award('hunt');
      emit('hunt');
    }
  }
}
let huntUntil = 0;
function huntPill(seconds) {
  $('hunt').textContent = `Logos ${Fun.found} / ${Fun.tiles.length}`;
  show('hunt', true);
  huntUntil = G.now + seconds;
}

// ================================================================ photo mode
function photo(yes) {
  if (yes === (G.mode === 'photo')) return;
  if (yes) {
    if (G.mode !== 'play') return;
    G.mode = 'photo'; G.modal = true; Pl.zoom = 1;
    show('hud', false); show('photo-bar', true);
    $('photo-tip').textContent = isTouch() ? 'Drag to look round' : 'Drag to look round, scroll to zoom';
  } else {
    G.mode = 'play'; G.modal = false; Pl.zoom = 1;
    show('hud', true); show('photo-bar', false);
    Pl.look.yaw = 0; Pl.look.pitch = D.g.player.third_person.start_pitch_deg * DEG;
  }
}
function savePhoto() {
  render(); // the picture is read in the same breath as it is drawn
  const src = R.renderer.domElement, c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  // the mark, bottom left: the four squares and a line of text
  const u = Math.max(10, Math.round(c.height / 60)), m = u * 1.6, cols = D.g.sign.logo_colors;
  cols.forEach((col, k) => { x.fillStyle = col; x.fillRect(m + (k % 2) * (u + 2), c.height - m - 2 * u - 2 + Math.floor(k / 2) * (u + 2), u, u); });
  x.font = `600 ${Math.round(u * 1.15)}px "Segoe UI", "Malgun Gothic", Arial, sans-serif`; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(0,0,0,0.55)'; x.shadowBlur = u * 0.5; x.fillStyle = '#ffffff';
  x.fillText(D.g.fun.photo.mark, m + 2 * u + 2 + u * 0.8, c.height - m - u - 1);
  c.toBlob((blob) => {
    if (!blob) return;
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const a = el('a', { href: URL.createObjectURL(blob), download: `mskr-walk-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  }, 'image/png');
  const f = el('div', { class: 'flash' }); document.body.append(f); setTimeout(() => f.remove(), 500);
  sfx('shutter');
  award('photo');
}

// ================================================================ wiring
export function initFun() {
  initSparks();
  makeBall();
  buildHunt();
  on('act', (what, arg) => {
    if (what === 'photo') { if (G.mode === 'photo') photo(false); else if (G.mode === 'play') photo(true); return; }
    if (G.mode !== 'play') return;
    if (what === 'move') doMove(arg);
    else if (what === 'emote') doEmote(arg);
    else if (what === 'plane') throwPlane();
    else if (what === 'fireworks') askFireworks();
    else if (what === 'kick') kick();
  });
  on('close-modal', () => { if (G.mode === 'photo') photo(false); });
  $('btn-photo-exit').addEventListener('click', () => photo(false));
  $('btn-photo-save').addEventListener('click', savePhoto);
  on('begin', () => { resetBall(); if (Fun.found && Fun.found < Fun.tiles.length) huntPill(5); });
  on('quit', () => photo(false));
  // from the others online
  on('fireworks', (seed, by, mine) => { startShow(seed); if (mine) award('fireworks'); hint(mine ? 'Fireworks from the roof of Tower A' : `${by} lit the fireworks: look up at Tower A`, 3.5); });
  on('fireworks-wait', (ms) => { Fun.fireworksReadyAt = Math.max(Fun.fireworksReadyAt, G.now + ms / 1000); });
  on('ball-net', (p, v) => { const b = Fun.ball; if (!b) return; b.x = p[0]; b.y = Math.max(b.r, p[1]); b.z = p[2]; b.vx = v[0]; b.vy = v[1]; b.vz = v[2]; b.moving = true; b.mine = false; b.kick = null; b.mesh.position.set(b.x, b.y, b.z); });
  on('five-net', (o) => {
    // someone next to me holds a hand up: mine goes up to meet it
    if (G.mode !== 'play' || Pl.car || !o || Math.hypot(o.x - Pl.x, o.z - Pl.z) > D.g.fun.high_five.reach_m) return;
    if (Pl.fig.move < 0 && Pl.fig.emote !== 'highfive') { Pl.heading = headingOf(o.x - Pl.x, o.z - Pl.z); Pl.fig.playEmote('highfive'); }
    celebrate(o.x, o.z);
  });
}

let gateCheck = 0;
export function updateFun(dt) {
  for (let i = timers.length - 1; i >= 0; i--) if (G.now >= timers[i].at) { const t = timers[i]; timers.splice(i, 1); t.fn(); }
  updateShow(dt);
  updateSparks(dt);
  updatePlanes(dt);
  updateBall(dt);
  updateHunt(dt);
  // the buttons of the moves show which one is being danced
  const cur = DJ.dancing ? -1 : Pl.fig.move;
  if (cur !== shownMove) { shownMove = cur; for (const b of document.querySelectorAll('#moves [data-move]')) b.classList.toggle('on', Number(b.dataset.move) === cur); }
  if (huntUntil && G.now > huntUntil) { huntUntil = 0; show('hunt', false); }
  const b = Fun.ball;
  show('btn-kick', G.mode === 'play' && !Pl.car && !!b && Math.hypot(b.x - Pl.x, b.z - Pl.z) < D.g.fun.ball.kick_reach_m && b.y < 1.4);
  // standing on the Woldae
  if (G.mode === 'play' && (gateCheck += dt) > 0.5) {
    gateCheck = 0;
    const s = D.g.tour.stops.find((q) => q.id === 'gwanghwamun');
    if (s && Math.hypot(Pl.x - s.x, Pl.z - s.z) < 16) award('gate');
  }
}
