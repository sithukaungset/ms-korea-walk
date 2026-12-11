// The map: drawn once from the data pack, shown turning in the corner and, with M, whole and north up.
import { D } from './data.js';
import { W } from './world.js';
import { $, G, TAU, on, show, Settings, isTouch } from './core.js';
import { Pl } from './player.js';
import { Tour } from './tour.js';
import { Cars } from './car.js';
import { Fun } from './fun.js';

let base = null, K = 1;          // the drawn map and its pixels a metre
let mini = null, big = null, open = false, tick = 0, labels = [];
const LOGO = ['#f25022', '#7fba00', '#00a4ef', '#ffb900'];

function drawBase() {
  const half = D.half, size = 1536;
  K = size / (2 * half);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  const X = (x) => (x + half) * K, Z = (z) => (z + half) * K;
  const ring = (xz) => { c.beginPath(); xz.forEach((p, i) => (i ? c.lineTo(X(p[0]), Z(p[1])) : c.moveTo(X(p[0]), Z(p[1])))); c.closePath(); };
  const line = (xz) => { c.beginPath(); xz.forEach((p, i) => (i ? c.lineTo(X(p[0]), Z(p[1])) : c.moveTo(X(p[0]), Z(p[1])))); };
  c.fillStyle = '#ece8e0'; c.fillRect(0, 0, size, size);
  c.lineJoin = 'round'; c.lineCap = 'round';
  // the palace courts, then the mapped areas
  for (const zone of D.g.landmarks.traditional_zones_xz) { ring(zone.xz); c.fillStyle = '#f1e7cf'; c.fill(); }
  const fillOf = { grass: '#cfe2b3', garden: '#c7deab', park: '#cfe2b3', wood: '#b6d39a', planting: '#bcd6a0', pitch: '#bfdcae', water: '#a8d2e6', heritage_site: '#eadfc2', plaza: '#f3f0ea', parking: '#dedbd4', parking_space: '#dedbd4', construction: '#e4d9c8', island: '#e3e0d8' };
  for (const a of D.areas.slice().sort((p, q) => q.area_m2 - p.area_m2)) { const f = fillOf[a.kind]; if (!f) continue; ring(a.xz); c.fillStyle = f; c.fill(); }
  const plaza = D.g.towers.plaza; if (plaza) { ring(plaza.paving_xz); c.fillStyle = '#f6f3ed'; c.fill(); }
  for (const s of D.streams || []) { line(s.xz); c.strokeStyle = '#a8d2e6'; c.lineWidth = Math.max(1.5, s.width_m * K); c.stroke(); }
  // paths, then streets: an edge first, the surface over it
  for (const p of D.paths) { line(p.xz); c.strokeStyle = '#faf8f4'; c.lineWidth = Math.max(1, p.width_m * K * 0.8); c.stroke(); }
  for (const r of D.roads) { line(r.xz); c.strokeStyle = '#c4bfb5'; c.lineWidth = r.width_m * K + 2; c.stroke(); }
  for (const r of D.roads) { line(r.xz); c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1, r.width_m * K); c.stroke(); }
  // trees, in their colours
  for (const t of W.trees) { c.beginPath(); c.arc(X(t.x), Z(t.z), Math.max(1.4, t.crown * K * 0.8), 0, TAU); c.fillStyle = t.col; c.globalAlpha = 0.55; c.fill(); }
  c.globalAlpha = 1;
  // buildings
  const styleFill = { tower: '#0f6cbd', gate: '#a8452f', pavilion: '#a8452f', traditional: '#b98a6a', canopy: '#e1ded8', hoarding: '#e4d9c8' };
  for (const b of D.buildings) {
    if (Math.abs(b.center_xz[0]) > half + 60 || Math.abs(b.center_xz[1]) > half + 60) continue;
    ring(b.footprint_xz);
    c.fillStyle = styleFill[b.style] || '#d6d0c5'; c.fill();
    c.strokeStyle = b.style === 'tower' ? '#0c518f' : 'rgba(120,112,98,0.55)'; c.lineWidth = 1; c.stroke();
  }
  for (const w of D.walls) {
    if (w.kind !== 'city_wall' && w.kind !== 'wall') continue;
    line(w.xz); c.strokeStyle = w.kind === 'city_wall' ? '#8a7a5e' : '#b3aa9a'; c.lineWidth = w.kind === 'city_wall' ? 2.4 : 1; c.stroke();
  }
  return cv;
}

