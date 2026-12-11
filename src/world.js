// The level, built from the data pack: ground, streets, buildings, walls, trees and street furniture.
// Outlines, street lines and (where mapped) heights are the pack's; colours, roofs and details are design.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { R } from './engine.js';
import { Builder, makeTextures, color, tint, growRing, ringCentroid } from './build.js';
import { addRing, addLine, addCircle, addBox, addSegment, pointInRing } from './collide.js';
import { rng, hash01, DEG, clamp } from './core.js';

export const W = { T: null, M: {}, B: {}, group: null, trees: [], roadsNear: [] };

const idNum = (osm) => Number(String(osm).split('/')[1]) || 0;
// Ground layers lie in one plane. They are drawn in this order, do not write depth, and are pulled towards the
// camera a little more each, so that they neither fight each other nor the ground below.
const LAYER = { areas: 1, soft: 2, paths: 3, kerb: 4, asphalt: 5, marks: 6 };

function materials(T) {
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...o });
  const layer = (k, o) => std({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 3, depthWrite: false, ...o });
  const M = {
    ground: std({ map: T.paving, roughness: 0.96 }),
    sand: layer(LAYER.areas, { map: T.sand, roughness: 1 }),
    areas: layer(LAYER.areas, { map: T.paving, roughness: 0.95 }),
    soft: layer(LAYER.soft, { map: T.grass, roughness: 1 }),
    water: layer(LAYER.soft, { roughness: 0.06, metalness: 0.25 }),
    paths: layer(LAYER.paths, { map: T.paving, roughness: 0.95 }),
    kerb: layer(LAYER.kerb, { roughness: 0.9 }),
    asphalt: layer(LAYER.asphalt, { map: T.asphalt, roughness: 0.93 }),
    marks: layer(LAYER.marks, { roughness: 0.7 }),
    plain: std({ roughness: 0.82 }),
    metal: std({ roughness: 0.38, metalness: 0.75 }),
    stone: std({ map: T.stone, roughness: 0.95 }),
    tile: std({ map: T.tile, roughness: 0.7, side: THREE.DoubleSide }),
    office: std({ map: T.office, roughness: 0.78 }),
    low: std({ map: T.low, roughness: 0.85 }),
    shop: std({ map: T.shop, roughness: 0.6 }),
    glass: std({ map: T.glass, roughness: 0.12, metalness: 0.78, envMapIntensity: 1.2 }),
    lobby: std({ map: T.lobby, roughness: 0.08, metalness: 0.7, envMapIntensity: 1.25 }),
    tower: std({ map: T.tower, roughness: 0.07, metalness: 0.84, envMapIntensity: 1.35 }),
    towerWarm: std({ map: T.towerWarm, roughness: 0.12, metalness: 0.7, envMapIntensity: 1.25, emissive: new THREE.Color('#ffd49a'), emissiveMap: T.towerWarm, emissiveIntensity: 0.1 }),
    glow: std({ emissive: new THREE.Color('#fff6ea'), emissiveIntensity: 1.15, roughness: 1 }),
  };
  return M;
}

export function buildWorld(step) {
  const T = (W.T = makeTextures());
  const M = (W.M = materials(T));
  const B = W.B;
  for (const k of Object.keys(M)) B[k] = new Builder();
  W.group = new THREE.Group();
  W.group.name = 'world';
  W.roadsNear = D.roads.filter((r) => r.in_study);

  step('Laying the ground');
  ground();
  areas();
  step('Paving the streets');
  streets();
  step('Raising the buildings');
  buildings();
  walls();
  step('Planting the trees');
  mountains();
  trees();
  step('Setting out the street furniture');
  furniture();
  return W;
}

// Called last, when landmarks, the sign and the booth have added their own pieces to the builders.
export function finishWorld() {
  const { B, M, group } = W;
  const order = { ground: -21, sand: -20, areas: -19, soft: -18, water: -18, paths: -17, kerb: -16, asphalt: -15, marks: -14 };
  for (const [name, b] of Object.entries(B)) {
    if (b.empty) continue;
    const flat = name in order;
    const mesh = b.mesh(M[name], { cast: !flat, receive: true, order: order[name] || 0, name });
    mesh.frustumCulled = false; // each is the whole city in one piece
    group.add(mesh);
  }
  R.scene.add(group);
  return Object.values(B).reduce((s, b) => s + b.i.length / 3, 0);
}

// ------------------------------------------------------------------ ground and areas
function ground() {
  const S = D.g.streets, half = Math.max(D.far + 1700, 4800); // past Bugaksan, so the ridge has ground under it
  W.B.ground.poly([[-half, -half], [half, -half], [half, half], [-half, half]], 0, color(S.paving_color), 1 / 2.4);
}

function areas() {
  const S = D.g.streets, B = W.B;
  const paint = {
    plaza: ['areas', S.plaza_color, 1 / 2.4], island: ['areas', S.island_color, 1 / 2.4], parking: ['areas', S.parking_color, 1 / 2.4], parking_space: ['areas', S.parking_color, 1 / 2.4],
    heritage_site: ['areas', S.heritage_color, 1 / 2.4], construction: ['areas', S.construction_color, 1 / 2.4],
    grass: ['soft', S.grass_color, 1 / 3], garden: ['soft', S.garden_color, 1 / 3], park: ['soft', S.park_color, 1 / 3], wood: ['soft', S.wood_color, 1 / 3], planting: ['soft', S.planting_color, 1 / 3], pitch: ['soft', S.pitch_color, 1 / 3],
    water: ['water', S.water_color, 1],
  };
  // the sanded courts inside the palace wall go down first
  for (const zone of D.g.landmarks.traditional_zones_xz) if (zone.style === 'palace') B.sand.poly(zone.xz, 0, color(S.sand_color), 1 / 2.4);
  for (const a of D.areas.slice().sort((p, q) => q.area_m2 - p.area_m2)) {
    const p = paint[a.kind];
    if (!p) continue;
    B[p[0]].poly(a.xz, 0, tint(p[1], 0.05, hash01(idNum(a.osm), 4)), p[2]);
  }
  // The Site of Uijeongbu: rows of foundation stones on the open ground, as a guess at what is shown there.
  const site = D.areas.filter((a) => a.kind === 'heritage_site').sort((p, q) => q.area_m2 - p.area_m2)[0];
  if (site) {
    const [cx, cz] = ringCentroid(site.xz);
    const stone = color(S.heritage_stone_color);
    for (const [ox, oz, cols, rows, bearing] of [[-8, -22, 7, 3, 92], [-14, 6, 9, 4, 92], [22, -6, 5, 3, 2]]) {
      const h = bearing * DEG, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = cx + ox + fx * (i - (cols - 1) / 2) * 3.4 + rx * (j - (rows - 1) / 2) * 3.4, z = cz + oz + fz * (i - (cols - 1) / 2) * 3.4 + rz * (j - (rows - 1) / 2) * 3.4;
        if (!pointInRing(x, z, site.xz)) continue;
        B.plain.box(x, 0, z, 0.9, 0.9, 0.22, h, stone);
      }
    }
  }
}

