// Step 3 of the data build: turn the cached OpenStreetMap snapshot (and the elevation lattice) into the data
// pack the game loads, data/kr_game_data.json. Run after fetch_osm.mjs and fetch_elevation.mjs:
//
//   node tools/build_data.mjs
//
// Everything positional in the pack is in the local frame of frame.mjs: metres, x east, y up, z south.
// What OpenStreetMap maps is kept as mapped. Whatever had to be guessed carries a status that says so
// (height_status, width_status, style_status ...), and the guesses themselves live in design.mjs.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FRAME, toLocal } from './frame.mjs';
import { DESIGN } from './design.mjs';
import { r2, signedArea, centroid, perimeter, cleanRing, cleanLine, pointInRing, orientedBox, stitchRings, lineLength, sampleLine, distToLine } from './geom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(await readFile(join(here, 'cache', 'osm_raw.json'), 'utf8'));
let elevation = null;
try { elevation = JSON.parse(await readFile(join(here, 'cache', 'elevation.json'), 'utf8')); } catch { console.warn('no elevation cache: the terrain note will say so'); }

const T = (e) => e.tags || {};
const num = (v) => { if (v == null) return null; const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
const xzOf = (geometry) => (geometry || []).filter(Boolean).map((g) => toLocal(g.lat, g.lon));
const STUDY = FRAME.study_half_m, FAR = FRAME.backdrop_half_m;
const inBox = (x, z, half) => Math.abs(x) <= half && Math.abs(z) <= half;
const anyIn = (pts, half) => pts.some(([x, z]) => inBox(x, z, half));
const names = (t) => { const o = {}; if (t.name) o.name = t.name; if (t['name:en']) o.name_en = t['name:en']; return o; };
// A repeatable 0..1 number from an id: guesses must not change from one build to the next.
const hash01 = (id, salt = 0) => { let h = (Number(id) ^ (salt * 0x9e3779b1)) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const underground = (t) => t.location === 'underground' || (num(t.layer) ?? 0) < 0 || (num(t.level) ?? 0) < 0 || (t.tunnel && t.tunnel !== 'no') || t.indoor === 'yes' || t.covered === 'arcade';

const ways = raw.elements.filter((e) => e.type === 'way' && e.geometry);
const nodes = raw.elements.filter((e) => e.type === 'node');
const relations = raw.elements.filter((e) => e.type === 'relation');

// ------------------------------------------------------------------ buildings
const N = DESIGN.neighbours;
const TOWER_WAYS = DESIGN.towers.osm_ways; // { A: id, B: id }
const SPECIAL = DESIGN.landmarks.special; // osm way id -> style

function outlineRings(e) {
  if (e.type === 'way') return [xzOf(e.geometry)];
  const outers = (e.members || []).filter((m) => m.type === 'way' && m.geometry && m.role !== 'inner').map((m) => xzOf(m.geometry));
  return stitchRings(outers);
}

function buildingHeight(t, area, id, kind) {
  const h = num(t.height), lv = num(t['building:levels']);
  if (h && h > 1.5) return { height_m: r2(h), height_status: 'mapped' };
  if (lv && lv > 0) return { height_m: r2(lv * N.storey_m + N.roof_extra_m), height_status: 'from mapped levels' };
  const jitter = 1 + (hash01(id, 1) - 0.5) * 2 * N.assumed_jitter;
  if (kind === 'roof') return { height_m: N.assumed.roof_m, height_status: 'assumed' };
  if (kind === 'construction') return { height_m: N.assumed.construction_m, height_status: 'assumed' };
  if (['house', 'detached', 'residential', 'gatehouse', 'hut', 'shed', 'kiosk'].includes(kind)) return { height_m: r2(N.assumed[kind + '_m'] || N.assumed.house_m), height_status: 'assumed' };
  for (const [maxArea, h0] of N.assumed.by_area_m2) if (area < maxArea) return { height_m: r2(h0 * jitter), height_status: 'assumed' };
  return { height_m: r2(N.assumed.largest_m * jitter), height_status: 'assumed' };
}

const palaceZones = DESIGN.landmarks.traditional_zones_xz || [];
function buildingStyle(t, kind, area, height, levels, box, id, cx, cz) {
  if (SPECIAL[id]) return { style: SPECIAL[id], style_status: 'chosen by hand' };
  if (Object.values(TOWER_WAYS).includes(id)) return { style: 'tower', style_status: 'chosen by hand' };
  if (kind === 'roof') return { style: 'canopy', style_status: 'mapped (building=roof)' };
  if (kind === 'construction') return { style: 'hoarding', style_status: 'mapped (building=construction)' };
  const shape = t['roof:shape'];
  const zone = palaceZones.find((zn) => pointInRing(cx, cz, zn.xz));
  if (zone && height <= zone.max_height_m) return { style: zone.style, style_status: `assumed: inside ${zone.name}` };
  const traditional = /hanok|traditional/i.test(t['building:architecture'] || '') || ['temple', 'shrine', 'pavilion', 'gatehouse'].includes(kind) || ['hipped', 'gabled', 'half-hipped', 'pyramidal'].includes(shape) || t.historic;
  if (traditional && (levels ?? 1) <= 2 && area < 1500) return { style: t.historic || kind === 'gatehouse' ? 'palace' : 'hanok', style_status: 'assumed from tags' };
  if (['house', 'detached'].includes(kind) && (levels ?? 1) <= 1 && height <= 6) return { style: 'hanok', style_status: 'assumed: a one-storey house in old Seoul' };
  if (height >= N.glass_min_height_m) return { style: hash01(id, 2) < N.glass_share_tall ? 'glass' : 'office', style_status: 'assumed' };
  if (height >= N.office_min_height_m) return { style: hash01(id, 2) < N.glass_share_mid ? 'glass' : 'office', style_status: 'assumed' };
  return { style: 'low', style_status: 'assumed' };
}

const buildings = [];
let skippedSmall = 0;
for (const e of raw.elements) {
  const t = T(e);
  const isPart = !!t['building:part'] && t['building:part'] !== 'no';
  if (!((t.building && t.building !== 'no') || isPart) || e.type === 'node') continue;
  if (t.location === 'underground' || (num(t.layer) ?? 0) < 0) continue;
  for (const ringRaw of outlineRings(e)) {
    let ring = cleanRing(ringRaw);
    if (ring.length < 3) continue;
    const sa = signedArea(ring);
    const area = Math.abs(sa);
    if (area < 3) { skippedSmall++; continue; }
    if (sa < 0) ring = ring.reverse(); // every outline runs clockwise seen from above
    if (!anyIn(ring, FAR + 40)) continue;
    const kind = isPart ? 'part' : t.building;
    const [cx, cz] = centroid(ring);
    const box = orientedBox(ring);
    const levels = num(t['building:levels']);
    let { height_m, height_status } = buildingHeight(t, area, e.id, isPart ? (t.building || 'part') : kind);
    const override = DESIGN.landmarks.height_overrides_m[e.id];
    if (override && height_status === 'assumed') { height_m = override; height_status = 'assumed for a landmark'; }
    const minH = num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * N.storey_m : 0);
    const { style, style_status } = buildingStyle(t, isPart ? 'part' : kind, area, height_m, levels, box, e.id, cx, cz);
    const b = {
      osm: `${e.type}/${e.id}`, ...names(t), kind,
      footprint_xz: ring.map(([x, z]) => [r2(x), r2(z)]),
      center_xz: [r2(cx), r2(cz)], area_m2: Math.round(area),
      height_m, height_status,
      ...(levels ? { levels } : {}), ...(minH > 0 ? { min_height_m: r2(minH) } : {}),
      style, style_status,
      box: box && { c: box.center_xz, l: box.length_m, w: box.width_m, bearing_deg: box.long_axis_bearing_deg, fill: box.fill },
      ...(t['roof:shape'] ? { roof_shape: t['roof:shape'] } : {}), ...(num(t['roof:height']) ? { roof_height_m: num(t['roof:height']) } : {}),
      ...(t.start_date ? { start_date: t.start_date } : {}),
      in_study: anyIn(ring, STUDY + 30),
    };
    if (isPart) b.part = true;
    buildings.push(b);
  }
}
// An outline that holds mapped parts is drawn by its parts (the usual OpenStreetMap 3D rule); it still blocks the way.
const partList = buildings.filter((b) => b.part);
for (const b of buildings) {
  if (b.part) continue;
  const inside = partList.filter((p) => pointInRing(p.center_xz[0], p.center_xz[1], b.footprint_xz));
  if (!inside.length) continue;
  const covered = inside.reduce((s, p) => s + p.area_m2, 0) / Math.max(b.area_m2, 1);
  if (covered >= N.parts_cover_min) { b.drawn_by_parts = true; b.parts_cover = +covered.toFixed(2); }
  else for (const p of inside) p.on_outline = true; // too little of it is covered: keep the outline and stand the parts on it
}

// ------------------------------------------------------------------ the two towers
const towers = Object.entries(TOWER_WAYS).map(([id, osmId]) => {
  const e = ways.find((w) => w.id === osmId);
  if (!e) throw new Error(`tower ${id}: way ${osmId} is not in the snapshot`);
  const t = T(e);
  const b = buildings.find((x) => x.osm === `way/${osmId}`);
  return {
    id, osm: b.osm, name: t.name, name_en: t['name:en'], address: `${t['addr:street']} ${t['addr:housenumber']}, ${t['addr:subdistrict']}, ${t['addr:district']}, ${t['addr:city']} ${t['addr:postcode']}`,
    footprint_xz: b.footprint_xz, center_xz: b.center_xz, area_m2: b.area_m2, perimeter_m: Math.round(perimeter(b.footprint_xz)),
    height_m: b.height_m, height_status: b.height_status, levels: b.levels, floor_to_floor_m: r2(b.height_m / b.levels), opened: t.start_date,
    box: b.box,
  };
});
const officeNode = nodes.find((n) => /Microsoft/i.test(T(n)['name:en'] || '') && T(n).office);
const office = officeNode && (() => { const [x, z] = toLocal(officeNode.lat, officeNode.lon); const t = T(officeNode); return { osm: `node/${officeNode.id}`, name: t.name, name_en: t['name:en'], x, z, mapped_level: num(t.level), since: t.start_date, opening_hours: t.opening_hours }; })();

// ------------------------------------------------------------------ roads, paths
const S = DESIGN.streets;
const DRIVE = new Set(Object.keys(S.road_defaults));
const roads = [], paths = [], areas = [], walls = [], streams = [];
for (const e of ways) {
  const t = T(e);
  const hw = t.highway;
  if (!hw) continue;
  const line = xzOf(e.geometry);
  if (!anyIn(line, FAR)) continue;
  const closed = line.length > 3 && Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < 0.05;
  if (underground(t)) continue;
  if (closed && (t.area === 'yes' || (hw === 'pedestrian' && t.area !== 'no'))) {
    const ring = cleanRing(line);
    if (ring.length >= 3) areas.push({ osm: `way/${e.id}`, kind: 'plaza', ...names(t), xz: ring.map(([x, z]) => [r2(x), r2(z)]), area_m2: Math.round(Math.abs(signedArea(ring))), ...(t.surface ? { surface: t.surface } : {}) });
    continue;
  }
  const xz = cleanLine(line).map(([x, z]) => [r2(x), r2(z)]);
  if (xz.length < 2) continue;
  if (DRIVE.has(hw)) {
    const def = S.road_defaults[hw];
    const oneway = t.oneway === 'yes' || t.junction === 'roundabout';
    const lanes = num(t.lanes);
    let width_m, width_status;
    if (num(t.width)) { width_m = num(t.width); width_status = 'mapped'; }
    else if (lanes) { width_m = lanes * S.lane_m + S.lane_edge_m; width_status = 'from mapped lanes'; }
    else { width_m = oneway ? def.oneway_m : def.twoway_m; width_status = 'assumed'; }
    roads.push({ osm: `way/${e.id}`, ...names(t), kind: hw, ...(lanes ? { lanes } : {}), oneway, ...(t.junction ? { junction: t.junction } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: true } : {}), width_m: r2(width_m), width_status, length_m: Math.round(lineLength(xz)), xz, in_study: anyIn(xz, STUDY + 30) });
  } else if (['footway', 'pedestrian', 'path', 'cycleway', 'steps'].includes(hw)) {
    const kind = hw === 'footway' && t.footway === 'crossing' ? 'crossing' : hw === 'footway' && t.footway === 'sidewalk' ? 'sidewalk' : hw;
    paths.push({ osm: `way/${e.id}`, ...names(t), kind, xz, width_m: num(t.width) || S.path_widths_m[kind] || S.path_widths_m.footway, ...(t.surface ? { surface: t.surface } : {}), ...(kind === 'crossing' && t.crossing ? { crossing: t.crossing } : {}), in_study: anyIn(xz, STUDY + 30) });
  }
}

