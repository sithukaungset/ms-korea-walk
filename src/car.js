// The four cars and the lap round the block. The cars are invented for the game (design.cars); the streets
// they drive on are the mapped ones. Driving is a bicycle model: one steered axle, one driven.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R } from './engine.js';
import { W } from './world.js';
import { color, labelTexture } from './build.js';
import { pushOut } from './collide.js';
import { $, G, DEG, TAU, clamp, lerp, ease, wrapPi, dirX, dirZ, yawOf, headingOf, fmtLap, on, emit, hint, show, el, Settings } from './core.js';
import { In } from './input.js';
import { Pl } from './player.js';
import { sfx, setHorn, setEngine } from './audio.js';
import { award } from './ach.js';

export const Cars = {
  list: [],            // { i, x, z, heading, speed, steer, by: 0 | 'me' | id of someone online, group, ... }
  near: null,          // the car the walker could get into
  race: { on: false, next: 0, t: 0, last: 0, start: 1 },
  laps: [],            // best laps of the people here: { name, time, me }
};
const out = { x: 0, z: 0, hit: false, nx: 0, nz: 0, kind: '' };
const CIRCLE = 0.95, REACH = 1.2; // three circles along a car stand for its body
let gateMark = null, driven = 0, raceText = '', speedText = '';

// ---------------------------------------------------------------- the model
function carGeometry(profile, width) {
  const s = new THREE.Shape();
  profile.forEach(([z, y], k) => (k ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); g.translate(width / 2, 0, 0); // the profile's x becomes the car's z (front), the depth its width
  return g;
}
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const C = D.g.cars, b = C.body, hl = b.length_m / 2, r = b.wheel_radius_m;
  const lower = [[-hl, 0.44], [-hl + 0.03, 0.95], [-hl + 0.15, 1.0], [0.85, 1.0], [1.55, 0.9], [hl - 0.11, 0.78], [hl, 0.6], [hl - 0.02, 0.32], [hl - 0.23, 0.24], [-hl + 0.18, 0.24], [-hl + 0.03, 0.3]];
  const cabin = [[-hl + 0.15, 1.0], [-hl + 0.5, b.height_m - 0.07], [0.0, b.height_m - 0.02], [0.2, b.height_m - 0.04], [1.0, 1.0]];
  const wheel = new THREE.CylinderGeometry(r, r, 0.2, 18); wheel.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.21, 10); hub.rotateZ(Math.PI / 2);
  const logo = labelTexture(128, 128, (c) => {
    c.fillStyle = '#f4f4f2'; c.fillRect(0, 0, 128, 128);
    D.g.sign.logo_colors.forEach((col, k) => { c.fillStyle = col; c.fillRect(14 + (k % 2) * 52, 14 + Math.floor(k / 2) * 52, 48, 48); });
  });
  SHARED = {
    lower: carGeometry(lower, b.width_m), cabin: carGeometry(cabin, b.width_m - 0.18),
    roof: new THREE.BoxGeometry(b.width_m - 0.3, 0.05, 1.72), wheel, hub,
    lamp: new THREE.BoxGeometry(0.36, 0.11, 0.05), plate: new THREE.PlaneGeometry(0.52, 0.12), badge: new THREE.PlaneGeometry(0.26, 0.26),
    seat: new THREE.BoxGeometry(0.5, 0.62, 0.14),
    glass: new THREE.MeshStandardMaterial({ color: '#31424d', roughness: 0.06, metalness: 0.5, transparent: true, opacity: 0.6, depthWrite: false }),
    tyre: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.9 }),
    rim: new THREE.MeshStandardMaterial({ color: '#b9bdc2', roughness: 0.35, metalness: 0.8 }),
    trim: new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.7 }),
    head: new THREE.MeshBasicMaterial({ color: '#fff5d8' }),
    logo: new THREE.MeshStandardMaterial({ map: logo, roughness: 0.5 }),
  };
  return SHARED;
}