// ------------------------------------------------------------------ streets
function trimLine(line, t0, t1) {
  let total = 0;
  const lens = [];
  for (let k = 0; k < line.length - 1; k++) { const l = Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]); lens.push(l); total += l; }
  if (total <= t0 + t1 + 0.5) return null;
  const out = [];
  let s = 0;
  const at = (k, d) => { const a = line[k], b = line[k + 1], t = d / (lens[k] || 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  for (let k = 0; k < lens.length; k++) {
    const a = s, b = s + lens[k];
    if (b > t0 && a < total - t1) {
      if (!out.length) out.push(a < t0 ? at(k, t0 - a) : line[k]);
      out.push(b > total - t1 ? at(k, total - t1 - a) : line[k + 1]);
    }
    s = b;
  }
  return out.length >= 2 ? out : null;
}

function streets() {
  const S = D.g.streets, B = W.B;
  const asphalt = color(S.asphalt_color), kerb = color('#a9a69e'), white = color(S.marking_white), yellow = color(S.marking_yellow);
  const pathCol = { footway: S.path_color, sidewalk: S.path_color, pedestrian: S.plaza_color, path: S.path_color, cycleway: S.cycle_color, steps: S.steps_color };
  for (const p of D.paths) {
    if (p.kind === 'crossing') continue;
    B.paths.ribbon(p.xz, p.width_m, 0, tint(pathCol[p.kind] || S.path_color, 0.04, hash01(idNum(p.osm), 5)), { uvScale: 1 / 2.4, caps: true });
  }
  for (const r of D.roads) {
    const closed = r.junction === 'roundabout';
    B.kerb.ribbon(r.xz, 0.34, 0, kerb, { offset: r.width_m / 2 + 0.1 });
    B.kerb.ribbon(r.xz, 0.34, 0, kerb, { offset: -(r.width_m / 2 + 0.1) });
    B.asphalt.ribbon(r.xz, r.width_m, 0, tint(S.asphalt_color, 0.05, hash01(idNum(r.osm), 6)), { uvScale: 1 / 6, caps: !closed });
    if (!r.in_study && Math.hypot(r.xz[0][0], r.xz[0][1]) > D.half + 150) continue; // far streets are not painted
    // lane markings: a yellow centre line where traffic runs both ways, white dashes between lanes going the same way
    const lanes = r.lanes || 0, lane = S.lane_m;
    const line = trimLine(r.xz, 7, 7);
    if (!line || closed) continue;
    if (!r.oneway && r.width_m >= S.centre_line_min_width_m) {
      B.marks.ribbon(line, 0.15, 0, yellow);
      for (let k = 1; k < lanes / 2; k++) for (const side of [-1, 1]) B.marks.dashes(line, 0.13, 3, 5, 0, white, { offset: side * k * lane });
    } else if (r.oneway && lanes >= 2) {
      for (let k = 1; k < lanes; k++) B.marks.dashes(line, 0.13, 3, 5, 0, white, { offset: (k - lanes / 2) * lane });
    }
  }
  // the island inside the roundabout
  for (const r of D.roads.filter((q) => q.junction === 'roundabout')) {
    const [cx, cz] = ringCentroid(r.xz);
    const rad = r.xz.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cz), 0) / r.xz.length - r.width_m / 2 - 0.3;
    if (rad > 1) { B.kerb.disc(cx, cz, rad + 0.3, 0, kerb); B.soft.disc(cx, cz, rad, 0, color(S.planting_color), 1 / 3, 20); W.island = { x: cx, z: cz, r: rad }; }
  }
  // zebra crossings: the mapped crossing ways, and the mapped crossing points that no way passes
  const zebra = (line, width) => B.marks.dashes(line, width, S.crossing.stripe_m, S.crossing.gap_m, 0, white);
  const crossingWays = D.paths.filter((p) => p.kind === 'crossing');
  for (const p of crossingWays) zebra(p.xz, p.width_m);
  for (const c of D.points) {
    if (c.kind !== 'crossing' || c.crossing === 'unmarked' || c.crossing === 'no') continue;
    if (crossingWays.some((p) => p.xz.some((q) => Math.hypot(q[0] - c.x, q[1] - c.z) < 7))) continue;
    const n = nearestRoad(c.x, c.z, 6);
    if (!n) continue;
    const hw = n.road.width_m / 2 + 0.2; // the crossing runs across the street, through the mapped point
    zebra([[n.x - n.nx * hw, n.z - n.nz * hw], [n.x + n.nx * hw, n.z + n.nz * hw]], S.path_widths_m.crossing);
  }
  for (const s of D.streams) B.water.ribbon(s.xz, s.width_m, 0, color(S.water_color), { caps: true });
}