// ------------------------------------------------------------------ areas, walls, water
function areaKind(t) {
  if (t.landuse === 'flowerbed' || t.natural === 'scrub') return 'planting';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (['grass', 'meadow', 'village_green', 'recreation_ground'].includes(t.landuse)) return 'grass';
  if (t.leisure === 'garden') return 'garden';
  if (t.leisure === 'park') return 'park';
  if (t.leisure === 'pitch' || t.leisure === 'playground') return 'pitch';
  if (t.natural === 'water' || t.amenity === 'fountain') return 'water';
  if (t.amenity === 'parking_space') return 'parking_space';
  if (t.amenity === 'parking' && !/underground|multi-storey/.test(t.parking || '')) return 'parking';
  if (t.historic === 'archaeological_site') return 'heritage_site';
  if (t.landuse === 'construction') return 'construction';
  if (t['area:highway']) return t['area:highway'] === 'traffic_island' ? 'island' : 'plaza';
  return null;
}
for (const e of raw.elements) {
  if (e.type === 'node') continue;
  const t = T(e);
  if (t.building || t['building:part'] || t.highway) continue;
  const kind = areaKind(t);
  if (kind && !underground(t)) {
    for (const ringRaw of outlineRings(e)) {
      const ring = cleanRing(ringRaw);
      if (ring.length < 3 || !anyIn(ring, FAR)) continue;
      const closed = Math.hypot(ringRaw[0][0] - ringRaw[ringRaw.length - 1][0], ringRaw[0][1] - ringRaw[ringRaw.length - 1][1]) < 0.05;
      if (!closed) continue;
      const area = Math.abs(signedArea(ring));
      if (area < 1.5) continue;
      areas.push({ osm: `${e.type}/${e.id}`, kind, ...names(t), xz: ring.map(([x, z]) => [r2(x), r2(z)]), area_m2: Math.round(area), ...(t.surface ? { surface: t.surface } : {}), in_study: anyIn(ring, STUDY + 30) });
    }
  }
  if (e.type === 'way' && t.barrier && DESIGN.walls.heights_m[t.barrier] != null) {
    const line = cleanLine(xzOf(e.geometry)).map(([x, z]) => [r2(x), r2(z)]);
    if (line.length >= 2 && anyIn(line, FAR)) {
      const h = num(t.height);
      walls.push({ osm: `way/${e.id}`, kind: t.barrier, ...names(t), xz: line, height_m: h || DESIGN.walls.heights_m[t.barrier], height_status: h ? 'mapped' : 'assumed', length_m: Math.round(lineLength(line)), in_study: anyIn(line, STUDY + 30) });
    }
  }
  if (e.type === 'way' && t.waterway && !underground(t)) {
    const line = cleanLine(xzOf(e.geometry)).map(([x, z]) => [r2(x), r2(z)]);
    if (line.length >= 2 && anyIn(line, FAR)) streams.push({ osm: `way/${e.id}`, kind: t.waterway, ...names(t), xz: line, width_m: num(t.width) || DESIGN.streets.stream_width_m });
  }
}

