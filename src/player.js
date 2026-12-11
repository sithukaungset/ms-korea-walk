// The walker and the camera. Arrow keys walk and turn (tank controls), so the mouse is never needed.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R, shadowFocus } from './engine.js';
import { G, OPT, Settings, DEG, clamp, ease, lerp, wrapPi, dirX, dirZ, yawOf, emit, on, hint } from './core.js';
import { In } from './input.js';
import { pushOut, firstHit } from './collide.js';
import { Figure, randomLook, cleanLook } from './figure.js';
import { Office, groundAt } from './office.js';

const GRAVITY = 14;
export const Pl = {
  x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, onGround: true,
  fig: null,
  view: 'third',               // third | first
  car: null,                   // the car being driven, or null (car.js owns the body then)
  look: { yaw: 0, pitch: 0 },  // the view relative to straight ahead
  dist: 0,                     // the camera's distance now (after walls)
  zoom: 1,                     // photo mode: a factor on the distance
  camHeading: 0,
  walked: 0,                   // metres on foot, for anyone who wants to know
  frozen: false,               // set while a card or a menu must not be walked through
  fixed: null,                 // a fixed camera { pos, target, fov }, for checks
};
const out = { x: 0, z: 0, hit: false, nx: 0, nz: 0, kind: '' };
let stepCount = 0, edgeHintAt = -10;

export function initPlayer() {
  const P = D.g.player;
  if (!Settings.v.look) Settings.set('look', randomLook());
  Pl.fig = new Figure(cleanLook(Settings.v.look));
  Pl.fig.group.name = 'you';
  R.scene.add(Pl.fig.group);
  resetPlayer();
  Pl.dist = P.third_person.distance_m;
  on('act', (what) => { if (what === 'view' && G.mode === 'play' && !Pl.fixed) setView(Pl.view === 'third' ? 'first' : 'third'); });
  on('setting', (key, v) => { if (key === 'look') Pl.fig.setLook(cleanLook(v)); });
  if (OPT.cam) Pl.fixed = fixedCamera(OPT.cam);
}

export function resetPlayer() {
  const P = D.g.player;
  let s = { ...P.start };
  if (OPT.at) { const [x, z, h] = OPT.at.split(',').map(Number); if (Number.isFinite(x) && Number.isFinite(z)) s = { x, z, heading_deg: Number.isFinite(h) ? h : 0 }; }
  teleport(s.x, s.z, s.heading_deg * DEG);
  Pl.look.yaw = 0; Pl.look.pitch = P.third_person.start_pitch_deg * DEG;
}
export function teleport(x, z, heading = Pl.heading) {
  Pl.x = x; Pl.z = z; Pl.y = 0; Pl.vy = 0; Pl.onGround = true; Pl.speed = 0;
  Pl.heading = heading; Pl.camHeading = heading;
  place();
}
export function setView(v) {
  Pl.view = v;
  Pl.look.yaw = 0;
  Pl.look.pitch = v === 'first' ? 0 : D.g.player.third_person.start_pitch_deg * DEG;
  hint(v === 'first' ? 'First person' : 'Third person', 1.4);
}
function place() {
  const g = Pl.fig.group;
  g.position.set(Pl.x, Pl.y, Pl.z);
  g.rotation.y = yawOf(Pl.heading);
}