function makeCar(i) {
  const C = D.g.cars, b = C.body, S = shared(), hl = b.length_m / 2, hw = b.width_m / 2;
  const paint = new THREE.MeshStandardMaterial({ color: C.colors[i % C.colors.length], roughness: 0.32, metalness: 0.35, envMapIntensity: 1.1 });
  const tail = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: new THREE.Color('#ff2a1a'), emissiveIntensity: 0.25, roughness: 0.4 });
  const group = new THREE.Group(); group.name = `car ${i + 1}`;
  const body = new THREE.Group(); group.add(body);
  const add = (geo, mat, x, y, z, parent = body, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = shadow; parent.add(m); return m; };
  add(S.lower, paint, 0, 0, 0);
  const glass = add(S.cabin, S.glass, 0, 0, 0, body, false); glass.renderOrder = 2;
  add(S.roof, paint, 0, b.height_m - 0.035, -hl + 0.5 + 0.86);
  // the pillars that carry it: at the windscreen, behind the front doors, and at the hatch
  for (const x of [-(hw - 0.12), hw - 0.12]) {
    for (const [z0, y0, z1, y1] of [[1.0, 1.0, 0.2, b.height_m - 0.05], [-0.42, 1.0, -0.42, b.height_m - 0.04], [-hl + 0.17, 1.0, -hl + 0.52, b.height_m - 0.07]]) {
      const len = Math.hypot(z1 - z0, y1 - y0), p = add(new THREE.BoxGeometry(0.07, len, 0.09), paint, x, (y0 + y1) / 2, (z0 + z1) / 2);
      p.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    }
  }
  for (const x of [-0.37, 0.37]) add(S.seat, S.trim, x, 0.95, -0.42);          // the backs of the front seats
  for (const x of [-0.62, 0.62]) { add(S.lamp, S.head, x, 0.72, hl - 0.02, body, false); add(S.lamp, tail, x, 0.86, -hl + 0.02, body, false); }
  // number plates, and the four squares on the front doors
  const plate = new THREE.MeshStandardMaterial({ roughness: 0.6, map: labelTexture(256, 60, (c, w, h) => {
    c.fillStyle = '#f6f6f2'; c.fillRect(0, 0, w, h); c.strokeStyle = '#22262a'; c.lineWidth = 4; c.strokeRect(3, 3, w - 6, h - 6);
    c.fillStyle = '#1b1e22'; c.font = '700 40px "Segoe UI", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(C.plates[i] || `MSKR ${i + 1}`, w / 2, h / 2 + 2);
  }) });
  add(S.plate, plate, 0, 0.47, hl + 0.004, body, false);
  add(S.plate, plate, 0, 0.62, -hl - 0.004, body, false).rotation.y = Math.PI;
  add(S.badge, S.logo, hw + 0.004, 0.72, 0.35, body, false).rotation.y = Math.PI / 2;
  add(S.badge, S.logo, -hw - 0.004, 0.72, 0.35, body, false).rotation.y = -Math.PI / 2;
  // wheels: the front pair turn with the steering
  const wheels = [];
  for (const [x, z, front] of [[1, 1, true], [-1, 1, true], [1, -1, false], [-1, -1, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(x * (hw - 0.045), b.wheel_radius_m, z * b.wheelbase_m / 2); group.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    add(S.wheel, S.tyre, 0, 0, 0, spin); add(S.hub, S.rim, 0, 0, 0, spin, false);
    const spoke = add(new THREE.BoxGeometry(0.215, b.wheel_radius_m * 1.05, 0.05), S.tyre, 0, 0, 0, spin, false); spoke.name = 'spoke';
    wheels.push({ pivot, spin, front });
  }
  const st = D.g.cars.stalls[i], h = C.heading_deg * DEG;
  const car = { i, x: st.x, z: st.z, heading: h, speed: 0, steer: 0, by: 0, group, body, wheels, tail, roll: 0, yawRate: 0, home: { x: st.x, z: st.z, heading: h }, seen: 0 };
  place(car);
  R.scene.add(group);
  return car;
}
function place(car) {
  car.group.position.set(car.x, 0, car.z);
  car.group.rotation.y = yawOf(car.heading);
}
// Puts a figure in the driver's seat (the left one: Korea drives on the right).
export function seat(fig, car) {
  const h = car.heading, fx = dirX(h), fz = dirZ(h);
  fig.group.position.set(car.x + fz * 0.37 - fx * 0.12, 0.19, car.z - fx * 0.37 - fz * 0.12);
  fig.group.rotation.y = yawOf(h);
  fig.driving = true; fig.steer = car.steer / 0.58;
}

export function buildCars() {
  const C = D.g.cars;
  if (!C.enabled) return;
  for (let i = 0; i < C.stalls.length; i++) Cars.list.push(makeCar(i));
  // the start and finish of the lap: a chequered line across the street, painted with the other markings
  if (D.g.race.enabled && D.race_gates.length > 2) {
    const g = D.race_gates[Cars.race.start], [dx, dz] = g.along_xz, nx = -dz, nz = dx, hw = g.road_width_m / 2, n = Math.max(4, Math.round(g.road_width_m / 0.5));
    for (let k = 0; k < n; k++) for (let row = 0; row < 2; row++) {
      const s = -hw + (k + 0.5) * (2 * hw / n), t = (row - 0.5) * 0.5;
      W.B.marks.box(g.x + nx * s + dx * t, 0, g.z + nz * s + dz * t, 0.5, 2 * hw / n, 0.012, headingOf(dx, dz), color((k + row) % 2 ? '#ecece6' : '#1d1f22'));
    }
    // the gate ahead, shown while driving: two posts and a bar
    gateMark = new THREE.Group(); gateMark.name = 'next gate'; gateMark.visible = false;
    const mat = new THREE.MeshBasicMaterial({ color: '#ffb900', transparent: true, opacity: 0.85 });
    const post = new THREE.CylinderGeometry(0.09, 0.09, 4.2, 8);
    gateMark.userData = { a: new THREE.Mesh(post, mat), b: new THREE.Mesh(post, mat), bar: new THREE.Mesh(new THREE.BoxGeometry(1, 0.34, 0.1), mat), mat };
    gateMark.add(gateMark.userData.a, gateMark.userData.b, gateMark.userData.bar);
    R.scene.add(gateMark);
  }
  on('act', (what, arg) => {
    if (what === 'horn') { if (Pl.car || !arg) setHorn(!!arg && G.mode === 'play'); return; }
    if (what !== 'drive' || G.mode !== 'play') return;
    if (Pl.car) getOut(); else if (Cars.near) getIn(Cars.near); else hint('Walk up to one of the cars on Jong-ro 5-gil to drive');
  });
  on('begin', reset);
  on('end', reset);
  on('lap-board', (laps) => { Cars.laps = laps; board(); });
}

function reset() {
  if (Pl.car) leave(Pl.car, false);
  for (const car of Cars.list) if (!car.by) { Object.assign(car, car.home, { speed: 0, steer: 0 }); place(car); }
  Cars.race.on = false; raceOff();
}

function getIn(car) {
  if (car.by) { hint('Someone is driving this one'); return; }
  if (Pl.fig.move >= 0) Pl.fig.stopMove();
  emit('move-stopped');
  car.by = 'me'; car.speed = 0;
  Pl.car = car; Pl.speed = 0; Pl.y = 0; Pl.vy = 0; Pl.onGround = true;
  Pl.look.yaw = 0; Pl.look.pitch = 0.2;
  show('speed', true); show('btn-horn', true); show('board', D.g.race.enabled);
  $('btn-drive-text').textContent = 'Get out';
  sfx('door');
  award('drive');
  Cars.race.on = false; board();
  const line = D.g.race.enabled && D.race_gates[Cars.race.start];
  hint(line ? `Arrow keys drive. The lap starts at the chequered line on ${line.road}, round the roundabout.` : 'Arrow keys drive. F gets out.', 5);
  emit('car-taken', car.i);
}
function getOut() {
  const car = Pl.car;
  if (Math.abs(car.speed) > 2.2) { hint('Stop the car first'); return; }
  leave(car, true);
}
function leave(car, announce) {
  const h = car.heading, fx = dirX(h), fz = dirZ(h), hw = D.g.cars.body.width_m / 2;
  // out of the driver's door if there is room, else the other side, else behind
  let spot = null;
  for (const [side, back] of [[1, 0], [-1, 0], [0, 1], [1, 1.6], [-1, 1.6]]) {
    const x = car.x + fz * side * (hw + 0.75) - fx * back * 3.1, z = car.z - fx * side * (hw + 0.75) - fz * back * 3.1;
    pushOut(x, z, D.g.player.radius_m, out, 0.3);
    if (!out.hit || Math.hypot(out.x - x, out.z - z) < 0.25) { spot = [out.x, out.z]; break; }
  }
  if (!spot) spot = [car.x + fz * (hw + 0.75), car.z - fx * (hw + 0.75)];
  car.by = 0; car.speed = 0; car.steer = 0;
  Pl.car = null;
  Pl.fig.driving = false;
  Pl.x = spot[0]; Pl.z = spot[1]; Pl.heading = h; Pl.speed = 0;
  Pl.fig.group.position.set(Pl.x, 0, Pl.z); Pl.fig.group.rotation.y = yawOf(h);
  Pl.look.pitch = D.g.player.third_person.start_pitch_deg * DEG;
  show('speed', false); show('btn-horn', false); show('board', false);
  $('btn-drive-text').textContent = 'Drive';
  setHorn(false); setEngine(0, 0, false);
  Cars.race.on = false; raceOff();
  if (announce) { sfx('door'); emit('car-left', car.i); }
}

// What net.js calls for a car someone else drives, every frame, and when they leave it.
export function remoteCar(i, x, z, heading, by, speed = 0) {
  const car = Cars.list[i];
  if (!car || car.by === 'me') return null;
  const turn = wrapPi(heading - car.heading);
  car.x = x; car.z = z; car.heading = heading; car.by = by; car.speed = speed; car.seen = G.now;
  car.steer = clamp(lerp(car.steer, turn * 12, 0.2), -0.58, 0.58);
  return car;
}
export function freeCar(i, x, z, heading) {
  const car = Cars.list[i];
  if (!car || car.by === 'me') return;
  car.by = 0; car.speed = 0; car.steer = 0;
  if (Number.isFinite(x)) { car.x = x; car.z = z; car.heading = heading; }
  place(car);
}

// ---------------------------------------------------------------- driving
function drive(car, dt) {
  const C = D.g.cars.drive, L = D.g.cars.body.wheelbase_m;
  const can = G.mode === 'play' && !Pl.frozen;
  const fwd = can ? In.fwd : 0, turn = can ? In.turn : 0;
  let v = car.speed, braking = false;
  if (fwd > 0) { if (v < -0.2) { v += C.brake_mps2 * dt; braking = true; } else v += C.accel_mps2 * fwd * (1 - 0.55 * clamp(v / C.top_mps, 0, 1)) * dt; }
  else if (fwd < 0) { if (v > 0.3) { v -= C.brake_mps2 * dt; braking = true; } else v -= C.accel_mps2 * 0.7 * dt; }
  else { const d = C.coast_mps2 * dt; v = Math.abs(v) <= d ? 0 : v - Math.sign(v) * d; }
  v = clamp(v, -C.reverse_top_mps, C.top_mps);
  // the faster, the less the wheels may turn
  const share = clamp(Math.abs(v) / C.top_mps, 0, 1);
  const want = turn * lerp(C.steer_max_deg, C.steer_top_deg, Math.sqrt(share)) * DEG;
  car.steer = lerp(car.steer, want, ease(turn === 0 ? 9 : 6, dt));
  let yaw = (v * Math.tan(car.steer)) / L;
  const most = (C.grip_g * 9.81) / Math.max(Math.abs(v), 2.5); // the tyres hold so much and no more
  yaw = clamp(yaw, -most, most);
  car.yawRate = yaw;
  let h = car.heading + yaw * dt;
  let x = car.x + dirX(h) * v * dt, z = car.z + dirZ(h) * v * dt;

  // walls, trunks, people, the other cars: the nose and the tail are pushed out, and the car turns with them
  let fx = dirX(h), fz = dirZ(h), hit = false, nx = 0, nz = 0;
  const ends = [[x + fx * REACH, z + fz * REACH], [x - fx * REACH, z - fz * REACH]];
  for (const e of ends) {
    pushOut(e[0], e[1], CIRCLE, out, 0.4);
    if (out.hit) { hit = true; nx = out.nx; nz = out.nz; }
    e[0] = out.x; e[1] = out.z;
    for (const o of Cars.list) {
      if (o === car) continue;
      const ofx = dirX(o.heading), ofz = dirZ(o.heading);
      for (const k of [-REACH, 0, REACH]) {
        const cx = o.x + ofx * k, cz = o.z + ofz * k, ddx = e[0] - cx, ddz = e[1] - cz, d = Math.hypot(ddx, ddz);
        if (d < CIRCLE * 2 && d > 1e-4) { e[0] = cx + (ddx / d) * CIRCLE * 2; e[1] = cz + (ddz / d) * CIRCLE * 2; hit = true; nx = ddx / d; nz = ddz / d; }
      }
    }
  }
  x = (ends[0][0] + ends[1][0]) / 2; z = (ends[0][1] + ends[1][1]) / 2;
  const nh = headingOf(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]);
  h += clamp(wrapPi(nh - h), -2.5 * dt, 2.5 * dt);
  pushOut(x, z, CIRCLE, out, 0.4);
  if (out.hit) { hit = true; nx = out.nx; nz = out.nz; x = out.x; z = out.z; }
  if (hit) {
    fx = dirX(h); fz = dirZ(h);
    const into = v * (fx * nx + fz * nz); // the speed straight into the thing
    if (into < -0.05) {
      if (-into > 3.5 && G.now - (car.bumpAt || 0) > 0.4) { car.bumpAt = G.now; sfx('bump', { gain: clamp(-into / 9, 0.3, 1) }); }
      // head on, the car comes back a little; along a wall it only drags
      const share = clamp(-into / (Math.abs(v) + 1e-6), 0, 1);
      if (share > 0.55) { v = -v * C.bounce * share; if (Math.abs(v) < 0.6) v = 0; } else v *= 1 - share * Math.min(1, 5 * dt);
    }
  }
  const lim = D.half - 4;
  if (Math.abs(x) > lim || Math.abs(z) > lim) { x = clamp(x, -lim, lim); z = clamp(z, -lim, lim); v *= 0.9; if (G.now - (car.edgeAt || -10) > 6) { car.edgeAt = G.now; hint('This is as far as the walk goes'); } }
  driven += Math.hypot(x - car.x, z - car.z);
  car.x = x; car.z = z; car.heading = wrapPi(h); car.speed = v;
  car.braking = braking;
  setEngine(v / C.top_mps, fwd, true);
}

