// The guided tour: five stops (design.tour), a compass, a marker on the next stop, a card at each, a clock.
import * as THREE from '../vendor/three.module.js';
import { D, fill } from './data.js';
import { R } from './engine.js';
import { $, G, DEG, clamp, fmtTime, headingOf, on, emit, show, el, hint, Settings, isTouch } from './core.js';
import { Pl } from './player.js';
import { sfx } from './audio.js';
import { award } from './ach.js';

export const Tour = {
  on: false,        // a tour is being walked
  index: 0,         // the stop being walked to
  t: 0,             // seconds since the start
  card: null,       // the stop whose card is open, or null
  done: false,      // the last stop has been reached: closing its card ends the tour
  target: null,     // the next stop, for the map
};
const PXD = 2.3; // compass: pixels a degree
let stopMark = null, cardAt = null, walkedAtStart = 0, lastDist = '', lastTime = '';
const v = new THREE.Vector3();

export function initTour() {
  // the compass strip: letters every 45 degrees and a tick every 15, laid out from -90 to 450
  const strip = $('compass-strip');
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (let d = -90; d <= 450; d += 15) {
    if (d % 45 === 0) { const s = el('span', d % 90 === 0 ? { class: 'major' } : {}, names[(((d / 45) % 8) + 8) % 8]); s.style.left = `${d * PXD}px`; strip.append(s); }
    else { const i = el('i'); i.style.left = `${d * PXD}px`; strip.append(i); }
  }
  stopMark = el('span', { class: 'stop' }, '●');
  stopMark.style.display = 'none';
  strip.append(stopMark);

  on('begin', (kind) => { if (kind === 'tour') start(); else stop(); });
  on('begin-roam', stop);
  on('end', stop);
  on('act', (what) => { if (what === 'card' && Tour.card && (G.mode === 'play')) closeCard(); });
}

function start() {
  Tour.on = true; Tour.index = 0; Tour.t = 0; Tour.done = false; Tour.target = D.g.tour.stops[0];
  walkedAtStart = Pl.walked;
  closeCard(true);
  show('objective', true); show('timer', true); show('marker', true);
  objective();
  hint(`${D.g.tour.name}: follow the marker to ${Tour.target.title}`, 5);
}
function stop() {
  Tour.on = false; Tour.target = null; Tour.done = false;
  closeCard(true);
  show('objective', false); show('timer', false); show('marker', false);
  stopMark.style.display = 'none';
}
function objective() {
  const s = Tour.target, n = D.g.tour.stops.length;
  if (!s) return;
  $('objective-badge').textContent = String(Tour.index + 1);
  $('objective-step').textContent = `Stop ${Tour.index + 1} of ${n}`;
  $('objective-title').textContent = s.title;
  lastDist = '';
}

function openCard(s, k) {
  const n = D.g.tour.stops.length;
  $('card-badge').textContent = String(k + 1);
  $('card-kicker').textContent = `Stop ${k + 1} of ${n}`;
  $('card-title').textContent = s.title;
  $('card-ko').textContent = s.title_ko || '';
  $('card-text').textContent = fill(s.text);
  const facts = $('card-facts');
  facts.textContent = '';
  for (const f of s.facts || []) facts.append(el('div', {}, fill(f)));
  const last = k === n - 1;
  $('card-hint').textContent = isTouch() ? (last ? 'Walk on to finish the tour' : 'Walk on to close this card') : last ? 'E finishes the tour' : 'E closes this card';
  const c = $('card');
  c.classList.add('hidden'); void c.offsetWidth; c.classList.remove('hidden'); // plays its entrance again
  Tour.card = s; cardAt = { x: Pl.x, z: Pl.z, t: G.now };
}
function closeCard(quiet = false) {
  if (!Tour.card && !quiet) return;
  Tour.card = null; cardAt = null;
  show('card', false);
  if (Tour.done && !quiet) finish();
}

function arrive() {
  const stops = D.g.tour.stops, s = stops[Tour.index];
  sfx('ding');
  openCard(s, Tour.index);
  Tour.index++;
  if (Tour.index >= stops.length) {
    Tour.done = true; Tour.target = null;
    show('objective', false); show('marker', false);
    stopMark.style.display = 'none';
    award('tour');
  } else { Tour.target = stops[Tour.index]; objective(); }
}

