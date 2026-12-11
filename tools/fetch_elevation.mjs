// Step 2 of the data build: ground heights on a lattice over the backdrop box, from the public Open Topo Data
// API (https://www.opentopodata.org), which serves NASA SRTM GL1 (30 m) and Copernicus/ASTER sets.
// Saved to tools/cache/elevation.json. build_data.mjs smooths it: in a city centre a 30 m radar surface model
// also sees the buildings, so single cells are not to be trusted: only the fitted tilt is used.
//
//   node tools/fetch_elevation.mjs [--force] [--dataset srtm30m]
import { writeFile, mkdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FRAME, toLatLon } from './frame.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'cache', 'elevation.json');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const dataset = arg('--dataset', 'srtm30m');
if (!process.argv.includes('--force')) {
  try { await access(out); console.log(`${out} exists; use --force to download again`); process.exit(0); } catch { /* not there yet */ }
}

const half = FRAME.backdrop_half_m;
const step = 40; // metres: finer than the 30 m source would only repeat its cells
const n = Math.round((2 * half) / step) + 1;
const points = [];
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) points.push([-half + c * step, -half + r * step]);

const heights = new Array(points.length).fill(null);
const BATCH = 100; // the public API takes 100 locations a call, one call a second
for (let i = 0; i < points.length; i += BATCH) {
  const chunk = points.slice(i, i + BATCH);
  const locations = chunk.map(([x, z]) => toLatLon(x, z).map((v) => v.toFixed(6)).join(',')).join('|');
  let done = false;
  for (let attempt = 1; attempt <= 5 && !done; attempt++) {
    try {
      const res = await fetch(`https://api.opentopodata.org/v1/${dataset}?locations=${locations}`, { headers: { 'User-Agent': 'ms-korea-walk/1.0 (data build script)' } });
      const json = await res.json();
      if (json.status !== 'OK') throw new Error(json.error || `HTTP ${res.status}`);
      json.results.forEach((r, k) => { heights[i + k] = r.elevation; });
      done = true;
    } catch (e) {
      console.error(`  batch ${i / BATCH + 1}, attempt ${attempt}: ${e.message}`);
      if (attempt === 5) throw e;
      await new Promise((r) => setTimeout(r, 2500 * attempt));
    }
  }
  process.stderr.write(`  ${Math.min(i + BATCH, points.length)}/${points.length}\r`);
  await new Promise((r) => setTimeout(r, 1100));
}
const known = heights.filter((h) => h != null);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), source: `Open Topo Data, dataset ${dataset}`, x0: -half, z0: -half, step, cols: n, rows: n, heights }));
console.log(`\nsaved ${n} x ${n} heights every ${step} m; ${known.length} known, ${Math.min(...known)} to ${Math.max(...known)} m above sea level`);