function animate(car, dt) {
  const b = D.g.cars.body;
  place(car);
  const lat = car.speed * (car.yawRate || 0);
  car.roll = lerp(car.roll, clamp(lat * 0.006, -0.05, 0.05), ease(6, dt));
  car.body.rotation.z = car.roll;
  for (const w of car.wheels) { w.spin.rotation.x += (car.speed * dt) / b.wheel_radius_m; if (w.front) w.pivot.rotation.y = -car.steer; }
  car.tail.emissiveIntensity = car.braking ? 1.6 : 0.25;
}

// ---------------------------------------------------------------- the lap
function gateCrossed(g, x0, z0, x1, z1) {
  const [dx, dz] = g.along_xz, a = (x0 - g.x) * dx + (z0 - g.z) * dz, b = (x1 - g.x) * dx + (z1 - g.z) * dz;
  if (!(a < 0 && b >= 0)) return false;
  // the pavements either side count too, and a slip road beside the street: what matters is the way round
  const side = (x1 - g.x) * -dz + (z1 - g.z) * dx;
  return Math.abs(side) < Math.max(D.g.race.width_m, g.road_width_m) / 2 + 9;
}
function showGate(k) {
  if (!gateMark) return;
  const g = D.race_gates[k], [dx, dz] = g.along_xz, hw = Math.max(D.g.race.width_m, g.road_width_m + 1.6) / 2, u = gateMark.userData;
  gateMark.position.set(g.x, 0, g.z);
  gateMark.rotation.y = yawOf(headingOf(dx, dz));
  u.a.position.set(hw, 2.1, 0); u.b.position.set(-hw, 2.1, 0);
  u.bar.position.set(0, 4.2, 0); u.bar.scale.x = hw * 2;
  u.mat.color.set(k === Cars.race.start ? '#f4f4f0' : '#ffb900');
  gateMark.visible = true;
}
function raceOff() { if (gateMark) gateMark.visible = false; show('race', false); raceText = ''; }
function lap(car, px, pz) {
  const Rc = Cars.race, gates = D.race_gates, n = gates.length;
  if (!D.g.race.enabled || n < 3) return;
  const par = D.computed.lap_par_s;
  if (!Rc.on) {
    showGate(Rc.start);
    if (gateCrossed(gates[Rc.start], px, pz, car.x, car.z)) { Rc.on = true; Rc.t = 0; Rc.next = (Rc.start + 1) % n; Rc.count = 1; sfx('go'); hint('Lap started: follow the yellow gates', 3); }
  } else {
    Rc.t += G.dt;
    if (gateCrossed(gates[Rc.next], px, pz, car.x, car.z)) {
      if (Rc.next === Rc.start) {
        const t = Rc.t, best = Settings.v.bestLap;
        Rc.last = t; Rc.t = 0; Rc.next = (Rc.start + 1) % n; Rc.count = 1;
        if (!best || t < best) Settings.set('bestLap', Math.round(t * 100) / 100);
        if (t <= par) award('par');
        sfx('fanfare');
        hint(`Lap ${fmtLap(t)}${!best || t < best ? ': your best' : ''}${t <= par ? ', under par' : ''}`, 5);
        emit('lap', t);
        board();
      } else { Rc.next = (Rc.next + 1) % n; Rc.count++; sfx('gate'); }
    }
    showGate(Rc.next);
    if (Rc.t > par * 6) { Rc.on = false; hint('Lap abandoned'); }
  }
  const text = Rc.on ? `Lap ${fmtLap(Rc.t)} · gate ${Rc.count} of ${n} · par ${fmtLap(par)}` : `Lap of the block · par ${fmtLap(par)}${Settings.v.bestLap ? ` · best ${fmtLap(Settings.v.bestLap)}` : ''}`;
  if (text !== raceText) { raceText = text; $('race').textContent = text; show('race', true); }
}
function board() {
  const list = $('board-list');
  if (!list) return;
  $('board-title').textContent = 'Best laps';
  list.textContent = '';
  const rows = Cars.laps.filter((l) => !l.me).map((l) => ({ name: l.name, time: l.time }));
  if (Settings.v.bestLap) rows.push({ name: Settings.v.name || 'You', time: Settings.v.bestLap, me: true });
  rows.push({ name: 'Par', time: D.computed.lap_par_s, par: true });
  rows.sort((a, b) => a.time - b.time);
  for (const r of rows.slice(0, 6)) {
    const li = el('li', r.me ? { class: 'me' } : r.par ? { class: 'par' } : {});
    li.append(el('span', {}, r.name), el('b', {}, fmtLap(r.time)));
    list.append(li);
  }
}