// The nearest point of a street centreline: { x, z, d, dx, dz (unit, along), nx, nz (unit, across), road }.
export function nearestRoad(x, z, within = 30, list = W.roadsNear) {
  let best = null;
  for (const r of list) for (let k = 0; k < r.xz.length - 1; k++) {
    const a = r.xz[k], b = r.xz[k + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1);
    const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < within && (!best || d < best.d)) { const l = Math.sqrt(l2); best = { x: px, z: pz, d, dx: dx / l, dz: dz / l, nx: dz / l, nz: -dx / l, road: r }; }
  }
  return best;
}

// The shell of a building. Tower A's plaza door is a real opening: the lintel stays solid, the way through it does not,
// and the gap is narrower than a car.
function addShell(b) {
  const door = D.doors.find((d) => d.id === 'A_plaza');
  const tA = D.towers.find((t) => t.id === 'A');
  const open = door && tA && b.style === 'tower' && Math.hypot(b.center_xz[0] - tA.center_xz[0], b.center_xz[1] - tA.center_xz[1]) < 1;
  if (!open) { addRing(b.footprint_xz, 0, b.height_m, 'building'); return; }
  const gap = 1.8, head = 3.4;
  const ring = b.footprint_xz;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz) || 1;
    const dist = Math.abs((door.x - a[0]) * dz - (door.z - a[1]) * dx) / len;
    const t = ((door.x - a[0]) * dx + (door.z - a[1]) * dz) / (len * len);
    if (dist > 0.45 || t < 0.02 || t > 0.98) { addSegment(a[0], a[1], c[0], c[1], 0, b.height_m, 'building'); continue; }
    const ux = dx / len, uz = dz / len, u = t * len, p = (s) => [a[0] + ux * s, a[1] + uz * s];
    const u0 = Math.max(0.15, u - gap / 2), u1 = Math.min(len - 0.15, u + gap / 2);
    const A = p(0), B0 = p(u0), C0 = p(u1), D0 = p(len);
    addSegment(A[0], A[1], B0[0], B0[1], 0, b.height_m, 'building');
    addSegment(C0[0], C0[1], D0[0], D0[1], 0, b.height_m, 'building');
    addSegment(B0[0], B0[1], C0[0], C0[1], 0, b.height_m, 'building', head);
  }
}

// ------------------------------------------------------------------ buildings
function buildings() {
  // Gwanghwamun is mapped part by part; landmarks.js builds it from those parts, so they are left out here.
  // Geunjeongjeon is too: its mapped parts stack into a glass block, and landmarks.js draws the hall instead.
  const throne = D.buildings.find((q) => /근정전|Geunjeongjeon/.test(`${q.name || ''} ${q.name_en || ''}`));
  const gate = D.buildings.find((b) => b.style === 'gate');
  const gateRing = gate ? growRing(gate.footprint_xz, 1.5) : null;
  W.gateParts = [];
  // the two long railings mapped in front of the gate are the sides of its terrace; landmarks.js draws them in stone
  W.woldaeRails = gate ? D.walls.filter((w) => w.kind === 'fence' && w.length_m > 30 && w.xz.every((p) => Math.hypot(p[0] - gate.center_xz[0], p[1] - gate.center_xz[1]) < 75)) : [];
  const parts = D.buildings.filter((b) => b.part);
  for (const b of D.buildings) {
    if (b.part && gateRing && pointInRing(b.center_xz[0], b.center_xz[1], gateRing)) { W.gateParts.push(b); continue; }
    if (throne && b !== throne && Math.hypot(b.center_xz[0] - throne.center_xz[0], b.center_xz[1] - throne.center_xz[1]) < 14) continue;
    // what blocks the way: every outline in the walkable area that reaches the ground
    if (b.in_study && b.style !== 'canopy' && !(b.min_height_m > 2.2) && !(b.part && b.height_m < 2.2)) addShell(b);
    if (b.drawn_by_parts) continue;
    // A large, wandering outline inside the palace with no mapped height is a courtyard, not a tower.
    if (b.height_status === 'assumed' && b.box && b.box.fill < 0.5 && b.area_m2 > 700 && D.g.landmarks.traditional_zones_xz.some((z) => z.style === 'palace' && pointInRing(b.center_xz[0], b.center_xz[1], z.xz))) continue;
    switch (b.style) {
      case 'tower': case 'gate': case 'pavilion': break; // landmarks.js
      case 'canopy': canopy(b); break;
      case 'hoarding': hoarding(b); break;
      case 'hanok': case 'palace':
        if (b.part) traditionalPart(b, parts); else traditional(b);
        break;
      default: modern(b);
    }
  }
}

// A mapped part of a palace building: a terrace, a timber storey, a band of eaves or the roof on top.
function traditionalPart(b, parts) {
  const B = W.B, C = D.g.neighbours.colors;
  const ring = b.footprint_xz, y0 = b.min_height_m || 0, h = b.height_m, box = b.box;
  if (y0 === 0 && h <= 2.6) { B.stone.prism(ring, 0, h, color('#cfc8b8'), color('#c4bdae'), 1 / 3.2); return; } // a stone terrace
  const above = parts.some((p) => p !== b && (p.min_height_m || 0) >= h - 0.3 && Math.hypot(p.center_xz[0] - b.center_xz[0], p.center_xz[1] - b.center_xz[1]) < 6);
  if (y0 > 0 && !above && box && box.fill > 0.75) { // the top: a hipped roof on the part's own box
    hipRoof(box.c[0], box.c[1], box.l / 2, box.w / 2, box.bearing_deg * DEG, y0, h - y0, 0.3, { ridgeColor: '#d6d1c4' });
    return;
  }
  if (y0 > 0 && h - y0 <= 2.2) { // a band of eaves
    B.tile.prism(ring, y0, h, color(C.tile), color(C.tile), 1 / 2.4);
    B.tile.poly(ring, y0, color(C.palace_eaves), 1 / 2.4, false);
    return;
  }
  for (let k = 0; k < ring.length; k++) { // a timber storey
    const a = ring[k], c = ring[(k + 1) % ring.length];
    B.plain.wall(a[0], a[1], c[0], c[1], y0, y0 + (h - y0) * 0.8, color(C.palace_timber));
    B.plain.wall(a[0], a[1], c[0], c[1], y0 + (h - y0) * 0.8, h, color(C.palace_eaves));
  }
  B.tile.poly(ring, h, color(C.tile), 1 / 2.4, true);
}