// ------------------------------------------------------------------ trees
const V = DESIGN.vegetation;
const footprintOf = (x, z) => buildings.find((b) => !b.part && Math.abs(b.center_xz[0] - x) < 120 && Math.abs(b.center_xz[1] - z) < 120 && pointInRing(x, z, b.footprint_xz));
const onRoad = (x, z, pad = 0) => roads.some((r) => distToLine(x, z, r.xz) < r.width_m / 2 + pad);
const trees = [];
const addTree = (x, z, status, extra = {}) => { if (inBox(x, z, FAR)) trees.push({ x: r2(x), z: r2(z), status, ...extra }); };
for (const n of nodes) {
  if (T(n).natural !== 'tree') continue;
  const [x, z] = toLocal(n.lat, n.lon);
  const t = T(n);
  addTree(x, z, 'mapped', { ...(t.species || t['species:en'] || t.genus ? { species: t['species:en'] || t.species || t.genus } : {}), ...(t.leaf_type ? { leaf_type: t.leaf_type } : {}), ...(num(t.height) ? { height_m: num(t.height) } : {}) });
}
for (const e of ways) {
  if (T(e).natural !== 'tree_row') continue;
  for (const [x, z] of sampleLine(xzOf(e.geometry), V.row_spacing_m)) addTree(x, z, 'on a mapped tree row', { row: e.id });
}
// Woods and gardens are mapped as areas only: trees are scattered in them, repeatably, and say so.
for (const a of areas) {
  const per = V.scatter_per_100m2[a.kind];
  if (!per) continue;
  const xs = a.xz.map((p) => p[0]), zs = a.xz.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const want = Math.min(V.scatter_max_per_area, Math.round((a.area_m2 / 100) * per));
  const idNum = Number(a.osm.split('/')[1]);
  let placed = 0;
  for (let k = 0; k < want * 12 && placed < want; k++) {
    const x = x0 + hash01(idNum, 10 + k * 2) * (x1 - x0), z = z0 + hash01(idNum, 11 + k * 2) * (z1 - z0);
    if (!pointInRing(x, z, a.xz) || distToLine(x, z, a.xz, true) < 1.2) continue;
    if (trees.some((tr) => Math.hypot(tr.x - x, tr.z - z) < V.scatter_min_gap_m) || footprintOf(x, z) || onRoad(x, z, 1)) continue;
    addTree(x, z, `scattered in a mapped ${a.kind}`);
    placed++;
  }
}
// Street trees that OpenStreetMap does not map: Seoul's main streets are lined with them, so the level plants them
// along the kerbs of the main roads at a regular spacing. These are an assumption, and are marked as one.
if (V.street_trees.enabled) {
  for (const r of roads) {
    if (!V.street_trees.kinds.includes(r.kind) || r.bridge || r.junction) continue;
    const off = r.width_m / 2 + V.street_trees.kerb_offset_m;
    const pts = sampleLine(r.xz, V.street_trees.spacing_m, V.street_trees.spacing_m * (0.3 + 0.4 * hash01(Number(r.osm.split('/')[1]), 3)));
    for (const [px, pz] of pts) {
      // direction of the road at this point
      let best = null;
      for (let i = 0; i < r.xz.length - 1; i++) { const a = r.xz[i], b = r.xz[i + 1]; const d = distToLine(px, pz, [a, b]); if (!best || d < best.d) best = { d, dx: b[0] - a[0], dz: b[1] - a[1] }; }
      // (nx, nz) points to the right of the direction of travel: heading north (dz < 0) it is east (+x)
      const len = Math.hypot(best.dx, best.dz) || 1; const nx = -best.dz / len, nz = best.dx / len;
      for (const side of r.oneway ? [1] : [-1, 1]) { // Korea drives on the right: a one-way carriageway has its pavement on the right
        const x = px + nx * off * side, z = pz + nz * off * side;
        if (!inBox(x, z, FAR - 5)) continue;
        if (onRoad(x, z, 0.8) || footprintOf(x, z)) continue;
        if (trees.some((tr) => Math.hypot(tr.x - x, tr.z - z) < V.street_trees.min_gap_m)) continue;
        if (areas.some((a) => (a.kind === 'plaza' || a.kind === 'water') && pointInRing(x, z, a.xz))) continue;
        if (paths.some((p) => p.kind === 'crossing' && distToLine(x, z, p.xz) < 4)) continue;
        if (walls.some((w) => distToLine(x, z, w.xz) < 1.5)) continue;
        addTree(x, z, 'assumed street tree');
      }
    }
  }
}

