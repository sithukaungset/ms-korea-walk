// Design aid: at which hours is the plaza between the towers in the sun? For a few dates it prints, hour by
// hour, the sun's place and the share of sample points on the plaza that no building shades.
//   node tools/sun_scan.mjs [YYYY-MM-DD ...]
import { readFileSync } from 'node:fs';
const D = JSON.parse(readFileSync(new URL('../data/kr_game_data.json', import.meta.url), 'utf8'));
const DEG = Math.PI / 180;

function sunPosition(dateUtcMs, latDeg, lonDeg) { // the same formulas as src/data.js
  const d = dateUtcMs / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * DEG;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const e = (23.439 - 0.00000036 * d) * DEG;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lonDeg) * DEG - ra;
  const lat = latDeg * DEG;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
  return { az: ((az / DEG) % 360 + 360) % 360, el: el / DEG };
}
const inRing = (x, z, ring) => { let c = false; for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const solids = D.buildings.filter((b) => !b.drawn_by_parts && b.style !== 'canopy' && Math.hypot(b.center_xz[0], b.center_xz[1]) < 420);
function lit(x, z, az, el) {
  if (el <= 1) return false;
  const dx = Math.sin(az * DEG), dz = -Math.cos(az * DEG), t = Math.tan(el * DEG);
  for (let s = 1; s < 400; s += 1.5) {
    const px = x + dx * s, pz = z + dz * s, h = s * t + 1; // a point a metre above the ground
    if (h > 140) break;
    for (const b of solids) if (b.height_m > h && (b.min_height_m || 0) < h && Math.abs(b.center_xz[0] - px) < 90 && Math.abs(b.center_xz[1] - pz) < 90 && inRing(px, pz, b.footprint_xz)) return false;
  }
  return true;
}
const P = D.design.towers.plaza.paving_xz, S = D.design.player.start, G = D.design.sign.at;
const samples = [];
for (let x = 0; x <= 44; x += 3) for (let z = 4; z <= 38; z += 3) if (inRing(x, z, P)) samples.push([x, z]);
const dates = process.argv.slice(2).length ? process.argv.slice(2) : ['2026-09-25', '2026-10-15', '2026-10-28', '2026-11-06'];
for (const date of dates) {
  console.log(`\n${date}   (plaza samples: ${samples.length})`);
  const [y, m, d] = date.split('-').map(Number);
  for (let hh = 9; hh <= 16.5; hh += 0.5) {
    const p = sunPosition(Date.UTC(y, m - 1, d, Math.floor(hh) - 9, (hh % 1) * 60), D.frame.origin_lat, D.frame.origin_lon);
    const share = samples.filter(([x, z]) => lit(x, z, p.az, p.el)).length / samples.length;
    console.log(`  ${String(Math.floor(hh)).padStart(2, '0')}:${hh % 1 ? '30' : '00'}  az ${p.az.toFixed(0).padStart(3)}  el ${p.el.toFixed(0).padStart(2)}  plaza ${(share * 100).toFixed(0).padStart(3)}%  start ${lit(S.x, S.z, p.az, p.el) ? 'sun' : 'shade'}  sign ${lit(G.x, G.z - 1, p.az, p.el) ? 'sun' : 'shade'}  ${'#'.repeat(Math.round(share * 30))}`);
  }
}