function modern(b) {
  const B = W.B, N = D.g.neighbours, C = N.colors;
  const ring = b.footprint_xz, id = idNum(b.osm), y0 = b.min_height_m || 0, h = Math.max(b.height_m, y0 + 2.5);
  const style = b.style === 'glass' ? 'glass' : b.style === 'office' ? 'office' : 'low';
  const col = tint(C[style][Math.floor(hash01(id, 7) * C[style].length)], 0.07, hash01(id, 8));
  const white = color('#ffffff');
  const groundH = y0 === 0 && h >= 7 ? (style === 'glass' ? 5.4 : 3.9) : 0;
  const storey = style === 'glass' ? 3.9 : 3.5, bay = style === 'glass' ? 1.6 : style === 'office' ? 3.3 : 2.9;
  const storeys = Math.max(1, Math.round((h - y0 - groundH) / storey));
  let u = Math.floor(hash01(id, 9) * 4);
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.25) continue;
    const bays = Math.max(1, Math.round(len / bay));
    if (len < 1.6) { B.plain.wall(a[0], a[1], c[0], c[1], y0, h, col); continue; } // too narrow for a window
    B[style].wall(a[0], a[1], c[0], c[1], y0 + groundH, h, style === 'glass' ? white : col, u / 4, (u + bays) / 4, 0, storeys / 4);
    if (groundH) {
      if (style === 'glass') { const n = Math.max(1, Math.round(len / 3.2)); B.lobby.wall(a[0], a[1], c[0], c[1], 0, groundH, white, 0, n, 0, 1); }
      else if (len >= 3.5) { const n = Math.max(1, Math.round(len / 5.2)); B.shop.wall(a[0], a[1], c[0], c[1], 0, groundH, col, u / 4, (u + n) / 4, 0, 1); }
      else B.plain.wall(a[0], a[1], c[0], c[1], 0, groundH, col);
    }
    u += bays;
  }
  // the roof sits a little below the top of the walls, which makes a parapet
  B.plain.poly(ring, h - 0.4, tint(C.roof, 0.1, hash01(id, 10)), 0.25, true);
  if (y0 > 0) B.plain.poly(ring, y0, tint(C.parapet, 0.1, 0.5), 0.25, false);
  // plant on the roofs of the larger blocks: a guess, for the skyline
  if (b.box && h > 26 && b.area_m2 > 420 && !b.part) {
    const k = 0.26 + 0.14 * hash01(id, 11);
    B.plain.box(b.box.c[0], h - 0.4, b.box.c[1], b.box.l * k, b.box.w * (k + 0.1), 2.4 + 1.6 * hash01(id, 12), b.box.bearing_deg * DEG, tint(C.parapet, 0.12, hash01(id, 13)));
  }
}

function canopy(b) {
  const B = W.B, C = D.g.neighbours.colors;
  const top = Math.max(b.height_m, 3), col = color(C.canopy);
  B.plain.prism(b.footprint_xz, top - 0.3, top, col, tint(C.canopy, 0.08, 0.2));
  B.plain.poly(b.footprint_xz, top - 0.3, tint(C.canopy, 0.1, 0.1), 0.25, false);
  if (b.in_study && b.footprint_xz.length <= 12) for (const p of growRing(b.footprint_xz, -0.35)) B.metal.post(p[0], 0, p[1], 0.09, top - 0.3, color('#8d9094'), 5);
}

function hoarding(b) {
  const col = color(D.g.neighbours.colors.hoarding);
  const ring = b.footprint_xz;
  for (let k = 0; k < ring.length; k++) { const a = ring[k], c = ring[(k + 1) % ring.length]; W.B.plain.wall(a[0], a[1], c[0], c[1], 0, b.height_m, col); W.B.plain.wall(c[0], c[1], a[0], a[1], 0, b.height_m, col); }
  W.B.areas.poly(ring, 0, color(D.g.streets.construction_color), 1 / 2.4);
}

// Hanok and palace buildings: plastered or timber walls under a grey tiled roof with upturned corners.
function traditional(b) {
  const B = W.B, C = D.g.neighbours.colors, palace = b.style === 'palace';
  const ring = b.footprint_xz, id = idNum(b.osm), box = b.box, h = b.height_m;
  const boxy = box && box.fill > 0.8 && box.w > 2.2 && ring.length <= 10;
  const rise = boxy ? clamp(box.w * 0.3, 0.9, 5.2) : 0.6;
  const wallH = Math.max(2.3, h - rise);
  const timber = tint(palace ? C.palace_timber : C.hanok_timber, 0.08, hash01(id, 14));
  const plaster = tint(palace ? C.palace_wall : C.hanok_wall, 0.04, hash01(id, 15));
  const eaves = palace ? color(C.palace_eaves) : timber;
  if (/근정전|Geunjeongjeon/.test(`${b.name || ''} ${b.name_en || ''}`)) return; // landmarks.js draws the throne hall
  const hall = palace && (boxy || b.area_m2 < 450); // the large, many-cornered outlines inside the walls are not timber halls
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    B.plain.wall(a[0], a[1], c[0], c[1], 0, 0.45, color('#a39d90'));                       // stone footing
    B.plain.wall(a[0], a[1], c[0], c[1], 0.45, wallH * 0.82, hall ? timber : plaster);     // the wall
    B.plain.wall(a[0], a[1], c[0], c[1], wallH * 0.82, wallH, eaves);                      // the beam under the eaves
  }
  if (boxy) hipRoof(box.c[0], box.c[1], box.l / 2, box.w / 2, box.bearing_deg * DEG, wallH, rise, clamp(box.w * 0.13, 0.6, 1.9), { ridgeColor: palace ? '#d6d1c4' : C.tile_ridge });
  else {
    const out = growRing(ring, 0.75);
    B.tile.prism(out, wallH - 0.05, wallH + 0.5, color(C.tile), color(C.tile), 1 / 2.4);
    B.tile.poly(out, wallH - 0.05, color(C.tile), 1 / 2.4, false);
  }
}