export function updatePlayer(dt) {
  const P = D.g.player, fig = Pl.fig;
  if (Pl.car) { fig.speed = 0; fig.air = false; return; } // car.js moves the body
  if (Office.riding) { fig.speed = 0; fig.air = false; fig.vy = 0; place(); return; } // the lift is moving him
  let fwd = In.fwd, turn = In.turn, run = In.run, jump = In.jump;
  if (Pl.frozen || G.mode !== 'play') { fwd = 0; turn = 0; jump = false; }
  // walking off ends a move or a wave
  if ((fwd !== 0 || jump) && (fig.move >= 0 || fig.emote)) { if (fig.moveT > 0.25 || fig.emoteT > 0.25 || fig.emote) { fig.stopMove(); fig.emote = null; emit('move-stopped'); } }
  const busy = fig.move >= 0;
  if (busy) { fwd = 0; jump = false; }

  Pl.heading = wrapPi(Pl.heading + turn * P.turn_dps * DEG * dt * (busy ? 0.5 : 1));
  const want = fwd > 0 ? (run ? P.sprint_mps : P.walk_mps) * fwd : fwd < 0 ? P.back_mps * fwd : 0;
  Pl.speed = lerp(Pl.speed, want, ease(Pl.onGround ? 9 : 9 * P.jump.air_control, dt));
  if (Math.abs(Pl.speed) < 0.01 && want === 0) Pl.speed = 0;

  const ground = groundAt(Pl.x, Pl.z);
  if (jump && Pl.onGround) { Pl.vy = Math.sqrt(2 * GRAVITY * P.jump.height_m); Pl.onGround = false; emit('jump'); }
  if (!Pl.onGround) {
    Pl.vy -= GRAVITY * dt; Pl.y += Pl.vy * dt;
    if (Pl.y <= ground) { Pl.y = ground; Pl.vy = 0; Pl.onGround = true; emit('land'); }
  } else Pl.y = ground;
  const step = Pl.speed * dt;
  if (step !== 0) {
    let x = Pl.x + dirX(Pl.heading) * step, z = Pl.z + dirZ(Pl.heading) * step;
    pushOut(x, z, P.radius_m, out, Pl.y + 0.25);
    x = out.x; z = out.z;
    // the edge of the walkable area
    const lim = D.half - 2.5;
    if (Math.abs(x) > lim || Math.abs(z) > lim) {
      x = clamp(x, -lim, lim); z = clamp(z, -lim, lim);
      if (G.now - edgeHintAt > 6) { edgeHintAt = G.now; hint('This is as far as the walk goes'); }
    }
    Pl.walked += Math.hypot(x - Pl.x, z - Pl.z);
    Pl.x = x; Pl.z = z;
  }
  fig.speed = Pl.speed; fig.air = !Pl.onGround; fig.vy = Pl.vy;
  place();
  // footsteps: one each half cycle of the walk
  const n = Math.floor(fig.phase / Math.PI);
  if (n !== stepCount) { stepCount = n; if (Pl.onGround && Math.abs(Pl.speed) > 0.3 && fig.move < 0) emit('step', Math.abs(Pl.speed) > P.walk_mps * 1.3); }
}

