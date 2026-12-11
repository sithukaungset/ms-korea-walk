// Draws the data pack as a plan (SVG), north up, with a metre grid: the sheet from which the positions in
// design.mjs are read. Not part of the build.
//
//   node tools/plan.mjs                      whole walkable area  -> tools/cache/plan.svg
//   node tools/plan.mjs --half 110 --px 5    close-up of the towers
//   node tools/plan.mjs --cx -150 --cz -120 --half 90 --px 6 --out gate
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const D = JSON.parse(await readFile(join(here, '..', 'data', 'kr_game_data.json'), 'utf8'));
const half = +arg('--half', D.frame.study_half_m + 20), px = +arg('--px', 2), cx = +arg('--cx', 0), cz = +arg('--cz', 0);
const name = arg('--out', 'plan');
const W = Math.round(2 * half * px);
const X = (x) => ((x - cx + half) * px).toFixed(1), Z = (z) => ((z - cz + half) * px).toFixed(1);
const near = (pts) => pts.some(([x, z]) => Math.abs(x - cx) < half + 30 && Math.abs(z - cz) < half + 30);
const poly = (pts, attrs) => `<polygon points="${pts.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ')}" ${attrs}/>`;
const line = (pts, attrs) => `<polyline points="${pts.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ')}" fill="none" ${attrs}/>`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const text = (x, z, s, size = 9, fill = '#111', extra = '') => `<text x="${X(x)}" y="${Z(z)}" font-size="${size}" fill="${fill}" text-anchor="middle" font-family="Segoe UI, Malgun Gothic, sans-serif" ${extra}>${esc(s)}</text>`;