// A hipped roof over a rectangle: centre, half length a (along heading), half width b, eaves at y0, ridge `rise`
// higher, overhanging by o, with the corners of the eaves lifted as on a Korean roof.
export function hipRoof(cx, cz, a, b, heading, y0, rise, o, { ridgeColor = '#3a3d42', lift = null, pyramid = false, tile = null } = {}) {
  const B = W.B, C = D.g.neighbours.colors, col = tile || color(C.tile), draw = tile ? B.plain : B.tile;
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const A = a + o, Bq = b + o;
  const rl = pyramid ? 0.05 : Math.max(0.15, a - b * 0.72);
  const up = lift == null ? clamp(b * 0.09, 0.12, 0.6) : lift;
  const P = (s, t, y) => [cx + fx * s + rx * t, y, cz + fz * s + rz * t];
  const yr = y0 + rise;
  const S = 1 / 2.4;
  // a triangle that always faces up, with the tile rows running down the slope
  const tri = (p, q, r2, eave) => {
    const nY = (q[2] - p[2]) * (r2[0] - p[0]) - (q[0] - p[0]) * (r2[2] - p[2]);
    const uv = (v) => { const dx = v[0] - cx, dz = v[2] - cz; const s = dx * fx + dz * fz, t = dx * rx + dz * rz; return eave === 'long' ? [s * S * 3, (yr - v[1]) * S * 2 + Math.abs(t) * S] : [t * S * 3, (yr - v[1]) * S * 2 + Math.abs(s) * S]; };
    if (nY >= 0) draw.tri(p, q, r2, col, uv(p), uv(q), uv(r2)); else draw.tri(p, r2, q, col, uv(p), uv(r2), uv(q));
  };
  for (const side of [1, -1]) {
    // a long side: the two lifted corners, the middle of the eaves, the ridge
    const c1 = P(-A, side * Bq, y0 + up), c2 = P(A, side * Bq, y0 + up), m = P(0, side * Bq, y0), r1 = P(-rl, 0, yr), r2 = P(rl, 0, yr);
    tri(c1, m, r1, 'long'); tri(m, r2, r1, 'long'); tri(m, c2, r2, 'long');
    // an end
    const e1 = P(side * A, -Bq, y0 + up), e2 = P(side * A, Bq, y0 + up), me = P(side * A, 0, y0), rr = P(side * rl, 0, yr);
    tri(e1, me, rr, 'end'); tri(me, e2, rr, 'end');
  }
  if (!pyramid) B.plain.box(cx, yr - 0.12, cz, rl * 2 + 0.5, 0.42, 0.4, heading, color(ridgeColor));
}

// The lower roof of a two-tier building: a skirt of tiles from the eaves (half sizes A, Bq at y0, corners
// lifted) up to the foot of the storey above (half sizes a2, b2 at y1).
export function skirtRoof(cx, cz, A, Bq, heading, y0, a2, b2, y1, lift = 0.4) {
  const B = W.B, col = color(D.g.neighbours.colors.tile);
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const P = (s, t, y) => [cx + fx * s + rx * t, y, cz + fz * s + rz * t];
  const S = 1 / 2.4;
  const tri = (p, q, r2, eave) => {
    const nY = (q[2] - p[2]) * (r2[0] - p[0]) - (q[0] - p[0]) * (r2[2] - p[2]);
    const uv = (v) => { const dx = v[0] - cx, dz = v[2] - cz; const s = dx * fx + dz * fz, t = dx * rx + dz * rz; return eave === 'long' ? [s * S * 3, (y1 - v[1]) * S * 2 + Math.abs(t) * S] : [t * S * 3, (y1 - v[1]) * S * 2 + Math.abs(s) * S]; };
    if (nY >= 0) B.tile.tri(p, q, r2, col, uv(p), uv(q), uv(r2)); else B.tile.tri(p, r2, q, col, uv(p), uv(r2), uv(q));
  };
  for (const side of [1, -1]) {
    const c1 = P(-A, side * Bq, y0 + lift), c2 = P(A, side * Bq, y0 + lift), m = P(0, side * Bq, y0), i1 = P(-a2, side * b2, y1), i2 = P(a2, side * b2, y1);
    tri(c1, m, i1, 'long'); tri(m, i2, i1, 'long'); tri(m, c2, i2, 'long');
    const e1 = P(side * A, -Bq, y0 + lift), e2 = P(side * A, Bq, y0 + lift), me = P(side * A, 0, y0), j1 = P(side * a2, -b2, y1), j2 = P(side * a2, b2, y1);
    tri(e1, me, j1, 'end'); tri(me, j2, j1, 'end'); tri(me, e2, j2, 'end');
  }
}

// ------------------------------------------------------------------ walls
function walls() {
  const B = W.B, G = D.g.walls;
  for (const w of D.walls) {
    const t = G.thickness_m[w.kind] || 0.4, h = w.height_m;
    const col = color(G.colors[w.kind] || G.colors.wall);
    if (w.in_study) addLine(w.xz, t / 2, h, w.kind);
    if (W.woldaeRails.includes(w)) continue;
    for (let k = 0; k < w.xz.length - 1; k++) {
      const a = w.xz[k], c = w.xz[k + 1];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.05) continue;
      const heading = Math.atan2(c[0] - a[0], -(c[1] - a[1])), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      if (w.kind === 'city_wall') {
        // the palace wall: dressed stone below, plaster above, under a tiled coping
        B.stone.box(mx, 0, mz, len + t, t, h * 0.42, heading, col, col, 1 / 3.2);
        B.plain.box(mx, h * 0.42, mz, len + t, t * 0.86, h * 0.58 - 0.5, heading, tint(G.colors.city_wall, 0.03, 0.9));
        B.tile.box(mx, h - 0.5, mz, len + t + 0.3, t + 0.7, 0.28, heading, color(G.colors.cap), color(G.colors.cap), 1 / 2.4);
        B.plain.box(mx, h - 0.22, mz, len + t, 0.3, 0.22, heading, color('#3d4045'));
      } else if (w.kind === 'hedge') B.plain.box(mx, 0, mz, len + t, t, h, heading, tint(G.colors.hedge, 0.1, hash01(idNum(w.osm) + k, 16)));
      else if (w.kind === 'fence') { B.metal.box(mx, 0.15, mz, len, 0.05, h - 0.15, heading, col); }
      else B.plain.box(mx, 0, mz, len + t, t, h, heading, col);
    }
  }
}