// ---------------------------------------------------------------- camera
const pivot = new THREE.Vector3(), camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
export function updateCamera(dt) {
  const cam = R.camera, P = D.g.player, T = P.third_person;
  if (Pl.fixed) {
    cam.position.copy(Pl.fixed.pos); cam.lookAt(Pl.fixed.target);
    if (Pl.fixed.fov && cam.fov !== Pl.fixed.fov) { cam.fov = Pl.fixed.fov; cam.updateProjectionMatrix(); }
    shadowFocus(Pl.fixed.focus.x, 0, Pl.fixed.focus.z);
    return;
  }
  const photo = G.mode === 'photo';
  // dragging turns the view; when the walker moves on, it swings back behind him
  const sens = Settings.v.sens * 0.0042;
  if (G.mode === 'play' || photo) {
    Pl.look.yaw = wrapPi(Pl.look.yaw + In.lookX * sens);
    Pl.look.pitch += In.lookY * sens * (Settings.v.invert ? -1 : 1);
    if (photo) Pl.zoom = clamp(Pl.zoom * (1 + In.zoom * 0.12), 0.35, 3.2);
  }
  const first = Pl.view === 'first' && !photo && !Pl.car;
  const low = photo ? -0.45 : -0.3;   // as far under the walker's shoulder as the camera goes; past it, it tilts up where it is
  Pl.look.pitch = first ? clamp(Pl.look.pitch, -1.25, 1.25) : clamp(Pl.look.pitch, -1.2, 1.3);
  const moving = Math.abs(Pl.speed) > 0.4 || (Pl.car && Math.abs(Pl.car.speed) > 1);
  if (!photo && !In.dragging && moving && G.now - In.lastLook > 1.1) Pl.look.yaw = lerp(Pl.look.yaw, 0, ease(2.6, dt));

  const body = Pl.car ? Pl.car : Pl;
  Pl.camHeading += wrapPi(body.heading - Pl.camHeading) * ease(Pl.car ? 4.5 : 9, dt);
  const yaw = Pl.camHeading + Pl.look.yaw, pitch = Pl.look.pitch;
  Pl.fig.group.visible = !first;

  if (first) {
    const bob = Settings.v.bob && Pl.onGround ? Math.abs(Math.sin(Pl.fig.phase)) * 0.035 * clamp(Math.abs(Pl.speed) / 2, 0, 1) : 0;
    camPos.set(Pl.x + dirX(Pl.heading) * 0.08, Pl.y + P.eye_height_m + bob, Pl.z + dirZ(Pl.heading) * 0.08);
    cam.position.copy(camPos);
    lookAt.set(camPos.x + dirX(yaw) * Math.cos(pitch), camPos.y - Math.sin(pitch), camPos.z + dirZ(yaw) * Math.cos(pitch));
    cam.lookAt(lookAt);
  } else {
    const C = D.g.cars.camera;
    const want = (Pl.car ? C.distance_m : T.distance_m) * (photo ? Pl.zoom : 1);
    const ph = Pl.car ? C.height_m * 0.62 : T.pivot_height_m;
    pivot.set(body.x, (Pl.car ? 0 : Pl.y) + ph, body.z);
    const orbit = Math.max(pitch, low), cp = Math.cos(orbit), sp = Math.sin(orbit);
    const bx = -dirX(yaw) * cp, bz = -dirZ(yaw) * cp; // from the pivot back to the camera
    // walls: the camera comes in rather than look through one
    const clear = firstHit(pivot.x, pivot.z, pivot.x + bx * want, pivot.z + bz * want, pivot.y + sp * want * 0.5 + 0.4, 0.3);
    const allowed = Math.max(T.min_distance_m, want * clear);
    Pl.dist = allowed < Pl.dist ? allowed : lerp(Pl.dist, allowed, ease(3.5, dt));
    let camY = Math.max(0.25, pivot.y + sp * Pl.dist);
    if (Office.level === 12) camY = Math.min(camY, Office.floorY + 3.05); // stay under the office ceiling
    camPos.set(pivot.x + bx * Pl.dist, camY, pivot.z + bz * Pl.dist);
    cam.position.copy(camPos);
    lookAt.set(pivot.x + dirX(yaw) * 0.6, pivot.y + 0.12, pivot.z + dirZ(yaw) * 0.6);
    if (pitch < low) { // looking up at the towers, or at the fireworks over them
      const hx = lookAt.x - camPos.x, hz = lookAt.z - camPos.z, hd = Math.hypot(hx, hz) || 1, e = Math.atan2(lookAt.y - camPos.y, hd) + (low - pitch);
      lookAt.set(camPos.x + hx / hd * Math.cos(e), camPos.y + Math.sin(e), camPos.z + hz / hd * Math.cos(e));
    }
    cam.lookAt(lookAt);
  }
  shadowFocus(body.x, Pl.car ? 0 : Pl.y, body.z);
}

// ?cam=aerial | top | plaza | gate | x,y,z,tx,ty,tz[,fov]
function fixedCamera(spec) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const named = {
    aerial: [V(150, 150, 190), V(5, 10, -10), 55],
    top: [V(10, 420, 12), V(10, 0, 10), 50],
    plaza: [V(22, 3.2, 62), V(18, 22, 0), 70],
    gate: [V(-194, 6, -40), V(-194, 9, -135), 55],
    towers: [V(-70, 30, 120), V(15, 30, 0), 55],
  };
  let pos, target, fov;
  if (named[spec]) [pos, target, fov] = named[spec];
  else {
    const n = spec.split(',').map(Number);
    if (n.length < 6 || n.some((v) => !Number.isFinite(v))) return null;
    pos = V(n[0], n[1], n[2]); target = V(n[3], n[4], n[5]); fov = n[6];
  }
  return { pos, target, fov, focus: { x: target.x, z: target.z } };
}