// ------------------------------------------------------------------ points
const points = [];
const food = [];
for (const n of nodes) {
  const t = T(n);
  const [x, z] = toLocal(n.lat, n.lon);
  if (!inBox(x, z, FAR)) continue;
  const p = (kind, extra = {}) => points.push({ osm: `node/${n.id}`, kind, x, z, ...names(t), ...extra });
  if (t.highway === 'crossing') p('crossing', { ...(t.crossing ? { crossing: t.crossing } : {}) });
  else if (t.highway === 'traffic_signals') p('traffic_signals');
  else if (t.highway === 'bus_stop') p('bus_stop', { ...(t.shelter ? { shelter: t.shelter } : {}), ...(t.ref ? { ref: t.ref } : {}) });
  else if (t.highway === 'street_lamp') p('street_lamp');
  else if (t.railway === 'subway_entrance') p('subway_entrance', { ...(t.ref ? { ref: t.ref } : {}) });
  else if (t.amenity === 'bench') p('bench', { ...(num(t.direction) != null ? { direction_deg: num(t.direction) } : {}) });
  else if (t.amenity === 'bicycle_rental') p('bicycle_rental');
  else if (t.amenity === 'fountain') p('fountain');
  else if (t.barrier === 'bollard') p('bollard');
  else if (t.man_made === 'flagpole') p('flagpole');
  else if (t.man_made === 'video_wall') p('video_wall');
  else if (t.tourism === 'artwork' || ['monument', 'memorial'].includes(t.historic)) p('statue', { what: t.tourism === 'artwork' ? (t.artwork_type || 'artwork') : t.historic });
  else if (t.office && t.name) p('office', { office: t.office, ...(num(t.level) != null ? { level: num(t.level) } : {}) });
  else if ((t.amenity === 'restaurant' || t.amenity === 'cafe') && inBox(x, z, STUDY)) food.push({ kind: t.amenity, x, z, ...names(t), ...(t.cuisine ? { cuisine: t.cuisine } : {}) });
}
// statues mapped as outlines
for (const e of ways) {
  const t = T(e);
  if (!(t.tourism === 'artwork' || ['monument', 'memorial'].includes(t.historic)) || t.building) continue;
  const ring = cleanRing(xzOf(e.geometry)); if (ring.length < 3) continue;
  const [x, z] = centroid(ring);
  if (inBox(x, z, FAR) && !points.some((p) => p.kind === 'statue' && Math.hypot(p.x - x, p.z - z) < 6)) points.push({ osm: `way/${e.id}`, kind: 'statue', x: r2(x), z: r2(z), ...names(t), what: t.historic || 'artwork', footprint_m2: Math.round(Math.abs(signedArea(ring))) });
}

