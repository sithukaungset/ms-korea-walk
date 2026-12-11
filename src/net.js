// Playing together: the live connection to the walk's own server (server.mjs, /live), the other people's
// figures and name tags, and the chat. Without a server, or with "Play online" off, none of this starts.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R } from './engine.js';
import { $, G, OPT, Settings, clamp, lerp, wrapPi, yawOf, fmtLap, on, emit, hint, show, el, isTouch } from './core.js';
import { Pl } from './player.js';
import { Figure, EMOTES, cleanLook } from './figure.js';
import { Au, setEpoch, sfx } from './audio.js';
import { DJ, followRoutine } from './dj.js';
import { Cars, remoteCar, freeCar, seat } from './car.js';

export const Net = { ws: null, id: 0, room: 0, people: new Map(), clock: 0, synced: false, bestRt: 0, epoch: 0 };
const DELAY = 0.16;      // the others are shown this far in the past, between two of the server's ticks
const DANCE_ALONG = 16;  // the code, in the place of a move, for "dancing along with the crew"
let wanted = false, retry = 0, retryTimer = 0, sendAt = 0, pingAt = 0, unread = 0, group = null;
const v = new THREE.Vector3();
const now = () => performance.now() / 1000;

// ---------------------------------------------------------------- the connection
function connect() {
  if (Net.ws || !wanted) return;
  let ws;
  try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live`); } catch { status('off', 'Offline'); return; }
  Net.ws = ws;
  status('wait', 'Connecting');
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', name: Settings.v.name || 'Visitor', look: cleanLook(Settings.v.look) })); };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } try { receive(m); } catch (err) { console.error('[live]', err); } };
  ws.onclose = () => {
    if (Net.ws !== ws) return;
    const was = G.online;
    Net.ws = null; G.online = false; Net.id = 0;
    for (const p of [...Net.people.values()]) remove(p);
    if (was) line(null, 'The connection was lost. You are walking alone for now.');
    status('off', 'Offline');
    if (wanted) { retry = Math.min(30, retry ? retry * 2 : 2); clearTimeout(retryTimer); retryTimer = setTimeout(connect, retry * 1000); }
  };
  ws.onerror = () => { /* onclose follows */ };
}
function disconnect() {
  wanted = false; clearTimeout(retryTimer);
  const ws = Net.ws;
  Net.ws = null; G.online = false; Net.id = 0;
  if (ws) { ws.onclose = null; try { ws.close(); } catch { /* already closed */ } }
  for (const p of [...Net.people.values()]) remove(p);
  show('net', false); show('chat', false);
}
function send(m) { const ws = Net.ws; if (ws && ws.readyState === 1 && Net.id) ws.send(JSON.stringify(m)); }
function status(kind, text) {
  const pill = $('net');
  show(pill, wanted);
  pill.classList.toggle('on', kind === 'on'); pill.classList.toggle('off', kind === 'off');
  $('net-text').textContent = text;
}
const here = () => status('on', Net.people.size ? `${Net.people.size + 1} here` : 'Online: just you');

function receive(m) {
  switch (m.t) {
    case 'welcome': {
      Net.id = m.id; Net.room = m.room; G.online = true; retry = 0;
      Net.epoch = m.epoch; setEpoch(m.epoch, m.now);
      for (const q of m.people || []) add(q);
      for (const c of m.cars || []) if (!c.by) freeCar(c.i, c.x, c.z, c.yaw);
      if (m.ball && Array.isArray(m.ball.p)) emit('ball-net', m.ball.p, [0, 0, 0]);
      if (m.fireworksIn > 0) emit('fireworks-wait', m.fireworksIn);
      if (m.laps) laps(m.laps);
      here();
      show('chat', Settings.v.chat !== false);
      line(null, Net.people.size ? `You are online with ${Net.people.size} other${Net.people.size > 1 ? 's' : ''}. Enter opens the chat.` : 'You are online. Nobody else is here yet: share the address of this page.');
      pingAt = 0;
      break;
    }
    case 'join': add(m); here(); line(null, `${m.name} joined`); break;
    case 'leave': { const p = Net.people.get(m.id); if (p) { line(null, `${p.name} left`); remove(p); here(); } break; }
    case 'w': {
      const t = now();
      for (const s of m.s || []) {
        if (s[0] === Net.id) continue;
        const p = Net.people.get(s[0]);
        if (!p) continue;
        p.buf.push({ t, x: s[1], y: s[2], z: s[3], h: s[4], a: s[5], m: s[6], e: s[7], c: s[8], v: s[9] });
        if (p.buf.length > 12) p.buf.shift();
      }
      break;
    }
    case 'chat': {
      const p = Net.people.get(m.id), mine = m.id === Net.id;
      line(mine ? { name: m.name, color: myColor() } : p || { name: m.name, color: '#888' }, m.text);
      if (p) { p.say = m.text; p.sayUntil = G.now + clamp(2.5 + m.text.length * 0.06, 3, 9); p.tagText = null; }
      if (!mine) sfx('message', { gain: 0.6 });
      break;
    }
    case 'song':
      Net.epoch = m.epoch;
      if (Net.synced) setEpoch(m.epoch, Date.now() + Net.clock); else setEpoch(m.epoch, m.now);
      if (m.id !== Net.id) hint(`${m.by} asked the DJ for another song`, 3);
      break;
    case 'fw': emit('fireworks', m.seed, m.by, m.id === Net.id); break;
    case 'five': { const p = Net.people.get(m.id); if (p) { p.fig.playEmote('highfive'); emit('five-net', p); } break; }
    case 'ball': if (Array.isArray(m.p) && Array.isArray(m.v)) emit('ball-net', m.p, m.v); break;
    case 'car': freeCar(m.i, m.x, m.z, m.yaw); break;
    case 'lap': laps(m.laps || []); if (m.id !== Net.id) line(null, `${m.name} drove a lap of the block in ${fmtLap(m.time)}`); break;
    case 'note': line(null, m.text); hint(m.text, 3.5); break;
    case 'pong': {
      // the server's clock against this one's, taking half the round trip as the way there
      const rt = Date.now() - m.c;
      if (rt >= 0 && rt < 2000 && (!Net.synced || rt < Net.bestRt + 40)) { Net.clock = m.now + rt / 2 - Date.now(); Net.bestRt = Net.synced ? Math.min(Net.bestRt, rt) : rt; Net.synced = true; setEpoch(Net.epoch, Date.now() + Net.clock); }
      break;
    }
    default: break;
  }
}
function laps(list) { emit('lap-board', list.map((l) => ({ name: l.name, time: l.time, me: l.id === Net.id }))); }
const myColor = () => D.g.multiplayer.jackets[cleanLook(Settings.v.look).jacket];

// ---------------------------------------------------------------- the others
function add(q) {
  if (Net.people.has(q.id) || q.id === Net.id) return;
  const look = cleanLook(q.look), fig = new Figure(look);
  fig.group.visible = false;
  group.add(fig.group);
  const tag = el('div', { class: 'tag' }), say = el('div', { class: 'say' }), name = el('div', { class: 'name' });
  name.append(el('i'), document.createTextNode(q.name));
  const color = D.g.multiplayer.jackets[look.jacket];
  name.style.setProperty('--c', color);
  tag.append(say, name); tag.style.display = 'none'; say.style.display = 'none';
  $('tags').append(tag);
  Net.people.set(q.id, { id: q.id, name: q.name, look, color, fig, buf: [], x: 0, y: 0, z: 0, heading: 0, seen: false, car: null, move: -1, emote: 0, tag, sayEl: say, say: '', sayUntil: 0, tagText: null, d: 1e9 });
  sync();
}
function remove(p) {
  group.remove(p.fig.group);
  p.tag.remove();
  for (const car of Cars.list) if (car.by === p.id) freeCar(car.i);
  Net.people.delete(p.id);
  sync();
}
function sync() { G.others = [...Net.people.values()].filter((p) => p.seen); }

function place(p) {
  const b = p.buf;
  if (!b.length) return false;
  const rt = now() - DELAY;
  let i = b.length - 1;
  while (i > 0 && b[i - 1].t > rt) i--;
  const s1 = b[i], s0 = i > 0 ? b[i - 1] : s1;
  const k = s1.t > s0.t ? clamp((rt - s0.t) / (s1.t - s0.t), 0, 1.25) : 1;
  // someone who has been set down elsewhere (a new tour, a car left behind) is not slid there
  const jump = Math.hypot(s1.x - s0.x, s1.z - s0.z) > 12;
  p.x = jump ? s1.x : lerp(s0.x, s1.x, k); p.y = jump ? s1.y : lerp(s0.y, s1.y, Math.min(k, 1)); p.z = jump ? s1.z : lerp(s0.z, s1.z, k);
  p.heading = s0.h + wrapPi(s1.h - s0.h) * Math.min(k, 1);
  const s = k < 0.5 ? s0 : s1, fig = p.fig;
  if (!p.seen) { p.seen = true; sync(); }
  // in a car, the car is where they are
  if (s.c >= 0 && Cars.list[s.c]) {
    const car = remoteCar(s.c, p.x, p.z, p.heading, p.id, s.v);
    if (car) { p.car = car; seat(fig, car); fig.move = -1; fig.emote = null; return true; }
  }
  if (p.car) { p.car = null; fig.driving = false; }
  fig.group.position.set(p.x, p.y, p.z);
  fig.group.rotation.y = yawOf(p.heading);
  fig.speed = s.v; fig.air = s.a === 3; fig.vy = 0;
  if (s.m === DANCE_ALONG) { followRoutine(fig, Au.beat); p.move = DANCE_ALONG; }
  else {
    if (p.move === DANCE_ALONG) { fig.groove = -1; fig.stopMove(); }
    if (s.m !== p.move) { if (s.m >= 0 && s.m < 8) fig.playMove(s.m); else fig.stopMove(); }
    p.move = s.m;
  }
  if (s.e !== p.emote) { p.emote = s.e; if (s.e > 0 && EMOTES[s.e - 1] && fig.emote !== EMOTES[s.e - 1]) fig.playEmote(EMOTES[s.e - 1]); }
  return true;
}

function tags() {
  const cam = R.camera, w = R.cssW, h = R.cssH, bubbles = Settings.v.chat !== false;
  for (const p of Net.people.values()) {
    let shown = false;
    if (p.seen && p.fig.group.visible && p.d < 70 && G.mode !== 'photo') {
      v.set(p.x, p.y + (p.car ? 1.75 : 2.02), p.z).applyMatrix4(cam.matrixWorldInverse);
      if (v.z < -0.3) {
        v.applyMatrix4(cam.projectionMatrix);
        const px = (v.x * 0.5 + 0.5) * w, py = (0.5 - v.y * 0.5) * h;
        if (px > -80 && px < w + 80 && py > -20 && py < h + 60) {
          shown = true;
          p.tag.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
          p.tag.style.opacity = String(clamp(1.6 - p.d / 45, 0.35, 1));
        }
      }
    }
    p.tag.style.display = shown ? '' : 'none';
    const saying = bubbles && p.say && G.now < p.sayUntil ? p.say : '';
    if (saying !== p.tagText) { p.tagText = saying; p.sayEl.textContent = saying; p.sayEl.style.display = saying ? '' : 'none'; }
  }
}

// ---------------------------------------------------------------- the chat
function line(who, text) {
  const log = $('chat-log'), row = el('div', who ? {} : { class: 'sys' });
  if (who) { const n = el('span', { class: 'who' }, who.name); n.style.color = who.color; row.append(n); }
  row.append(document.createTextNode(text));
  log.append(row);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  $('chat-peek').textContent = who ? `${who.name}: ${text}` : text;
  if ($('chat').classList.contains('closed') && who) { unread++; const u = $('chat-unread'); u.textContent = String(unread); show(u, true); }
}
function openChat(yes, focus = false) {
  const c = $('chat');
  c.classList.toggle('closed', !yes);
  $('chat-head').setAttribute('aria-expanded', String(yes));
  if (yes) { unread = 0; show('chat-unread', false); const log = $('chat-log'); log.scrollTop = log.scrollHeight; if (focus) $('chat-input').focus({ preventScroll: true }); }
  else $('chat-input').blur();
}

export function initNet() {
  group = new THREE.Group(); group.name = 'people';
  R.scene.add(group);
  G.others = []; G.online = false;
  $('chat-head').addEventListener('click', () => openChat($('chat').classList.contains('closed'), !isTouch()));
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('chat-input'), text = input.value.trim();
    input.value = '';
    if (!text) { input.blur(); $('view').focus({ preventScroll: true }); return; }
    if (G.online) send({ t: 'chat', text: text.slice(0, 140) }); else line(null, 'You are offline: nobody hears that.');
  });
  $('chat-input').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); $('chat-input').blur(); $('view').focus({ preventScroll: true }); } });
  $('net').addEventListener('click', () => { if (G.online) openChat($('chat').classList.contains('closed')); else if (wanted) { retry = 0; clearTimeout(retryTimer); connect(); } });
  if (isTouch()) openChat(false);
  on('act', (what) => { if (what === 'chat' && G.mode === 'play' && G.online && Settings.v.chat !== false) openChat(true, true); });
  on('begin', () => {
    const want = Settings.v.online !== false && !OPT.offline && /^https?:$/.test(location.protocol);
    if (want && !wanted) { wanted = true; retry = 0; connect(); } else if (!want && wanted) disconnect();
  });
  on('end', disconnect);
  on('setting', (key, value) => {
    if (key === 'chat') show('chat', G.online && value !== false);
    if (key === 'look' && G.online) line(null, 'Your new look shows to the others the next time you start.');
  });
  on('net-send', send);
  on('lap', (time) => send({ t: 'lap', time: Math.round(time * 100) / 100 }));
  on('car-left', (i) => { const c = Cars.list[i]; if (c) send({ t: 'car', i, x: round(c.x), z: round(c.z), yaw: round(c.heading) }); });
}
const round = (n) => Math.round(n * 100) / 100;

export function updateNet(dt) {
  if (!G.online) return;
  // where I am, ten times a second
  const t = now();
  if (t - sendAt >= 0.1 && G.mode !== 'title') {
    sendAt = t;
    const car = Pl.car, fig = Pl.fig, sp = car ? car.speed : Pl.speed;
    const a = car ? 4 : !Pl.onGround ? 3 : sp < -0.1 ? 5 : sp > D.g.player.walk_mps * 1.3 ? 2 : sp > 0.1 ? 1 : 0;
    send({ t: 's', p: [round(Pl.x), round(Pl.y), round(Pl.z), round(car ? car.heading : Pl.heading)], a, m: DJ.dancing ? DANCE_ALONG : fig.move, e: fig.emote ? EMOTES.indexOf(fig.emote) + 1 : 0, c: car ? car.i : -1, v: round(sp) });
  }
  if (t - pingAt > (Net.synced ? 20 : 2)) { pingAt = t; send({ t: 'ping', c: Date.now() }); }

  // the others: the nearest are drawn, as many as the quality allows
  const list = [...Net.people.values()], cam = R.camera;
  for (const p of list) { p.ok = place(p); p.d = p.ok ? Math.hypot(p.x - cam.position.x, p.z - cam.position.z) : 1e9; }
  list.sort((p, q) => p.d - q.d);
  const most = D.g.multiplayer.drawn_by_quality[G.quality] || 12;
  list.forEach((p, k) => {
    const draw = p.ok && k < most && p.d < 320;
    p.fig.group.visible = draw;
    if (draw && p.d < 150) p.fig.update(dt, Au.audible ? Au.beat : null, Au.audible ? Au.rate : 1);
  });
  tags();
}
