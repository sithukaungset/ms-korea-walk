// The way into Tower A. The lobby and floor 12 are built in landmarks.js; this moves you between them.
// Neither room is mapped: the lift, the desk and the windows are a guess inside the real outline.
import { G, hint, on, show, $ } from './core.js';
import { pointInRing } from './collide.js';
import { Pl } from './player.js';
import { Tour } from './tour.js';
import { sfx } from './audio.js';
import { award } from './ach.js';

export const Office = {
  riding: false,
  level: 0,             // 0 the lobby (and the street), 12 the offices
  floorY: 43.56,
  ring: null,
  lift: { x: 0, z: 0 },
  outward: { x: 1, z: 0 },
  platform: null,
};
const REACH = 1.15;
let ride = null, welcomed = false, hinted = false;

export function groundAt(x, z) {
  if (Office.level === 12 && Office.ring && pointInRing(x, z, Office.ring)) return Office.floorY;
  return 0;
}
const nearLift = () => Math.hypot(Pl.x - Office.lift.x, Pl.z - Office.lift.z) < REACH && (Office.level === 12 ? Pl.y > 10 : Pl.y < 3);

function rideTo(level) {
  if (ride || Office.riding) return;
  const to = level === 12 ? Office.floorY : 0;
  if (Math.abs(Pl.y - to) < 0.2) return;
  Office.riding = true;
  Pl.x = Office.lift.x - Office.outward.x * 0.12;
  Pl.z = Office.lift.z - Office.outward.z * 0.12;
  Pl.speed = 0; Pl.vy = 0;
  ride = { from: Pl.y, to, level, t: 0, dur: 6.2 };
  sfx('door');
  hint(level === 12 ? 'Going up to floor 12' : 'Going down to the lobby', 6);
  show('btn-lift', false);
}

export function initOffice() {
  // E calls the lift when you are standing in it; a card that is open keeps the key
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyE' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (G.mode !== 'play' || Tour.card || !nearLift()) return;
    e.preventDefault();
    e.stopPropagation();
    rideTo(Office.level === 12 ? 0 : 12);
  }, true);
  on('act', (what) => { if (what === 'lift' && G.mode === 'play' && nearLift()) rideTo(Office.level === 12 ? 0 : 12); });
  on('start', () => { Office.level = 0; Office.riding = false; ride = null; welcomed = false; });
  on('quit', () => { Office.level = 0; Office.riding = false; ride = null; });
}

export function updateOffice(dt) {
  if (ride) {
    if (G.mode !== 'play') return;
    ride.t += dt;
    const k = Math.min(1, ride.t / ride.dur), e = k * k * (3 - 2 * k);
    Pl.y = ride.from + (ride.to - ride.from) * e;
    Pl.vy = 0; Pl.onGround = true; Pl.speed = 0;
    if (Office.platform) Office.platform.position.y = Pl.y + 0.02;
    if (k < 1) return;
    Office.level = ride.level;
    Office.riding = false;
    Pl.y = ride.to; Pl.onGround = true;
    const up = ride.level === 12;
    ride = null;
    sfx('ding');
    if (up) {
      const o = Office.outward;
      // step out of the cab so the camera can sit behind you and the window is the view
      Pl.x += o.x * 5.2; Pl.z += o.z * 5.2;
      Pl.heading = Math.atan2(o.x, -o.z); // out over the plaza
      Pl.camHeading = Pl.heading;
      Pl.dist = 4.6;
      Pl.look.yaw = 0; Pl.look.pitch = 0.22;
      award('office');
      hint('Floor 12, about 44 m up. North is the palace and Bugaksan. Walk back past the lift for the meeting rooms and the Xbox room. The rooms are a guess.', 8);
    } else {
      const o = Office.outward;
      Pl.x += o.x * 2.4; Pl.z += o.z * 2.4; // out of the cab, facing the plaza door
      Pl.heading = Math.atan2(o.x, -o.z);
      Pl.camHeading = Pl.heading;
      Pl.dist = 4.6;
      hint('Lobby. The plaza door is ahead of you.', 4);
    }
    return;
  }
  const near = G.mode === 'play' && !Pl.car && nearLift();
  show('btn-lift', near);
  if (near) {
    const up = Office.level !== 12;
    $('btn-lift-text').textContent = up ? 'Floor 12' : 'Lobby';
    if (!hinted) { hinted = true; hint(up ? 'E  takes the lift to floor 12' : 'E  takes the lift back to the lobby', 3.5); }
  } else hinted = false;
  // once, on the way in
    if (!welcomed && Office.level === 0 && Office.ring && Pl.y < 2 && pointInRing(Pl.x, Pl.z, Office.ring)) {
    welcomed = true;
    hint('Lobby of Tower A. The lift goes up to floor 12.', 4.5);
  }
}
