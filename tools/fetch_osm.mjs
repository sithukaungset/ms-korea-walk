// Step 1 of the data build: download the OpenStreetMap snapshot round The K Twin Towers (Microsoft Korea)
// and keep it, untouched, in tools/cache/osm_raw.json. build_data.mjs turns that file into the game's data pack.
//
//   node tools/fetch_osm.mjs            download (skips when the cache exists)
//   node tools/fetch_osm.mjs --force    download again
//
// Data © OpenStreetMap contributors, ODbL 1.0.
import { writeFile, mkdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { overpass } from './overpass.mjs';
import { FRAME, bboxLatLon } from './frame.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'cache', 'osm_raw.json');
const force = process.argv.includes('--force');

if (!force) {
  try { await access(out); console.log(`${out} exists; use --force to download again`); process.exit(0); } catch { /* not there yet */ }
}

// The snapshot covers the far (backdrop) box: everything walkable lies inside the smaller study area.
const b = bboxLatLon(FRAME.backdrop_half_m);
const bbox = `${b.south.toFixed(6)},${b.west.toFixed(6)},${b.north.toFixed(6)},${b.east.toFixed(6)}`;
const query = `[out:json][timeout:120][bbox:${bbox}];
(
  way["building"];
  relation["building"];
  way["building:part"];
  relation["building:part"];
  way["highway"];
  node["highway"~"crossing|traffic_signals|bus_stop|street_lamp"];
  node["natural"="tree"];
  way["natural"~"tree_row|water|wood|scrub"];
  relation["natural"~"water|wood"];
  way["landuse"~"grass|forest|meadow|flowerbed|recreation_ground|village_green"];
  way["leisure"~"park|garden|pitch|playground"];
  relation["leisure"~"park|garden"];
  way["barrier"];
  node["barrier"~"bollard|gate"];
  way["amenity"~"parking|fountain"];
  node["amenity"~"bench|fountain|parking_entrance|bicycle_rental|cafe|restaurant"];
  node["historic"];
  way["historic"];
  relation["historic"];
  node["tourism"];
  way["tourism"];
  node["railway"~"subway_entrance|station"];
  node["office"];
  node["man_made"];
  way["man_made"];
  way["waterway"];
  way["area:highway"];
);
out body geom qt;`;

console.log(`Overpass query for bbox ${bbox} (${FRAME.backdrop_half_m} m either side of Tower A)`);
let result = null;
for (let round = 1; round <= 4 && !result; round++) {
  try {
    result = await overpass(query, { timeoutMs: 180000 });
  } catch (e) {
    console.error(`round ${round}: ${e.message}`);
    if (round === 4) throw e;
    await new Promise((r) => setTimeout(r, 15000 * round));
  }
}
const { json, mirror } = result;
const count = (t) => json.elements.filter((e) => e.type === t).length;
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), mirror, bbox, osm_base: json.osm3s && json.osm3s.timestamp_osm_base, elements: json.elements }));
console.log(`saved ${json.elements.length} elements (${count('node')} nodes, ${count('way')} ways, ${count('relation')} relations) from ${new URL(mirror).host}`);
console.log(`OpenStreetMap data of ${json.osm3s && json.osm3s.timestamp_osm_base}`);