const out = [];
const scale = +arg('--scale', 1); // enlarges the whole sheet, text included
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * scale)}" height="${Math.round(W * scale)}" viewBox="0 0 ${W} ${W}"><rect width="100%" height="100%" fill="#e9e6df"/>`);
const areaFill = { grass: '#b9d59a', garden: '#a8cf8b', park: '#c4dba6', wood: '#8fbf7a', planting: '#9cc98a', water: '#9cc4e4', plaza: '#f4f0e6', parking: '#c9c9cc', parking_space: '#b4b4ba', heritage_site: '#e2c9a0', construction: '#d8c7b0', island: '#d4d4d4', pitch: '#a5d6a7' };
for (const a of D.areas.filter((a) => near(a.xz)).sort((p, q) => q.area_m2 - p.area_m2)) out.push(poly(a.xz, `fill="${areaFill[a.kind] || '#ddd'}" stroke="#0002" stroke-width="0.5"`));
for (const s of D.streams.filter((s) => near(s.xz))) out.push(line(s.xz, `stroke="#7fb2de" stroke-width="${s.width_m * px}"`));
for (const p of D.paths.filter((p) => near(p.xz))) out.push(line(p.xz, `stroke="${p.kind === 'crossing' ? '#ffffff' : p.kind === 'steps' ? '#c58a5a' : '#d9cfbd'}" stroke-width="${Math.max(1, p.width_m * px * (p.kind === 'crossing' ? 1 : 0.6))}" ${p.kind === 'crossing' ? 'stroke-dasharray="2 2"' : ''}`));
for (const r of D.roads.filter((r) => near(r.xz))) out.push(line(r.xz, `stroke="#8d9199" stroke-width="${r.width_m * px}" stroke-linecap="round" stroke-linejoin="round"`));
for (const r of D.roads.filter((r) => near(r.xz) && r.oneway)) out.push(line(r.xz, `stroke="#fff8" stroke-width="1" stroke-dasharray="6 6"`));
for (const w of D.walls.filter((w) => near(w.xz))) out.push(line(w.xz, `stroke="${w.kind === 'city_wall' ? '#5b3d2a' : w.kind === 'hedge' ? '#3d7a35' : '#7a6a5a'}" stroke-width="${w.kind === 'city_wall' ? 3 : 1.5}"`));
const styleFill = { tower: '#2b6cb0', glass: '#7fa6c9', office: '#b7b0a6', low: '#cfc6b8', hanok: '#6d5a4a', palace: '#8a3b2f', canopy: '#d9d9d9', hoarding: '#c9a36b', gate: '#b23a2b', pavilion: '#b23a2b' };
for (const b of D.buildings.filter((b) => near(b.footprint_xz) && !b.drawn_by_parts)) out.push(poly(b.footprint_xz, `fill="${styleFill[b.style] || '#bbb'}" stroke="#0006" stroke-width="0.6" ${b.part ? 'fill-opacity="0.75"' : ''}`));
for (const t of D.trees.filter((t) => near([[t.x, t.z]]))) out.push(`<circle cx="${X(t.x)}" cy="${Z(t.z)}" r="${1.6 * px}" fill="${t.status === 'mapped' ? '#1b7f2a' : t.status === 'assumed street tree' ? '#c9a227' : '#4c9a45'}" fill-opacity="0.7"/>`);
const pointColor = { crossing: '#fff', traffic_signals: '#e53935', bus_stop: '#1565c0', subway_entrance: '#6a1b9a', bench: '#795548', statue: '#ff8f00', office: '#00897b', bicycle_rental: '#43a047', video_wall: '#d81b60', flagpole: '#000' };
for (const p of D.points.filter((p) => near([[p.x, p.z]]))) out.push(`<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="${p.kind === 'statue' ? 4 : 2.5}" fill="${pointColor[p.kind] || '#000'}" stroke="#000" stroke-width="0.5"><title>${esc(p.kind + ' ' + (p.name_en || p.name || ''))}</title></circle>`);
// grid and labels
const step = half > 200 ? 50 : half > 80 ? 20 : 10;
for (let v = Math.ceil((cx - half) / step) * step; v <= cx + half; v += step) out.push(`<line x1="${X(v)}" y1="0" x2="${X(v)}" y2="${W}" stroke="#0002" stroke-width="${v === 0 ? 1.2 : 0.5}"/>` + text(v, cz - half + 8 / px, `x ${v}`, 9, '#444'));
for (let v = Math.ceil((cz - half) / step) * step; v <= cz + half; v += step) out.push(`<line x1="0" y1="${Z(v)}" x2="${W}" y2="${Z(v)}" stroke="#0002" stroke-width="${v === 0 ? 1.2 : 0.5}"/>` + `<text x="3" y="${(+Z(v) - 2).toFixed(1)}" font-size="9" fill="#444" font-family="Segoe UI, sans-serif">z ${v}</text>`);
const sh = D.frame.study_half_m;
out.push(`<rect x="${X(-sh)}" y="${Z(-sh)}" width="${2 * sh * px}" height="${2 * sh * px}" fill="none" stroke="#d32f2f" stroke-width="1.5" stroke-dasharray="8 5"/>`);
for (const b of D.buildings.filter((b) => (b.name_en || b.name) && near([b.center_xz]) && !b.part && (px >= 4 || b.area_m2 > 500))) out.push(text(b.center_xz[0], b.center_xz[1], `${b.name_en || b.name} ${b.height_m}m${b.height_status === 'assumed' ? '?' : ''}`, 8.5, '#000', 'paint-order="stroke" stroke="#fff" stroke-width="2.5"'));
for (const a of D.areas.filter((a) => (a.name_en || a.name) && near(a.xz) && (px >= 4 || a.area_m2 > 800))) { const c = a.xz.reduce((s, p) => [s[0] + p[0] / a.xz.length, s[1] + p[1] / a.xz.length], [0, 0]); out.push(text(c[0], c[1], `${a.name_en || a.name} [${a.kind}]`, 8, '#1b5e20', 'paint-order="stroke" stroke="#fff" stroke-width="2.5"')); }
const seen = new Set();
for (const r of D.roads.filter((r) => (r.name_en || r.name) && near(r.xz) && r.length_m > 25)) { const key = (r.name_en || r.name) + Math.round(r.xz[0][0] / 120) + Math.round(r.xz[0][1] / 120); if (seen.has(key)) continue; seen.add(key); const m = r.xz[Math.floor(r.xz.length / 2)]; out.push(text(m[0], m[1], r.name_en || r.name, 8, '#283593', 'paint-order="stroke" stroke="#fff" stroke-width="2.5" font-style="italic"')); }
for (const p of D.points.filter((p) => (p.kind === 'statue' || (p.kind === 'office' && px >= 4)) && near([[p.x, p.z]]) && (p.name_en || p.name))) out.push(text(p.x, p.z - 5 / px, p.name_en || p.name, 7.5, '#bf360c', 'paint-order="stroke" stroke="#fff" stroke-width="2.5"'));
// what design.mjs places, when it has been filled in
const mark = (x, z, label, color = '#d500f9') => out.push(`<circle cx="${X(x)}" cy="${Z(z)}" r="5" fill="none" stroke="${color}" stroke-width="2"/>` + text(x, z + 14 / px, label, 9, color, 'font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3"'));
const st = (D.design.player || {}).start;
if (st) mark(st.x, st.z, 'START');
for (const d of D.doors || []) out.push(`<line x1="${X(d.x)}" y1="${Z(d.z)}" x2="${X(d.x + d.outward_xz[0] * 5)}" y2="${Z(d.z + d.outward_xz[1] * 5)}" stroke="#d500f9" stroke-width="2.5"/>` + text(d.x + d.outward_xz[0] * 7, d.z + d.outward_xz[1] * 7, d.id, 7.5, '#d500f9', 'paint-order="stroke" stroke="#fff" stroke-width="2.5"'));
for (const [i, gt] of (D.race_gates || []).entries()) out.push(`<line x1="${X(gt.x - gt.along_xz[1] * 4.5)}" y1="${Z(gt.z + gt.along_xz[0] * 4.5)}" x2="${X(gt.x + gt.along_xz[1] * 4.5)}" y2="${Z(gt.z - gt.along_xz[0] * 4.5)}" stroke="#c62828" stroke-width="3"/>` + text(gt.x, gt.z - 6 / px, `G${i}`, 9, '#c62828', 'font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3"'));
if (D.design.fun && D.design.fun.ball) mark(D.design.fun.ball.home.x, D.design.fun.ball.home.z, 'ball', '#555');
for (const [i, s] of ((D.design.tour || {}).stops || []).entries()) mark(s.x, s.z, `${i + 1} ${s.id}`, '#0f6cbd');
if (D.design.dj && D.design.dj.at) mark(D.design.dj.at.x, D.design.dj.at.z, 'DJ', '#e65100');
for (const [i, c] of ((D.design.cars || {}).stalls || []).entries()) mark(c.x, c.z, `car ${i + 1}`, '#2e7d32');
if (D.design.sign && D.design.sign.at) mark(D.design.sign.at.x, D.design.sign.at.z, 'SIGN', '#000');
out.push('</svg>');
const file = join(here, 'cache', `${name}.svg`);
await writeFile(file, out.join('\n'));
console.log(`wrote ${file} (${W} px square, ${px} px per metre, centre ${cx}, ${cz})`);