// ------------------------------------------------------------------ the mountains behind the palace
// Bugaksan (342 m, published summit) stands north of the Blue House; Inwangsan (338 m) stands to the west.
// The plaza is about 38 m above the sea, so the summits are that much lower here. The south face is drawn
// broad enough to read from Gwanghwamun: the real summit is 3.5 km off, and a narrow gaussian would be a speck.
function mountains() {
  const bugak = { x: 382, z: -3485, h: 304 }, face = { x: 60, z: -2280, h: 196 }, saddle = { x: -720, z: -1960, h: 150 }, inwang = { x: -1719, z: -1111, h: 300 };
  const blue = { x: -232, z: -1327 };
  const x0 = -2800, x1 = 1500, z0 = -4500, z1 = -680, nx = 96, nz = 72;
  const r = rng(77);
  const jitter = Array.from({ length: (nx + 1) * (nz + 1) }, () => r());
  const g = new THREE.BufferGeometry();
  const pos = [], col = [];
  const haze = color(D.g.look.fog_color), forest = color('#6d9448'), pine = color('#3e6840'), rock = color('#c8bba6'), lawn = color('#8fb85a');
  const gauss = (x, z, p, s) => p.h * Math.exp(-((x - p.x) ** 2 + (z - p.z) ** 2) / (2 * s * s));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz, n = jitter[j * (nx + 1) + i];
    const west = gauss(x, z, inwang, 520);
    let h = gauss(x, z, bugak, 1050) + gauss(x, z, face, 760) + gauss(x, z, saddle, 680);
    h *= clamp((-1280 - z) / 420, 0, 1); // the palace grounds and the city stay flat; the ridge rises behind the Blue House
    const bd = Math.hypot(x - blue.x, z - blue.z);
    if (bd < 210) h *= clamp((bd - 145) / 65, 0, 1); // the Blue House lawn is level
    h = Math.max(0, (h + west) * (0.9 + 0.18 * n) - 4);
    pos.push(x, h, z);
    const dist = Math.hypot(x, z);
    const c = lawn.clone().lerp(pine, clamp(h / 28, 0, 1)).lerp(forest, clamp((h - 20) / 80, 0, 1) * (0.4 + 0.6 * n)).lerp(rock, clamp((h - 175) / 110, 0, 1)).lerp(haze, clamp((dist - 900) / 4000, 0, 0.34));
    col.push(c.r, c.g, c.b);
  }
  const idx = [], yh = (k) => pos[k * 3 + 1];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (yh(a) < 1.2 && yh(b) < 1.2 && yh(c) < 1.2 && yh(d) < 1.2) continue; // flat ground stays the park, not a dark sheet
    idx.push(a, c, b, b, c, d);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }));
  m.name = 'mountains';
  m.matrixAutoUpdate = false;
  W.group.add(m);
}

