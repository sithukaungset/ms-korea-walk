// Prints what the cached OpenStreetMap snapshot holds. A reading aid for whoever edits build_data.mjs; not part of the build.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { toLocal, FRAME } from './frame.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(await readFile(join(here, 'cache', 'osm_raw.json'), 'utf8'));
const els = raw.elements;
const centre = (e) => {
  if (e.type === 'node') return toLocal(e.lat, e.lon);
  const b = e.bounds; if (!b) return [NaN, NaN];
  return toLocal((b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2);
};
const dist = (e) => { const [x, z] = centre(e); return Math.hypot(x, z); };
const inStudy = (e) => { const [x, z] = centre(e); return Math.abs(x) <= FRAME.study_half_m && Math.abs(z) <= FRAME.study_half_m; };
const tally = (list, key) => { const m = new Map(); for (const e of list) { const k = key(e); if (k == null) continue; m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const show = (title, rows, n = 30) => console.log(`\n== ${title}\n` + rows.slice(0, n).map(([k, v]) => `  ${String(v).padStart(5)}  ${k}`).join('\n'));
const T = (e) => e.tags || {};

const buildings = els.filter((e) => T(e).building && e.type !== 'node');
const parts = els.filter((e) => T(e)['building:part']);
console.log(`buildings: ${buildings.length} (in study area ${buildings.filter(inStudy).length}); building parts: ${parts.length}`);
console.log(`  with height: ${buildings.filter((e) => T(e).height).length}, with levels: ${buildings.filter((e) => T(e)['building:levels']).length}, with neither: ${buildings.filter((e) => !T(e).height && !T(e)['building:levels']).length}`);
show('building=*', tally(buildings, (e) => T(e).building));
show('highway=* (ways)', tally(els.filter((e) => e.type === 'way' && T(e).highway), (e) => T(e).highway));
show('highway=* (nodes)', tally(els.filter((e) => e.type === 'node' && T(e).highway), (e) => T(e).highway));
show('other keys', tally(els.filter((e) => !T(e).building && !T(e).highway), (e) => ['natural', 'landuse', 'leisure', 'barrier', 'amenity', 'historic', 'tourism', 'railway', 'office', 'man_made', 'waterway', 'building:part', 'area:highway'].filter((k) => T(e)[k]).map((k) => `${k}=${T(e)[k]}`).join(' + ') || '(none)'), 60);

console.log('\n== named buildings within 330 m, nearest first');
for (const e of buildings.filter((e) => T(e).name && dist(e) < 330).sort((a, b) => dist(a) - dist(b))) {
  const [x, z] = centre(e);
  console.log(`  ${e.type[0]}${e.id}  x ${x.toFixed(0).padStart(5)} z ${z.toFixed(0).padStart(5)}  h=${T(e).height || '-'} lv=${T(e)['building:levels'] || '-'} ${T(e).building}  ${T(e).name}${T(e)['name:en'] ? ' / ' + T(e)['name:en'] : ''}`);
}
console.log('\n== named roads');
for (const [k, v] of tally(els.filter((e) => e.type === 'way' && T(e).highway && T(e).name), (e) => `${T(e).name}${T(e)['name:en'] ? ' / ' + T(e)['name:en'] : ''}  [${T(e).highway}, lanes ${T(e).lanes || '-'}]`)) console.log(`  ${String(v).padStart(3)}  ${k}`);
console.log('\n== historic, tourism, railway, office and man_made within 330 m');
for (const e of els.filter((e) => (T(e).historic || T(e).tourism || T(e).railway || T(e).office || T(e).man_made) && dist(e) < 330).sort((a, b) => dist(a) - dist(b))) {
  const [x, z] = centre(e);
  const k = ['historic', 'tourism', 'railway', 'office', 'man_made'].filter((k) => T(e)[k]).map((k) => `${k}=${T(e)[k]}`).join(' ');
  console.log(`  ${e.type[0]}${e.id}  x ${x.toFixed(0).padStart(5)} z ${z.toFixed(0).padStart(5)}  ${k}  ${T(e).name || ''}${T(e)['name:en'] ? ' / ' + T(e)['name:en'] : ''}`);
}
console.log('\n== everything within 75 m of the origin that is not a plain building');
for (const e of els.filter((e) => dist(e) < 75).sort((a, b) => dist(a) - dist(b))) {
  const [x, z] = centre(e);
  const t = { ...T(e) }; for (const k of Object.keys(t)) if (/^addr:|^name:(?!en)|phone|website|wikidata|wikipedia|source/.test(k)) delete t[k];
  console.log(`  ${e.type[0]}${e.id}  x ${x.toFixed(0).padStart(4)} z ${z.toFixed(0).padStart(4)}  ${e.geometry ? e.geometry.length + ' pts' : ''}  ${JSON.stringify(t)}`);
}