// ------------------------------------------------------------------ ground heights: a check, not a surface
let terrain = { status: 'level', note: 'The ground is drawn level. No elevation data was available when the pack was built.' };
if (elevation) {
  const { cols, rows, heights, x0, z0, step } = elevation;
  const at = (c, r) => heights[r * cols + c];
  // The 30 m radar surface model also sees roofs. Keep each cell that is the lowest of its 3 x 3 neighbourhood
  // (street level, most likely) and fit one plane through those by least squares.
  const pts = [];
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const h = at(c, r); if (h == null) continue;
    let low = true;
    for (let dr = -1; dr <= 1 && low; dr++) for (let dc = -1; dc <= 1; dc++) { const v = at(c + dc, r + dr); if (v != null && v < h) { low = false; break; } }
    if (low) pts.push([x0 + c * step, z0 + r * step, h]);
  }
  let sx = 0, sz = 0, sh = 0, sxx = 0, szz = 0, sxz = 0, sxh = 0, szh = 0; const n = pts.length;
  for (const [x, z, h] of pts) { sx += x; sz += z; sh += h; sxx += x * x; szz += z * z; sxz += x * z; sxh += x * h; szh += z * h; }
  // normal equations for h = a x + b z + c
  const M = [[sxx, sxz, sx, sxh], [sxz, szz, sz, szh], [sx, sz, n, sh]];
  for (let i = 0; i < 3; i++) { const p = M[i][i]; for (let j = i; j < 4; j++) M[i][j] /= p; for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; } }
  const [a, b, c] = [M[0][3], M[1][3], M[2][3]];
  const all = heights.filter((h) => h != null).sort((p, q) => p - q);
  const res = pts.map(([x, z, h]) => h - (a * x + b * z + c));
  const rms = Math.sqrt(res.reduce((s, v) => s + v * v, 0) / Math.max(n, 1));
  terrain = {
    status: 'level',
    source: `${elevation.source}, a ${cols} x ${rows} lattice every ${step} m, fetched ${elevation.fetched.slice(0, 10)}`,
    note: 'The ground is drawn level, at y = 0. The only open elevation model for central Seoul is a 30 m radar surface that also sees the roofs: next-door cells here differ by up to tens of metres, far more than the street does. So the lattice is used for one thing only, the gentle tilt of the district, fitted as a plane through the cells that are the lowest of their neighbourhood. The numbers below are that fit; they are shown on the tour and not built into the level.',
    lattice_range_m: [all[0], all[all.length - 1]],
    street_level_cells: n,
    origin_ground_m_above_sea: +c.toFixed(1),
    slope_m_per_100m: { towards_east: +(a * 100).toFixed(2), towards_south: +(b * 100).toFixed(2) },
    rise_across_study_area_north_minus_south_m: +(-b * 2 * STUDY).toFixed(1),
    fit_rms_m: +rms.toFixed(1),
  };
}