// What the big map names. Streets are named once each, on their longest stretch inside the area.
function makeLabels() {
  const out = [];
  const A = D.towers[0], B = D.towers[1];
  out.push({ x: A.center_xz[0], z: A.center_xz[1], text: 'Tower A', sub: 'Microsoft Korea', kind: 'tower' });
  if (B) out.push({ x: B.center_xz[0], z: B.center_xz[1], text: 'Tower B', kind: 'tower' });
  const gate = D.buildings.find((b) => b.style === 'gate'), pav = D.buildings.find((b) => b.style === 'pavilion');
  if (gate) out.push({ x: gate.center_xz[0], z: gate.center_xz[1] - 14, text: 'Gwanghwamun', kind: 'place' });
  if (pav) out.push({ x: pav.center_xz[0], z: pav.center_xz[1] - 11, text: 'Dongsipjagak', kind: 'place' });
  const site = D.areas.filter((a) => a.kind === 'heritage_site').sort((p, q) => q.area_m2 - p.area_m2)[0];
  if (site) { const cx = site.xz.reduce((s, p) => s + p[0], 0) / site.xz.length, cz = site.xz.reduce((s, p) => s + p[1], 0) / site.xz.length; out.push({ x: cx, z: cz, text: 'Site of Uijeongbu', kind: 'place' }); }
  const sejong = D.points.find((p) => p.kind === 'statue' && /sejong/i.test(p.name_en || ''));
  if (sejong) out.push({ x: sejong.x, z: sejong.z - 9, text: 'King Sejong', kind: 'place' });
  out.push({ x: -150, z: -215, text: 'Gyeongbokgung', kind: 'place' });
  const byName = new Map();
  for (const r of D.roads) {
    if (!r.name_en || !['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(r.kind)) continue;
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Math.abs(mx) > D.half - 30 || Math.abs(mz) > D.half - 30 || len < 38) continue;
      const best = byName.get(r.name_en);
      if (!best || len > best.len) byName.set(r.name_en, { len, x: mx, z: mz, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), text: r.name_en, kind: 'street' });
    }
  }
  out.push(...[...byName.values()].sort((p, q) => q.len - p.len).slice(0, 14));
  return out;
}

export function initMap() {
  base = drawBase();
  labels = makeLabels();
  mini = $('minimap'); big = $('bigmap-canvas');
  const S = D.g.fun.map.size_px, dpr = Math.min(2, devicePixelRatio || 1);
  mini.width = mini.height = Math.round(S * dpr);
  mini.addEventListener('click', () => toggle(true));
  $('bigmap').addEventListener('click', () => toggle(false));
  on('act', (what) => { if (what === 'map' && (G.mode === 'play' || open)) toggle(!open); });
  on('close-modal', () => { if (open) toggle(false); });
  on('begin', () => toggle(false));
  on('end', () => toggle(false));
  on('finish', () => toggle(false));
}
function toggle(yes) {
  if (yes === open) return;
  if (yes && G.mode !== 'play') return;
  open = yes;
  G.modal = yes || G.mode === 'photo';
  show('bigmap', yes);
  if (yes) {
    const r = big.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    big.width = big.height = Math.max(256, Math.round(r.width * dpr));
    drawBig();
  }
}

const logo = (c, x, y, s) => { LOGO.forEach((col, k) => { c.fillStyle = col; c.fillRect(x - s + (k % 2) * (s + 0.5), y - s + Math.floor(k / 2) * (s + 0.5), s - 0.5, s - 0.5); }); };
function arrow(c, x, y, a, s) {
  c.save(); c.translate(x, y); c.rotate(a);
  c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.72, s * 0.8); c.lineTo(0, s * 0.42); c.lineTo(-s * 0.72, s * 0.8); c.closePath();
  c.fillStyle = '#0f6cbd'; c.fill(); c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1.5, s * 0.22); c.stroke();
  c.restore();
}
function dot(c, x, y, r, fill, edge = '#ffffff') { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); c.strokeStyle = edge; c.lineWidth = Math.max(1, r * 0.35); c.stroke(); }