// ------------------------------------------------------------------ trees
function trees() {
  const V = D.g.vegetation, kinds = Object.entries(V.kinds);
  const palaceZones = D.g.landmarks.traditional_zones_xz.filter((z) => z.style === 'palace');
  const list = [];
  D.trees.forEach((t, i) => {
    const r = rng(1000 + i * 7919);
    let name;
    const inPalace = palaceZones.some((z) => pointInRing(t.x, t.z, z.xz));
    if (t.leaf_type === 'needleleaved' || (inPalace && r() < V.palace_pine_share)) name = 'pine';
    else if (t.status === 'assumed street tree' || t.status === 'on a mapped tree row') name = r() < 0.72 ? 'ginkgo' : 'zelkova'; // Seoul's street trees
    else { let x = r() * kinds.reduce((s, [, k]) => s + k.share, 0); name = kinds[kinds.length - 1][0]; for (const [n, k] of kinds) { if (x < k.share) { name = n; break; } x -= k.share; } }
    const k = V.kinds[name];
    const h = t.height_m || r.range(k.height_m[0], k.height_m[1]);
    const tree = { x: t.x, z: t.z, h, crown: r.range(k.crown_m[0], k.crown_m[1]), kind: name, shape: k.shape, col: r.pick(k.colors), status: t.status, seed: r() };
    list.push(tree);
    if (Math.abs(t.x) < D.half + 20 && Math.abs(t.z) < D.half + 20) addCircle(t.x, t.z, 0.32, 100, 'tree');
  });
  W.trees = list;

  // one crown shape, used two or three times a tree; one trunk
  const crownGeo = new THREE.IcosahedronGeometry(1, 2);
  const cp = crownGeo.attributes.position, rr = rng(5);
  const seen = new Map();
  for (let i = 0; i < cp.count; i++) { // the same point of the shape must move the same way wherever it is repeated
    const key = `${cp.getX(i).toFixed(3)},${cp.getY(i).toFixed(3)},${cp.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.82 + rr() * 0.36);
    const s = seen.get(key);
    cp.setXYZ(i, cp.getX(i) * s, cp.getY(i) * s, cp.getZ(i) * s);
  }
  crownGeo.computeVertexNormals();
  const trunkGeo = new THREE.CylinderGeometry(0.55, 1, 1, 6, 1, true);
  trunkGeo.translate(0, 0.5, 0);
  const blobs = [];
  for (const t of list) {
    const { h, crown: c } = t, s = t.seed * 6.283;
    const ox = Math.cos(s), oz = Math.sin(s);
    if (t.shape === 'tall') blobs.push([t, 0, 0.62 * h, 0, c, 0.36 * h, c], [t, ox * 0.3 * c, 0.84 * h, oz * 0.3 * c, 0.62 * c, 0.17 * h, 0.62 * c], [t, -ox * 0.45 * c, 0.48 * h, -oz * 0.45 * c, 0.7 * c, 0.2 * h, 0.7 * c]);
    else if (t.shape === 'pine') blobs.push([t, ox * 0.2 * c, 0.8 * h, oz * 0.2 * c, c, 0.13 * h, c], [t, -ox * 0.5 * c, 0.66 * h, -oz * 0.5 * c, 0.66 * c, 0.09 * h, 0.66 * c], [t, ox * 0.55 * c, 0.92 * h, oz * 0.55 * c, 0.6 * c, 0.09 * h, 0.6 * c]);
    else blobs.push([t, 0, 0.7 * h, 0, c, 0.27 * h, c], [t, ox * 0.55 * c, 0.6 * h, oz * 0.55 * c, 0.68 * c, 0.2 * h, 0.68 * c], [t, -ox * 0.5 * c, 0.64 * h, -oz * 0.5 * c, 0.72 * c, 0.21 * h, 0.72 * c]);
  }
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), blobs.length);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(V.trunk_color), roughness: 1 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c3 = new THREE.Color();
  blobs.forEach(([t, dx, y, dz, sx, sy, sz], i) => {
    e.set(0, t.seed * 9 + i, 0); q.setFromEuler(e);
    m.compose(p.set(t.x + dx, y, t.z + dz), q, sc.set(sx, sy, sz));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, c3.set(t.col).multiplyScalar(0.86 + 0.28 * hash01(i, 17)));
  });
  list.forEach((t, i) => {
    const lean = t.shape === 'pine' ? 0.12 : 0.02;
    e.set(lean * Math.cos(t.seed * 20), 0, lean * Math.sin(t.seed * 20)); q.setFromEuler(e);
    const rad = D.g.vegetation.trunk_radius_m * (0.7 + t.h / 14);
    m.compose(p.set(t.x, 0, t.z), q, sc.set(rad, t.h * (t.shape === 'pine' ? 0.82 : 0.6), rad));
    trunks.setMatrixAt(i, m);
  });
  for (const im of [crowns, trunks]) { im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.frustumCulled = false; W.group.add(im); }
  crowns.instanceColor.needsUpdate = true;
  crowns.name = 'tree crowns'; trunks.name = 'tree trunks';

  // fallen leaves under the broadleaved trees of the walkable area
  const under = list.filter((t) => t.shape !== 'pine' && Math.abs(t.x) < D.half + 40 && Math.abs(t.z) < D.half + 40);
  const leafGeo = new THREE.PlaneGeometry(1, 1);
  leafGeo.rotateX(-Math.PI / 2);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ map: W.T.leaves, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -24 }), under.length);
  under.forEach((t, i) => {
    e.set(0, t.seed * 40, 0); q.setFromEuler(e);
    const s = t.crown * (2.6 + t.seed);
    m.compose(p.set(t.x + Math.cos(t.seed * 50) * 0.8, 0.012, t.z + Math.sin(t.seed * 50) * 0.8), q, sc.set(s, 1, s));
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i, c3.set(t.col).multiplyScalar(0.95));
  });
  leaves.receiveShadow = true; leaves.frustumCulled = false; leaves.name = 'fallen leaves'; leaves.renderOrder = -5;
  if (under.length) { leaves.instanceColor.needsUpdate = true; W.group.add(leaves); }
  W.leaves = leaves;
}

// ------------------------------------------------------------------ street furniture
function furniture() {
  const B = W.B;
  const dark = color('#3b4046'), steel = color('#9a9ea3'), glassBlue = color('#9fc3d6');
  for (const p of D.points) {
    if (Math.abs(p.x) > D.half + 60 || Math.abs(p.z) > D.half + 60) continue;
    const n = nearestRoad(p.x, p.z, 25);
    const along = n ? Math.atan2(n.dx, -n.dz) : 0;
    if (p.kind === 'bus_stop') {
      // a shelter beside the kerb: two posts, a glass back, a flat roof, and the stop's round sign
      const away = n ? Math.sign((p.x - n.x) * n.nx + (p.z - n.z) * n.nz) || 1 : 1;
      const bx = p.x + (n ? n.nx * away * 1.1 : 0), bz = p.z + (n ? n.nz * away * 1.1 : 0);
      B.metal.box(bx, 2.45, bz, 4.4, 1.6, 0.12, along, dark);
      B.plain.box(bx + (n ? n.nx * away * 0.7 : 0), 0.3, bz + (n ? n.nz * away * 0.7 : 0), 4.2, 0.05, 2.1, along, glassBlue);
      for (const s of [-1.9, 1.9]) B.metal.post(bx + Math.sin(along) * s, 0, bz - Math.cos(along) * s, 0.05, 2.45, steel, 5);
      B.plain.box(bx, 0.42, bz + 0, 2.6, 0.36, 0.06, along, color('#7d6a55'));
      const sx = bx + Math.sin(along) * 2.8, sz = bz - Math.cos(along) * 2.8;
      B.metal.post(sx, 0, sz, 0.04, 2.6, steel, 5);
      B.plain.box(sx, 2.25, sz, 0.5, 0.06, 0.5, along, color('#2f6fb0'));
    } else if (p.kind === 'subway_entrance') {
      // a stair head: low walls on three sides, a canopy, and the pillar sign
      B.plain.box(p.x, 0, p.z, 5.2, 2.6, 1.05, along, color('#8f9498'));
      B.metal.box(p.x, 2.7, p.z, 5.8, 3.1, 0.14, along, dark);
      for (const [s, t] of [[-2.5, -1.2], [-2.5, 1.2], [2.5, -1.2], [2.5, 1.2]]) B.metal.post(p.x + Math.sin(along) * s + Math.cos(along) * t, 1.05, p.z - Math.cos(along) * s + Math.sin(along) * t, 0.05, 1.65, steel, 5);
      const sx = p.x + Math.sin(along) * 3.4, sz = p.z - Math.cos(along) * 3.4;
      B.plain.box(sx, 0, sz, 0.5, 0.5, 3.2, along, dark);
      B.plain.box(sx, 2.5, sz, 0.56, 0.56, 0.5, along, color('#f2a900'));
      addBox(p.x, p.z, 2.6, 1.3, along, 1.05, 'subway');
    } else if (p.kind === 'traffic_signals') {
      const away = n ? Math.sign((p.x - n.x) * n.nx + (p.z - n.z) * n.nz) || 1 : 1;
      const hw = n ? n.road.width_m / 2 + 0.8 : 3;
      const px = (n ? n.x : p.x) + (n ? n.nx * away * hw : 0), pz = (n ? n.z : p.z) + (n ? n.nz * away * hw : 0);
      B.metal.post(px, 0, pz, 0.11, 6, steel, 6, 0.08);
      const across = n ? Math.atan2(-n.nx * away, n.nz * away) : 0; // the arm reaches over the carriageway
      B.metal.box(px + Math.sin(across) * 2.2, 5.6, pz - Math.cos(across) * 2.2, 4.4, 0.1, 0.1, across, steel);
      const hx = px + Math.sin(across) * 3.9, hz = pz - Math.cos(across) * 3.9;
      B.plain.box(hx, 5.15, hz, 1.3, 0.3, 0.42, across, color('#1d2023'));
      ['#c0392b', '#d9a521', '#2f9e55'].forEach((c, k) => B.plain.box(hx + Math.sin(across) * (k - 1) * 0.4, 5.23, hz - Math.cos(across) * (k - 1) * 0.4, 0.26, 0.34, 0.26, across, color(c)));
      addCircle(px, pz, 0.14, 6, 'pole');
    } else if (p.kind === 'bench') {
      const h = p.direction_deg != null ? p.direction_deg * DEG + Math.PI / 2 : along;
      B.plain.box(p.x, 0.38, p.z, 1.8, 0.48, 0.07, h, color('#8a6a48'));
      for (const s of [-0.7, 0.7]) B.metal.box(p.x + Math.sin(h) * s, 0, p.z - Math.cos(h) * s, 0.07, 0.42, 0.38, h, dark);
    } else if (p.kind === 'bicycle_rental') {
      // a Seoul public bike dock: a rail and a row of green and white bicycles
      B.metal.box(p.x, 0.75, p.z, 7, 0.06, 0.06, along, steel);
      for (let k = -3; k <= 3; k++) {
        const bx = p.x + Math.sin(along) * k, bz = p.z - Math.cos(along) * k;
        B.metal.post(bx, 0, bz, 0.03, 0.78, steel, 4);
        if (k % 3 !== 0 || k === 0) { B.plain.box(bx + Math.cos(along) * 0.55, 0.32, bz + Math.sin(along) * 0.55, 0.07, 1.5, 0.5, along, color(k % 2 ? '#27a567' : '#e8ebe9')); B.plain.box(bx + Math.cos(along) * 0.55, 0, bz + Math.sin(along) * 0.55, 0.05, 1.7, 0.34, along, color('#22262a')); }
      }
    } else if (p.kind === 'flagpole') {
      B.metal.post(p.x, 0, p.z, 0.12, 14, steel, 6, 0.06);
      addCircle(p.x, p.z, 0.15, 14, 'pole');
    }
  }
  lamps();
}

// Places the game needs kept clear of assumed street furniture: the parked cars, the sign, the booth, the
// start, the ball, the doors, the tour stops and the gates of the lap.
export function reserved(x, z, pad) {
  const g = D.g, spots = [g.player.start, g.sign.at, g.dj.at, g.fun.ball.home, ...g.cars.stalls, ...g.tour.stops, ...D.doors, ...D.race_gates];
  return spots.some((s) => Math.hypot(s.x - x, s.z - z) < pad);
}

// Lamp posts are not in the data. They are set along the streets of the walkable area as an assumption:
// one every `every` metres, on alternate sides, clear of junctions, buildings and other streets.
function lamps() {
  const B = W.B, steel = color('#7f8489'), every = 34;
  const near = D.buildings.filter((b) => b.in_study && b.style !== 'canopy');
  W.lamps = [];
  for (const r of W.roadsNear) {
    if (r.junction || r.kind === 'service' || r.length_m < 40) continue;
    let s = every / 2, k = 0, acc = 0;
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
      for (; s <= acc + len; s += every, k++) {
        const t = s - acc, side = r.oneway ? 1 : k % 2 ? 1 : -1; // one-way streets are lit from the kerb on their right
        const off = r.width_m / 2 + 0.75;
        const x = a[0] + dx * t + dz * off * side, z = a[1] + dz * t - dx * off * side;
        if (Math.abs(x) > D.half + 30 || Math.abs(z) > D.half + 30) continue;
        // not on another carriageway, not in a building, not on top of another lamp
        const other = nearestRoad(x, z, 12, W.roadsNear.filter((q) => q !== r));
        if (other && other.d < other.road.width_m / 2 + 0.6) continue;
        if (near.some((q) => Math.abs(q.center_xz[0] - x) < 80 && Math.abs(q.center_xz[1] - z) < 80 && pointInRing(x, z, q.footprint_xz))) continue;
        if (W.lamps.some((q) => Math.hypot(q.x - x, q.z - z) < 12)) continue;
        if (reserved(x, z, 6)) continue;
        const h = Math.atan2(-dz * side, -dx * side); // the arm reaches over the street
        B.metal.post(x, 0, z, 0.1, 8.2, steel, 6, 0.06);
        B.metal.box(x + Math.sin(h) * 0.9, 8.1, z - Math.cos(h) * 0.9, 1.9, 0.09, 0.09, h, steel);
        B.plain.box(x + Math.sin(h) * 1.75, 7.98, z - Math.cos(h) * 1.75, 0.7, 0.26, 0.12, h, color('#e9e6dc'));
        addCircle(x, z, 0.13, 8, 'pole');
        W.lamps.push({ x, z });
      }
      acc += len;
    }
  }
}