// ------------------------------------------------------------------ what the design places, worked out from the data
// Doors: a point on an edge of a tower's outline, with the direction that points out of the building.
const doors = DESIGN.towers.doors.map((d) => {
  const tw = towers.find((t) => t.id === d.tower);
  const ring = tw.footprint_xz, a = ring[d.edge], b = ring[(d.edge + 1) % ring.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  return { ...d, x: r2(a[0] + (b[0] - a[0]) * d.along), z: r2(a[1] + (b[1] - a[1]) * d.along), along_xz: [+ux.toFixed(4), +uz.toFixed(4)], outward_xz: [+uz.toFixed(4), +(-ux).toFixed(4)], edge_length_m: r2(len), status: 'assumed: no entrance is mapped' };
});

// Race gates: each rough point moved onto the nearest centreline of a street a car may use.
const gateRoads = roads.filter((r) => !['service', 'busway'].includes(r.kind));
const raceGates = DESIGN.race.approx_gates_xz.map(([gx, gz], i) => {
  let best = null;
  for (const r of gateRoads) for (let k = 0; k < r.xz.length - 1; k++) {
    const a = r.xz[k], b = r.xz[k + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((gx - a[0]) * dx + (gz - a[1]) * dz) / l2));
    const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(gx - px, gz - pz);
    if (!best || d < best.d) best = { d, x: px, z: pz, dx, dz, road: r };
  }
  if (!best || best.d > DESIGN.race.snap_m) throw new Error(`race gate ${i} at ${gx}, ${gz}: no street within ${DESIGN.race.snap_m} m (nearest ${best ? best.d.toFixed(1) : '-'} m)`);
  const len = Math.hypot(best.dx, best.dz);
  return { x: r2(best.x), z: r2(best.z), along_xz: [+(best.dx / len).toFixed(4), +(best.dz / len).toFixed(4)], road: best.road.name_en || best.road.name || best.road.osm, road_width_m: best.road.width_m, moved_m: r2(best.d) };
});
// The lap is driven in the order of the list; each gate's direction is turned to point at the next one.
raceGates.forEach((g, i) => {
  const n = raceGates[(i + 1) % raceGates.length];
  if (g.along_xz[0] * (n.x - g.x) + g.along_xz[1] * (n.z - g.z) < 0) g.along_xz = [-g.along_xz[0], -g.along_xz[1]];
});
const lapLength = raceGates.reduce((s, g, i) => { const n = raceGates[(i + 1) % raceGates.length]; return s + Math.hypot(n.x - g.x, n.z - g.z); }, 0);