function finish() {
  const T = D.g.tour, t = Tour.t, par = T.par_time_s, best = Settings.v.bestTour;
  Tour.on = false; Tour.done = false;
  show('timer', false);
  const better = !best || t < best;
  if (better) Settings.set('bestTour', Math.round(t));
  $('finish-time').textContent = fmtTime(t);
  $('finish-grade').textContent = t <= par * 0.75 ? `Well under the par of ${fmtTime(par)}: you ran most of it.`
    : t <= par ? `Under the par of ${fmtTime(par)}. A brisk round of the block.`
      : t <= par * 1.6 ? `Par is ${fmtTime(par)}. You took the time to look.` : `Par is ${fmtTime(par)}. No hurry: the ginkgos are worth it.`;
  const facts = $('finish-facts');
  facts.textContent = '';
  const add = (text) => facts.append(el('div', {}, text));
  add(better ? 'Your best time yet' : `Your best: ${fmtTime(best)}`);
  add(`On foot: ${Math.round(Pl.walked - walkedAtStart)} m (the stops are ${D.computed.tour_length_m} m apart in straight lines)`);
  add(`Logos found: ${(Settings.v.hunt || []).length} of ${D.g.fun.hunt.count}`);
  sfx('fanfare');
  emit('finish');
}

export function updateTour(dt) {
  // the compass turns with the view
  const hd = ((((Pl.camHeading + Pl.look.yaw) / DEG) % 360) + 360) % 360;
  $('compass-strip').style.transform = `translateX(${(-hd * PXD).toFixed(1)}px)`;
  if (!Tour.on) return;
  if (G.mode === 'play' && !Tour.done) Tour.t += dt;
  const time = fmtTime(Tour.t);
  if (time !== lastTime) { lastTime = time; $('timer').textContent = time; }

  // a card closes when its reader walks on
  if (Tour.card && cardAt && G.mode === 'play' && Math.hypot(Pl.x - cardAt.x, Pl.z - cardAt.z) > 7 && G.now - cardAt.t > 1.5) closeCard();

  const s = Tour.target;
  if (!s) return;
  const dx = s.x - Pl.x, dz = s.z - Pl.z, d = Math.hypot(dx, dz);
  if (G.mode === 'play' && d < D.g.tour.arrive_radius_m + (Pl.car ? 2.5 : 0)) { arrive(); return; }
  const dist = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
  if (dist !== lastDist) { lastDist = dist; $('objective-dist').textContent = dist; $('marker-label').textContent = dist; }
  // on the compass, at its bearing
  const b = headingOf(dx, dz) / DEG, rel = ((((b - hd) % 360) + 540) % 360) - 180;
  stopMark.style.display = '';
  stopMark.style.left = `${(hd + rel) * PXD}px`;

  // the marker stands over the stop; when the stop is out of view it waits at the edge of the screen, on its side
  const cam = R.camera, w = R.cssW, h = R.cssH, m = 46;
  v.set(s.x, 2.6, s.z).applyMatrix4(cam.matrixWorldInverse);
  const front = v.z < -0.05;
  v.applyMatrix4(cam.projectionMatrix);
  let nx = v.x, ny = v.y;
  if (!front) { nx = -nx; ny = -ny; }
  let px = (nx * 0.5 + 0.5) * w, py = (0.5 - ny * 0.5) * h;
  const inside = front && px > m && px < w - m && py > m + 70 && py < h - m;
  if (!inside) {
    // out along the line from the middle of the screen to where it would be
    let ax = px - w / 2, ay = py - h / 2;
    if (!front) ay = Math.abs(ay) + h; // behind: it goes to the bottom, left or right
    const k = Math.min((w / 2 - m) / Math.max(1e-3, Math.abs(ax)), (h / 2 - m - 40) / Math.max(1e-3, Math.abs(ay)));
    px = w / 2 + ax * k; py = h / 2 + 20 + ay * k;
  }
  const mk = $('marker');
  mk.classList.toggle('edge', !inside);
  mk.style.transform = `translate(${px.toFixed(1)}px, ${clamp(py, m, h - m).toFixed(1)}px)`;
}