function drawMini() {
  const c = mini.getContext('2d'), S = mini.width, range = D.g.fun.map.range_m, s = S / (2 * range), h = Pl.camHeading, body = Pl.car || Pl;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#ece8e0'; c.fillRect(0, 0, S, S);
  c.save();
  c.translate(S / 2, S / 2); c.rotate(-h);
  c.imageSmoothingQuality = 'high';
  c.drawImage(base, (-D.half - body.x) * s, (-D.half - body.z) * s, 2 * D.half * s, 2 * D.half * s);
  c.restore();
  // where something is on the turning map; things out of range wait at the rim
  const cs = Math.cos(h), sn = Math.sin(h), u = S / 176;
  const at = (x, z, rim = false) => {
    const dx = (x - body.x) * s, dz = (z - body.z) * s;
    let px = dx * cs + dz * sn, py = -dx * sn + dz * cs;
    const d = Math.hypot(px, py), lim = S / 2 - 9 * u;
    if (d > lim) { if (!rim) return null; px *= lim / d; py *= lim / d; }
    return [S / 2 + px, S / 2 + py, d > lim];
  };
  let p;
  if (D.g.dj.enabled && (p = at(D.g.dj.at.x, D.g.dj.at.z))) { dot(c, p[0], p[1], 5 * u, '#8661c5'); c.fillStyle = '#fff'; c.font = `700 ${7 * u}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('♪', p[0], p[1] + 0.5 * u); }
  for (const car of Cars.list) if (car !== Pl.car && (p = at(car.x, car.z))) { c.save(); c.translate(p[0], p[1]); c.rotate(car.heading - h); c.fillStyle = D.g.cars.colors[car.i % 4]; c.strokeStyle = '#fff'; c.lineWidth = u; c.beginPath(); c.rect(-2.2 * u, -4 * u, 4.4 * u, 8 * u); c.fill(); c.stroke(); c.restore(); }
  if (Fun.ball && (p = at(Fun.ball.x, Fun.ball.z))) dot(c, p[0], p[1], 2.6 * u, '#ffffff', '#1c1e22');
  for (const t of Fun.tiles) if (!t.found && Math.hypot(t.x - body.x, t.z - body.z) < 45 && (p = at(t.x, t.z))) logo(c, p[0], p[1], 3.2 * u);
  for (const o of G.others || []) if ((p = at(o.x, o.z))) dot(c, p[0], p[1], 3.4 * u, o.color || '#ffffff', '#1c1e22');
  if (Tour.target && (p = at(Tour.target.x, Tour.target.z, true))) { dot(c, p[0], p[1], 6 * u, '#d83b01'); c.fillStyle = '#fff'; c.font = `700 ${8 * u}px "Segoe UI", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(Tour.index + 1), p[0], p[1] + 0.5 * u); }
  // north, on the rim
  const nx = S / 2 + Math.sin(-h) * (S / 2 - 11 * u), ny = S / 2 - Math.cos(-h) * (S / 2 - 11 * u);
  dot(c, nx, ny, 7 * u, '#ffffff', '#c8c4bb'); c.fillStyle = '#d13438'; c.font = `700 ${9 * u}px "Segoe UI", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', nx, ny + 0.5 * u);
  arrow(c, S / 2, S / 2, body.heading - h, 8 * u);
}

function drawBig() {
  const c = big.getContext('2d'), S = big.width, s = S / (2 * D.half), u = S / 800, body = Pl.car || Pl;
  const X = (x) => (x + D.half) * s, Z = (z) => (z + D.half) * s;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingQuality = 'high';
  c.drawImage(base, 0, 0, S, S);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  const text = (t, x, y, px, fill, weight = 600, halo = 'rgba(255,255,255,0.9)') => { c.font = `${weight} ${px * u}px "Segoe UI", "Malgun Gothic", sans-serif`; c.strokeStyle = halo; c.lineWidth = 3 * u; c.strokeText(t, x, y); c.fillStyle = fill; c.fillText(t, x, y); };
  for (const l of labels) {
    if (l.kind === 'street') {
      c.save(); c.translate(X(l.x), Z(l.z));
      let a = l.angle; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
      c.rotate(a); text(l.text, 0, 0, 9.5, '#6b6558', 500); c.restore();
    } else if (l.kind === 'tower') { text(l.text, X(l.x), Z(l.z) - (l.sub ? 5 * u : 0), 11, '#ffffff', 700, '#0c518f'); if (l.sub) text(l.sub, X(l.x), Z(l.z) + 7 * u, 9, '#ffffff', 600, '#0c518f'); }
    else text(l.text, X(l.x), Z(l.z), 11, '#7a3a22', 700);
  }
  // the tour's stops, the booth, the cars, the ball, the logos found, the others, and you
  D.g.tour.stops.forEach((st, k) => {
    const seen = Tour.on ? k < Tour.index : false, next = Tour.on && k === Tour.index;
    dot(c, X(st.x), Z(st.z), (next ? 9 : 7) * u, next ? '#d83b01' : seen ? '#8a8886' : '#ffffff', next ? '#ffffff' : '#d83b01');
    c.fillStyle = next || seen ? '#ffffff' : '#d83b01'; c.font = `700 ${9 * u}px "Segoe UI", sans-serif`; c.fillText(String(k + 1), X(st.x), Z(st.z) + 0.5 * u);
  });
  if (D.g.dj.enabled) { const a = D.g.dj.at; dot(c, X(a.x), Z(a.z), 7 * u, '#8661c5'); c.fillStyle = '#fff'; c.font = `700 ${10 * u}px sans-serif`; c.fillText('♪', X(a.x), Z(a.z) + 0.5 * u); }
  for (const car of Cars.list) { if (car === Pl.car) continue; c.save(); c.translate(X(car.x), Z(car.z)); c.rotate(car.heading); c.fillStyle = D.g.cars.colors[car.i % 4]; c.strokeStyle = '#fff'; c.lineWidth = u; c.beginPath(); c.rect(-2.6 * u, -4.6 * u, 5.2 * u, 9.2 * u); c.fill(); c.stroke(); c.restore(); }
  if (Fun.ball) dot(c, X(Fun.ball.x), Z(Fun.ball.z), 3 * u, '#ffffff', '#1c1e22');
  for (const t of Fun.tiles) if (t.found) logo(c, X(t.x), Z(t.z), 4 * u);
  for (const o of G.others || []) { dot(c, X(o.x), Z(o.z), 4.5 * u, o.color || '#ffffff', '#1c1e22'); if (o.name) text(o.name, X(o.x), Z(o.z) - 11 * u, 9.5, '#1c1e22', 600); }
  arrow(c, X(body.x), Z(body.z), body.heading, 11 * u);
  // a scale, the north, the count of logos
  const bar = 100 * s, bx = 18 * u, by = S - 20 * u;
  c.strokeStyle = '#3b3a39'; c.lineWidth = 2 * u; c.beginPath(); c.moveTo(bx, by - 4 * u); c.lineTo(bx, by); c.lineTo(bx + bar, by); c.lineTo(bx + bar, by - 4 * u); c.stroke();
  c.textAlign = 'left'; text('100 m', bx + bar + 8 * u, by - 2 * u, 10, '#3b3a39', 600);
  if (Fun.tiles.length) { c.textAlign = 'right'; logo(c, S - 22 * u, by - 3 * u, 6 * u); text(`${Fun.found} / ${Fun.tiles.length} found`, S - 36 * u, by - 2 * u, 10, '#3b3a39', 600); }
  c.textAlign = 'center';
  dot(c, S - 24 * u, 24 * u, 12 * u, '#ffffff', '#c8c4bb'); c.fillStyle = '#d13438'; c.font = `700 ${12 * u}px "Segoe UI", sans-serif`; c.fillText('N', S - 24 * u, 25 * u);
  c.fillStyle = '#d13438'; c.beginPath(); c.moveTo(S - 24 * u, 6 * u); c.lineTo(S - 28 * u, 13 * u); c.lineTo(S - 20 * u, 13 * u); c.closePath(); c.fill();
}

export function updateMap() {
  const want = G.mode === 'play' && Settings.v.map !== false && !isTouch() && !open;
  if (mini.classList.contains('hidden') === want) show(mini, want);
  tick++;
  if (want && tick % 2 === 0) drawMini();
  if (open && tick % 6 === 0) drawBig();
}