const stops = DESIGN.tour.stops;
const start = DESIGN.player.start;
let tourLength = Math.hypot(stops[0].x - start.x, stops[0].z - start.z);
for (let i = 1; i < stops.length; i++) tourLength += Math.hypot(stops[i].x - stops[i - 1].x, stops[i].z - stops[i - 1].z);
const byWay = (id) => buildings.find((b) => b.osm === `way/${id}`);
const heritage = areas.filter((a) => a.kind === 'heritage_site').sort((p, q) => q.area_m2 - p.area_m2)[0];
const gate = byWay(170199440), dong = byWay(236942291);
const westDoor = doors.find((d) => d.id === 'A_west');
const uij = stops.find((s) => s.id === 'uijeongbu');
const computed = {
  note: 'Numbers worked out from the pack when it was built, for the tour cards.',
  uijeongbu_area_m2: heritage ? heritage.area_m2 : null,
  uijeongbu_from_door_m: Math.round(Math.hypot(uij.x - westDoor.x, uij.z - westDoor.z)),
  gate_area_m2: gate ? gate.area_m2 : null,
  gate_from_origin_m: gate ? Math.round(Math.hypot(...gate.center_xz)) : null,
  dongsipjagak_area_m2: dong ? dong.area_m2 : null,
  city_wall_m: Math.round(walls.filter((w) => w.kind === 'city_wall').reduce((s, w) => s + w.length_m, 0)),
  heights_known: buildings.filter((b) => !b.part && (b.height_status === 'mapped' || b.height_status === 'from mapped levels')).length,
  tour_length_m: Math.round(tourLength / 10) * 10,
  tour_length_note: 'straight lines between the stops; the walk round the buildings is longer',
  lap_length_m: Math.round(lapLength),
  lap_par_s: Math.round(lapLength / DESIGN.race.par_mps),
};

// Nothing the design places may stand inside a building or on a carriageway.
const problems = [];
const blocked = (x, z) => buildings.find((b) => !b.part && b.in_study && pointInRing(x, z, b.footprint_xz));
const checkFree = (label, x, z, { road = true } = {}) => {
  const b = blocked(x, z);
  if (b) problems.push(`${label} at ${x}, ${z} is inside ${b.name_en || b.name || b.osm}`);
  if (road && onRoad(x, z, 0.2)) problems.push(`${label} at ${x}, ${z} is on a carriageway`);
};
checkFree('start', start.x, start.z);
checkFree('sign', DESIGN.sign.at.x, DESIGN.sign.at.z);
checkFree('DJ booth', DESIGN.dj.at.x, DESIGN.dj.at.z);
checkFree('ball', DESIGN.fun.ball.home.x, DESIGN.fun.ball.home.z);
stops.forEach((s) => checkFree(`tour stop ${s.id}`, s.x, s.z, { road: s.id !== 'gwanghwamun' }));
DESIGN.cars.stalls.forEach((c, i) => checkFree(`car ${i + 1}`, c.x, c.z));

// ------------------------------------------------------------------ the pack
const study = (list) => list.filter((x) => x.in_study).length;
const drawn = buildings.filter((b) => !b.drawn_by_parts);
const statusCount = (s) => buildings.filter((b) => !b.part && b.height_status === s).length;
const pack = {
  meta: {
    title: 'Microsoft Korea (The K Twin Towers, Seoul) game data pack',
    version: '1.0',
    created: new Date().toISOString().slice(0, 10),
    units: 'metres',
    axes: 'x = east, y = up, z = south (north is -z). Right-handed, Y up, as in three.js.',
    credits: [
      `Building outlines, heights and levels where mapped, streets, footpaths, crossings, walls, green areas, trees, bus stops, subway entrances and monuments: © OpenStreetMap contributors, ODbL 1.0 (snapshot of ${raw.osm_base || raw.fetched}, via the Overpass API).`,
      ...(elevation ? [`Ground height check: ${elevation.source} (NASA SRTM GL1), public domain.`] : []),
      'Rendering: three.js (MIT licence).',
    ],
    trademark_note: 'Microsoft and the Microsoft logo are trademarks of the Microsoft group of companies. The K Twin Towers belong to their owners. This walk is a fan-made model built from public map data; it is not an official Microsoft product.',
    sound_credit: 'All music and sound is made in the browser by code written for this walk. There are no recordings.',
    honesty_note: 'Mapped: outlines, the heights and level counts that carry a status of "mapped" or "from mapped levels", street and path lines, crossings, walls, green areas, mapped trees. Assumed: every other height, all facade materials, doors, roofs of traditional buildings, street widths without a lane count, street trees marked "assumed street tree", lamp posts. Invented for the game: the Microsoft sign on the pavement, the lobby and the floor 12 office inside Tower A, the DJ booth, the dancers, the cars, the football, the logo hunt and the fireworks. Placed from published coordinates, outside the mapped extract, and drawn by eye: the Blue House, the pavilion of Gyeonghoeru on its pond, and the shapes of Bugaksan and Inwangsan.',
  },
  frame: { ...FRAME, osm_snapshot: raw.osm_base || raw.fetched, osm_bbox_south_west_north_east: raw.bbox },
  design: DESIGN,
  site: {
    name: 'Microsoft Korea',
    name_ko: '한국마이크로소프트',
    building: 'The K Twin Towers, Tower A',
    building_ko: '더케이트윈타워 A동',
    address: '50 Jong-ro 1-gil, Jongno-gu, Seoul 03142',
    address_ko: '서울특별시 종로구 종로1길 50 (중학동)',
    floors_note: 'Microsoft Korea lists its address as Tower A, 12th floor; the company register gives floors 11 to 16.',
    floors: DESIGN.towers.microsoft_floors,
    office,
  },
  towers,
  doors,
  race_gates: raceGates,
  computed,
  buildings,
  roads,
  paths,
  areas,
  walls,
  streams,
  trees,
  points,
  food: { note: 'Restaurants and cafés mapped inside the walkable area. Used for a tour fact and the map only.', restaurants: food.filter((f) => f.kind === 'restaurant').length, cafes: food.filter((f) => f.kind === 'cafe').length, list: food },
  terrain,
  counts: {
    buildings: buildings.filter((b) => !b.part).length,
    building_parts: partList.length,
    buildings_in_walkable_area: buildings.filter((b) => !b.part && b.in_study).length,
    height_mapped: statusCount('mapped'), height_from_levels: statusCount('from mapped levels'), height_assumed: statusCount('assumed'),
    roads: roads.length, road_km: +(roads.reduce((s, r) => s + r.length_m, 0) / 1000).toFixed(1), paths: paths.length,
    areas: areas.length, walls: walls.length, wall_km: +(walls.reduce((s, w) => s + w.length_m, 0) / 1000).toFixed(2),
    trees: trees.length, trees_mapped: trees.filter((t) => t.status === 'mapped').length, trees_on_rows: trees.filter((t) => t.status === 'on a mapped tree row').length, trees_scattered: trees.filter((t) => t.status.startsWith('scattered')).length, trees_assumed: trees.filter((t) => t.status === 'assumed street tree').length,
    points: points.length,
  },
};