// ---------------------------------------------------------------- every frame
export function updateCars(dt) {
  if (!Cars.list.length) return;
  const me = Pl.car;
  if (me) {
    const px = me.x, pz = me.z;
    drive(me, dt);
    Pl.x = me.x; Pl.z = me.z; Pl.heading = me.heading; Pl.speed = 0;
    seat(Pl.fig, me);
    if (G.mode === 'play') lap(me, px, pz);
    const kmh = String(Math.round(Math.abs(me.speed) * 3.6));
    if (kmh !== speedText) { speedText = kmh; const s = $('speed'); s.textContent = ''; s.append(el('b', {}, kmh), el('small', {}, 'km/h')); }
  }
  // on foot: the cars are in the way, and the nearest one can be got into
  let near = null, best = D.g.cars.drive.door_reach_m + 0.9;
  for (const car of Cars.list) {
    const d = Math.hypot(Pl.x - car.x, Pl.z - car.z);
    if (!me && d < 5) {
      const fx = dirX(car.heading), fz = dirZ(car.heading), r = D.g.player.radius_m + 0.78;
      for (const k of [-1.35, -0.45, 0.45, 1.35]) {
        const cx = car.x + fx * k, cz = car.z + fz * k, dx = Pl.x - cx, dz = Pl.z - cz, dd = Math.hypot(dx, dz);
        if (dd < r && dd > 1e-4 && Pl.y < 1.3) { Pl.x = cx + (dx / dd) * r; Pl.z = cz + (dz / dd) * r; Pl.fig.group.position.set(Pl.x, Pl.y, Pl.z); }
      }
    }
    if (!me && !car.by && d < best) { best = d; near = car; }
    if (car.by && car.by !== 'me' && G.now - car.seen > 3) car.by = 0; // whoever drove it has gone
    if (car.by || car === me || d < 80) animate(car, dt);
  }
  if (near !== Cars.near) { Cars.near = near; }
  show('btn-drive', G.mode === 'play' && (!!me || !!near));
}