const outFile = join(here, '..', 'data', 'kr_game_data.json');
await mkdir(dirname(outFile), { recursive: true });
const text = JSON.stringify(pack);
await writeFile(outFile, text);
console.log(`wrote ${outFile} (${(text.length / 1024).toFixed(0)} kB)`);
console.log(`  buildings ${pack.counts.buildings} (+${pack.counts.building_parts} parts; ${drawn.length} drawn; ${pack.counts.buildings_in_walkable_area} in the walkable area; ${skippedSmall} under 3 m2 dropped)`);
console.log(`  heights: ${pack.counts.height_mapped} mapped, ${pack.counts.height_from_levels} from levels, ${pack.counts.height_assumed} assumed`);
console.log(`  styles: ${Object.entries(buildings.reduce((m, b) => { m[b.style] = (m[b.style] || 0) + 1; return m; }, {})).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log(`  roads ${roads.length} (${pack.counts.road_km} km; ${study(roads)} in the walkable area), paths ${paths.length}, areas ${areas.length} [${Object.entries(areas.reduce((m, a) => { m[a.kind] = (m[a.kind] || 0) + 1; return m; }, {})).map(([k, v]) => `${k} ${v}`).join(', ')}]`);
console.log(`  walls ${walls.length} (${pack.counts.wall_km} km), streams ${streams.length}, trees ${trees.length} (${pack.counts.trees_mapped} mapped, ${pack.counts.trees_on_rows} on rows, ${pack.counts.trees_scattered} scattered, ${pack.counts.trees_assumed} assumed street trees)`);
console.log(`  points: ${Object.entries(points.reduce((m, p) => { m[p.kind] = (m[p.kind] || 0) + 1; return m; }, {})).map(([k, v]) => `${k} ${v}`).join(', ')}; food ${food.length}`);
console.log(`  towers: ${towers.map((t) => `${t.id} ${t.height_m} m, ${t.levels} levels, ${t.area_m2} m2`).join('; ')}; office node: ${office ? `${office.name_en} at ${office.x}, ${office.z}` : 'none'}`);
console.log(`  doors: ${doors.map((d) => `${d.id} ${d.x}, ${d.z}`).join('; ')}`);
console.log(`  race: ${raceGates.length} gates, lap ${computed.lap_length_m} m, par ${computed.lap_par_s} s; moved ${raceGates.map((g) => g.moved_m).join(', ')} m onto ${[...new Set(raceGates.map((g) => g.road))].join(', ')}`);
console.log(`  tour: ${stops.length} stops, about ${computed.tour_length_m} m; computed ${JSON.stringify({ ...computed, note: undefined, tour_length_note: undefined })}`);
if (problems.length) { console.error('\nPLACEMENT PROBLEMS:\n  ' + problems.join('\n  ')); process.exitCode = 1; } else console.log('  placement: start, sign, booth, ball, stops and cars are clear of buildings and carriageways');
console.log(`  terrain: ${terrain.status}${terrain.slope_m_per_100m ? `; fitted tilt ${terrain.slope_m_per_100m.towards_south} m per 100 m to the south, ${terrain.slope_m_per_100m.towards_east} to the east; origin ${terrain.origin_ground_m_above_sea} m; rms ${terrain.fit_rms_m} m over ${terrain.street_level_cells} cells` : ''}`);
