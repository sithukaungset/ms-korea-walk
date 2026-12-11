// The pieces that get models of their own: the two towers, Gwanghwamun, Dongsipjagak, the monuments, and the
// Microsoft sign (which is invented). Outlines and the gate's tier heights are mapped; the rest is design.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { W, hipRoof, skirtRoof } from './world.js';
import { color, tint, labelTexture, ringCentroid } from './build.js';
import { addCircle, addBox, addSegment } from './collide.js';
import { DEG, yawOf } from './core.js';
import { Office } from './office.js';

export function buildLandmarks() {
  plaza();
  for (const t of D.towers) tower(t);
  gate();
  pavilion();
  throneHall();
  gyeonghoeru();
  blueHouse();
  monuments();
  sign();
  videoWall();
}

// A ring (clockwise from above) moved out by d metres, edge by edge, with mitred corners.
export function offsetRing(ring, d) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], q = ring[i], r = ring[(i + 1) % n];
    let ax = q[0] - p[0], az = q[1] - p[1], bx = r[0] - q[0], bz = r[1] - q[1];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    ax /= la; az /= la; bx /= lb; bz /= lb;
    let mx = az + bz, mz = -(ax + bx);
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = az; mz = -ax; } else { mx /= ml; mz /= ml; }
    const k = Math.min(3, 1 / Math.max(0.3, mx * az + mz * -ax));
    out.push([q[0] + mx * d * k, q[1] + mz * d * k]);
  }
  return out;
}

// A flat sign: a texture on an upright rectangle whose front looks along `bearing`.
function board(x, y, z, w, h, bearing, texture, { emissive = 0, name = 'board' } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, metalness: 0 });
  if (emissive) { mat.emissive = new THREE.Color('#ffffff'); mat.emissiveMap = texture; mat.emissiveIntensity = emissive; }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z);
  m.rotation.y = yawOf(bearing); // a plane's front is +z
  m.name = name;
  W.group.add(m);
  return m;
}

// ------------------------------------------------------------------ the plaza between the towers
function plaza() {
  const P = D.g.towers.plaza;
  if (!P) return;
  const B = W.B;
  B.areas.poly(P.paving_xz, 0, color(P.color), 1 / 2.4);
  // bands of darker stone across the plaza, as a paving pattern
  const [cx, cz] = ringCentroid(P.paving_xz);
  const h = P.band_bearing_deg * DEG, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
  for (let k = -6; k <= 6; k++) {
    const ox = cx + fx * k * P.band_every_m, oz = cz + fz * k * P.band_every_m;
    const pts = [];
    for (let t = -40; t <= 40; t += 0.5) { const x = ox + rx * t, z = oz + rz * t; if (inside(x, z, P.paving_xz)) pts.push([x, z]); }
    if (pts.length >= 2) B.paths.ribbon([pts[0], pts[pts.length - 1]], P.band_m, 0, color(P.band_color), { uvScale: 1 / 2.4 });
  }
}
function inside(x, z, ring) {
  let c = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}

// ------------------------------------------------------------------ the K Twin Towers
function tower(t) {
  const B = W.B, G = D.g.towers;
  const ring = t.footprint_xz, h = t.height_m, f2f = t.floor_to_floor_m, lobby = G.lobby_height_m;
  const white = color('#ffffff'), frame = color(G.mullion_color), crown = color(G.crown_color);
  const lobbyFloors = Math.round(lobby / f2f);
  const warmFrom = t.id === 'A' ? Math.min(...G.microsoft_floors) : 0; // the first Microsoft floor
  const yWarm = warmFrom ? (warmFrom - 1) * f2f : h;
  let u = 0;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const bays = Math.max(1, Math.round(len / G.bay_m));
    const panes = Math.max(1, Math.round(len / 3));
    lobbyWall(B, a, c, len, lobby, white, panes, t.id === 'A' ? D.doors.find((d) => d.id === 'A_plaza') : null);
    const storeysLow = Math.round((yWarm - lobby) / f2f), storeysWarm = Math.round((h - yWarm) / f2f);
    B.tower.wall(a[0], a[1], c[0], c[1], lobby, yWarm, white, u / 4, (u + bays) / 4, 0, storeysLow / 4);
    if (storeysWarm > 0) B.towerWarm.wall(a[0], a[1], c[0], c[1], yWarm, h, white, u / 4, (u + bays) / 4, 0, storeysWarm / 4);
    // the parapet that hides the roof plant, seen from both sides
    B.plain.wall(a[0], a[1], c[0], c[1], h, h + G.crown_m, crown);
    B.plain.wall(c[0], c[1], a[0], a[1], h, h + G.crown_m, tint(G.crown_color, 0.15, 0.1));
    u += bays;
  }
  // a metal band over the lobby, and fins at the corners
  const band = offsetRing(ring, 0.28);
  B.metal.prism(band, lobby - 0.25, lobby + 0.3, frame, frame);
  B.metal.poly(band, lobby - 0.25, frame, 0.25, false);
  for (const p of offsetRing(ring, 0.05)) B.metal.post(p[0], 0, p[1], 0.16, h + G.crown_m, frame, 4);
  B.plain.poly(ring, h, color(D.g.neighbours.colors.roof), 0.25, true);
  // roof plant, set back from the edge
  const bx = t.box;
  B.plain.box(bx.c[0], h, bx.c[1], bx.l * 0.42, bx.w * 0.36, 3.4, bx.bearing_deg * DEG, color(G.core_color));
  t.lobby_floors = lobbyFloors;

  for (const d of D.doors.filter((q) => q.tower === t.id)) door(d);
  if (t.id === 'A') interior(t);
}

// The lobby glass, with a person-width opening where Tower A's plaza door is. The lintel fills the rest of the storey.
function lobbyWall(B, a, c, len, lobby, white, panes, door) {
  if (!door) { B.lobby.wall(a[0], a[1], c[0], c[1], 0, lobby, white, 0, panes, 0, 1); return; }
  const dx = c[0] - a[0], dz = c[1] - a[1];
  const dist = Math.abs((door.x - a[0]) * dz - (door.z - a[1]) * dx) / len;
  const u = ((door.x - a[0]) * dx + (door.z - a[1]) * dz) / len;
  if (dist > 0.45 || u < 0.4 || u > len - 0.4) { B.lobby.wall(a[0], a[1], c[0], c[1], 0, lobby, white, 0, panes, 0, 1); return; }
  const ux = dx / len, uz = dz / len, half = 0.9, p = (s) => [a[0] + ux * s, a[1] + uz * s];
  const u0 = u - half, u1 = u + half;
  const span = (s0, s1, y0, y1) => {
    if (s1 - s0 < 0.08) return;
    const A = p(s0), C = p(s1);
    B.lobby.wall(A[0], A[1], C[0], C[1], y0, y1, white, 0, Math.max(1, Math.round((s1 - s0) / 3)), 0, 1);
  };
  span(0, u0, 0, lobby);
  span(u1, len, 0, lobby);
  span(u0, u1, 3.35, lobby);
}

function door(d) {
  const B = W.B, G = D.g.towers;
  const [ax, az] = d.along_xz, [ox, oz] = d.outward_xz;
  const heading = Math.atan2(ax, -az);
  const dark = color('#23282d'), glass = color('#a9c6d4'), steel = color(G.mullion_color);
  const w = d.width_m, hgt = 3.3, open = d.id === 'A_plaza' ? 1.8 : 0;
  if (open) {
    // jambs and a head, and glass sidelights: the middle is the way into the lobby
    for (const s of [-1, 1]) B.plain.box(d.x + ax * s * (w / 2 + 0.2) + ox * 0.12, 0, d.z + az * s * (w / 2 + 0.2) + oz * 0.12, 0.42, 0.4, hgt + 0.28, heading, dark);
    B.plain.box(d.x + ox * 0.12, hgt, d.z + oz * 0.12, w + 0.8, 0.4, 0.32, heading, dark);
    const side = (w - open) / 2;
    for (const s of [-1, 1]) {
      const o = s * (open / 2 + side / 2);
      B.lobby.box(d.x + ax * o + ox * 0.2, 0.04, d.z + az * o + oz * 0.2, side - 0.14, 0.08, hgt - 0.12, heading, glass);
    }
  } else {
    // the portal stands a hand proud of the glass
    B.plain.box(d.x + ox * 0.12, 0, d.z + oz * 0.12, w + 0.7, 0.36, hgt + 0.35, heading, dark);
    const leaves = Math.max(2, Math.round(w / 1.3)), lw = w / leaves;
    for (let k = 0; k < leaves; k++) {
      const s = (k - (leaves - 1) / 2) * lw;
      B.lobby.box(d.x + ax * s + ox * 0.2, 0.06, d.z + az * s + oz * 0.2, lw - 0.1, 0.3, hgt - 0.1, heading, glass);
      B.metal.box(d.x + ax * (s + lw * 0.32) + ox * 0.38, 0.95, d.z + az * (s + lw * 0.32) + oz * 0.38, 0.05, 0.06, 0.5, heading, steel); // a pull handle
    }
  }
  // the canopy
  const c = d.canopy_m;
  B.metal.box(d.x + ox * (c / 2 + 0.1), hgt + 0.4, d.z + oz * (c / 2 + 0.1), w + 2.2, c, 0.2, heading, color(G.crown_color));
  B.plain.box(d.x + ox * (c / 2 + 0.1), hgt + 0.34, d.z + oz * (c / 2 + 0.1), w + 2.0, c - 0.2, 0.06, heading, color('#f4efe4')); // its lit underside
  for (const s of [-1, 1]) {
    const px = d.x + ax * s * (w / 2 + 0.85) + ox * (c - 0.15), pz = d.z + az * s * (w / 2 + 0.85) + oz * (c - 0.15);
    B.metal.post(px, 0, pz, 0.07, hgt + 0.4, steel, 6);
    addCircle(px, pz, 0.09, hgt, 'post');
  }
  // a mat
  const m = [[-w / 2, 0.5], [w / 2, 0.5], [w / 2, 2.1], [-w / 2, 2.1]].map(([s, o]) => [d.x + ax * s + ox * o, d.z + az * s + oz * o]);
  B.paths.poly(m, 0, color('#4d5257'), 1);
}

// ------------------------------------------------------------------ inside Tower A
// Nothing of the lobby or the offices is published, so both are a guess built inside the mapped outline.
// The curtain wall faces outward only, so from in here it is clear glass and the streets show through.
function interior(t) {
  const B = W.B, door = D.doors.find((d) => d.id === 'A_plaza');
  const ring = t.footprint_xz, f2f = t.floor_to_floor_m;
  const floorY = (12 - 1) * f2f; // floor 1 sits on the pavement, so floor 12 is eleven storeys up
  const [ox, oz] = door.outward_xz, [ax, az] = door.along_xz;
  const lx = door.x - ox * 11, lz = door.z - oz * 11; // the lift, in from the plaza door
  const face = Math.atan2(ox, -oz), along = Math.atan2(ax, -az);
  const stone = color('#ddd6c8'), cream = color('#f4f1ea'), desk = color('#f7f6f3'), wood = color('#c4a574'), dark = color('#2c3136');
  const inset = offsetRing(ring, -0.45);

  B.stone.poly(inset, 0.04, stone, 1 / 2.2);                 // the lobby floor
  B.plain.poly(inset, 7.42, cream, 0.25, false);            // its ceiling, so the lobby is not open to the sky
  B.stone.poly(inset, floorY, color('#e7e2d8'), 1 / 1.8);   // floor 12
  B.plain.poly(inset, floorY + 3.55, cream, 0.25, false);

  // lights: strips in the ceilings, and lamps so the rooms read in the shadow of the tower
  for (const [y, reach] of [[7.2, 6], [floorY + 3.35, 5.2]]) {
    B.glow.box(lx, y, lz, reach, 0.42, 0.05, along, color('#fff6ea'));
    B.glow.box(lx - ox * 6, y, lz - oz * 6, reach * 0.65, 0.42, 0.05, along, color('#fff6ea'));
  }
  const lamp = (x, y, z, intensity, dist) => {
    const l = new THREE.PointLight('#fff4e2', intensity, dist, 2);
    l.position.set(x, y, z); l.castShadow = false;
    W.group.add(l);
  };
  lamp(lx + ox * 2, 5.6, lz + oz * 2, 42, 18);
  lamp(t.center_xz[0], floorY + 2.4, t.center_xz[1], 22, 26);
  lamp(door.x - ox * 4, floorY + 2.4, door.z - oz * 4, 14, 18);

  // the lift shaft: three walls, open toward the door. The same shaft serves both floors.
  const depth = 2.35, width = 2.55, top = floorY + 3.55;
  const back = [lx - ox * (depth / 2), lz - oz * (depth / 2)];
  const sideOf = (s) => [lx + ax * s * (width / 2), lz + az * s * (width / 2)];
  B.plain.box(back[0], 0, back[1], width, 0.14, top, along, color('#e6e2da'));
  for (const s of [-1, 1]) B.plain.box(sideOf(s)[0], 0, sideOf(s)[1], depth, 0.14, top, face, color('#e6e2da'));
  addSegment(back[0] - ax * width / 2, back[1] - az * width / 2, back[0] + ax * width / 2, back[1] + az * width / 2, 0.08, top, 'lift');
  for (const s of [-1, 1]) {
    const p = sideOf(s);
    addSegment(p[0] - ox * depth / 2, p[1] - oz * depth / 2, p[0] + ox * depth / 2, p[1] + oz * depth / 2, 0.08, top, 'lift');
  }
  // a platform that rides with you
  const platform = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.08, 1.85), new THREE.MeshStandardMaterial({ color: '#c9c3b8', roughness: 0.85 }));
  platform.position.set(lx - ox * 0.12, 0.06, lz - oz * 0.12);
  platform.rotation.y = yawOf(face);
  platform.name = 'lift platform';
  W.group.add(platform);

  // the desk between the door and the lift, and the directory beside it
  const dx = lx + ox * 3.6 + ax * 2.8, dz = lz + oz * 3.6 + az * 2.8; // beside the way from the door, not across it
  B.plain.box(dx, 0, dz, 3.4, 0.85, 1.08, along, desk);
  addBox(dx, dz, 1.7, 0.45, along, 1.08, 'desk');
  const tex = labelTexture(512, 680, (c, w, h) => {
    c.fillStyle = '#f7f6f3'; c.fillRect(0, 0, w, h);
    D.g.sign.logo_colors.forEach((col, k) => { c.fillStyle = col; c.fillRect(176 + (k % 2) * 82, 40 + Math.floor(k / 2) * 82, 74, 74); });
    c.fillStyle = '#1b1e22'; c.textAlign = 'center';
    c.font = '700 52px "Segoe UI", Arial, sans-serif'; c.fillText('Microsoft', w / 2, 268);
    c.font = '500 34px "Malgun Gothic", sans-serif'; c.fillText('한국마이크로소프트', w / 2, 322);
    c.fillStyle = '#4a4e54'; c.font = '400 32px "Segoe UI", Arial, sans-serif';
    c.fillText('Floors 11 – 16', w / 2, 430);
    c.fillText('Lift to floor 12', w / 2, 484);
    c.font = '400 30px "Malgun Gothic", sans-serif'; c.fillText('12층으로', w / 2, 548);
  });
  board(lx + ax * 1.85 + ox * 0.2, 1.85, lz + az * 1.85 + oz * 0.2, 1.35, 1.8, face, tex, { emissive: 0.4, name: 'directory' });
  const num = (n, y) => labelTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#1c2430'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f4f4f2'; c.font = '700 150px "Segoe UI", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n, w / 2, h / 2 + 8);
  });
  board(lx + ox * (depth / 2 + 0.08), 2.05, lz + oz * (depth / 2 + 0.08), 0.46, 0.46, face, num('L'), { emissive: 0.55, name: 'lift lobby' });
  board(lx + ox * (depth / 2 + 0.08), floorY + 2.05, lz + oz * (depth / 2 + 0.08), 0.46, 0.46, face, num('12'), { emissive: 0.55, name: 'lift 12' });

  // floor 12: mullions and a sill, so the view out reads as windows, and a short row of desks
  const frame = color('#d5dbe0');
  for (let k = 0; k < inset.length; k++) {
    const a = inset[k], c = inset[(k + 1) % inset.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), h = Math.atan2(c[0] - a[0], -(c[1] - a[1]));
    const n = Math.max(1, Math.round(len / 3.4));
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      B.metal.post(a[0] + (c[0] - a[0]) * s, floorY, a[1] + (c[1] - a[1]) * s, 0.05, 3.5, frame, 4);
    }
    B.metal.box((a[0] + c[0]) / 2, floorY + 0.92, (a[1] + c[1]) / 2, len, 0.08, 0.05, h, frame);
  }
  const edgeA = ring[door.edge], edgeB = ring[(door.edge + 1) % ring.length];
  for (const s of [0.16, 0.84]) {
    const x = edgeA[0] + (edgeB[0] - edgeA[0]) * s - ox * 2.1, z = edgeA[1] + (edgeB[1] - edgeA[1]) * s - oz * 2.1;
    B.plain.box(x, floorY, z, 1.7, 0.75, 0.74, along, wood);
    B.plain.box(x - ox * 0.05, floorY + 0.74, z - oz * 0.05, 0.62, 0.05, 0.4, along, dark); // a monitor, facing the glass
  }
  // invented rooms, in from the lift, so the windows toward the palace stay clear
  floorRooms(floorY, lx, lz, ox, oz, ax, az, along, face);

  Office.floorY = floorY;
  Office.ring = ring;
  Office.lift.x = lx; Office.lift.z = lz;
  Office.outward.x = ox; Office.outward.z = oz;
  Office.platform = platform;
}

// Meeting rooms and an Xbox room on floor 12. Nothing of the real office is published, so this is decoration.
function floorRooms(y, lx, lz, ox, oz, ax, az, along, face) {
  const B = W.B;
  const P = (fwd, side) => [lx + ox * fwd + ax * side, lz + oz * fwd + az * side];
  const wallH = 2.55, head = 2.05;
  const span = (fwd0, side0, fwd1, side1, bucket, col, y0, h) => {
    const len = Math.hypot((side1 - side0), (fwd1 - fwd0));
    const [x0, z0] = P(fwd0, side0), [x1, z1] = P(fwd1, side1);
    const heading = Math.abs(fwd1 - fwd0) > Math.abs(side1 - side0) ? face : along;
    B[bucket].box((x0 + x1) / 2, y0, (z0 + z1) / 2, len, 0.12, h, heading, col);
    addSegment(x0, z0, x1, z1, 0.05, y0 + h, 'room', y0);
  };
  // a run of wall with a door in the middle. The header starts above head height.
  const run = (fwd0, side0, fwd1, side1, bucket, col, gap) => {
    if (!gap) { span(fwd0, side0, fwd1, side1, bucket, col, y, wallH); return; }
    const across = Math.abs(side1 - side0) >= Math.abs(fwd1 - fwd0);
    const a0 = across ? side0 : fwd0, a1 = across ? side1 : fwd1;
    const mid = (a0 + a1) / 2, g = gap / 2, lo = Math.min(a0, a1), hi = Math.max(a0, a1);
    const piece = (u, v) => across ? span(fwd0, u, fwd1, v, bucket, col, y, wallH) : span(u, side0, v, side1, bucket, col, y, wallH);
    piece(lo, mid - g); piece(mid + g, hi);
    const [hx, hz] = across ? P(fwd0, mid) : P(mid, side0);
    B[bucket].box(hx, y + head, hz, gap, 0.12, wallH - head, across ? along : face, col);
    const [p, q] = across ? [P(fwd0, mid - g), P(fwd0, mid + g)] : [P(mid - g, side0), P(mid + g, side0)];
    addSegment(p[0], p[1], q[0], q[1], 0.05, y + wallH, 'room', y + head);
  };
  const lamp = (fwd, side, hex, intensity) => {
    const [x, z] = P(fwd, side);
    const l = new THREE.PointLight(hex, intensity, 16, 1.4);
    l.position.set(x, y + 2.35, z); l.castShadow = false;
    W.group.add(l);
    B.glow.box(x, y + 2.48, z, 1.4, 0.28, 0.04, along, color('#fff6ea'));
  };
  const sign = (fwd, side, bearing, title, sub, ink) => {
    const [x, z] = P(fwd, side);
    const tex = labelTexture(640, 200, (c, w, h) => {
      c.fillStyle = '#f6f4ef'; c.fillRect(0, 0, w, h);
      c.fillStyle = ink; c.fillRect(0, 0, 18, h);
      c.fillStyle = '#1c1e22'; c.textAlign = 'center';
      c.font = '700 72px "Segoe UI", Arial, sans-serif'; c.fillText(title, w / 2 + 8, 88);
      c.fillStyle = '#5c6168'; c.font = '400 40px "Malgun Gothic", "Segoe UI", sans-serif'; c.fillText(sub, w / 2 + 8, 148);
    });
    board(x, y + 1.72, z, 1.35, 0.42, bearing, tex, { name: title });
  };

  const wall = color('#f3f1eb'), glass = color('#d7e6ee');
  // two meeting rooms, one each side of the aisle, doors toward the lift
  for (const [side, title, sub] of [[-6.6, 'Meeting 1', '회의실 1'], [6.6, 'Meeting 2', '회의실 2']]) {
    const f0 = -10.05, f1 = -5.15, s0 = side - 3.05, s1 = side + 3.05;
    run(f0, s0, f0, s1, 'plain', wall, 0);
    run(f1, s0, f1, s1, 'lobby', glass, 1.5);
    run(f0, s0, f1, s0, 'plain', wall, 0);
    run(f0, s1, f1, s1, 'plain', wall, 0);
    const [cx, cz] = P(-7.6, side);
    B.plain.box(cx, y + 0.02, cz, 5.4, 4.2, 0.03, along, color('#d5dae3'));
    B.plain.box(cx, y, cz, 2.6, 1.15, 0.74, along, color('#8d6b45'));
    for (const f of [-0.95, 0.95]) for (const s of [-0.75, 0, 0.75]) {
      const [qx, qz] = P(-7.6 + f, side + s);
      B.plain.box(qx, y, qz, 0.42, 0.42, 0.46, along, color('#4a525c'));
      B.plain.box(qx, y + 0.46, qz, 0.42, 0.08, 0.42, along, color('#6a7380'));
    }
    const [sx, sz] = P(f0 + 0.16, side);
    B.plain.box(sx, y + 0.95, sz, 1.7, 0.06, 0.95, along, color('#121418'));
    const slide = labelTexture(640, 360, (c, w, h) => {
      c.fillStyle = '#f4f7fb'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#1b3a4b'; c.font = '700 54px "Segoe UI", Arial, sans-serif'; c.fillText('Q4', 48, 78);
      [[80, 150], [150, 210], [120, 270], [190, 330], [160, 390]].forEach(([bh, x]) => {
        c.fillStyle = '#2f6f8f'; c.fillRect(x, h - 70 - bh, 46, bh);
      });
    });
    board(sx + ox * 0.08, y + 1.45, sz + oz * 0.08, 1.5, 0.84, face, slide, { emissive: 0.35, name: 'meeting screen' });
    sign(f1 + 0.16, side, face, title, sub, '#2f6f8f');
    lamp(-7.6, side, '#fff4e4', 22);
  }

  // the Xbox room, at the inner end of the aisle
  const dark = color('#2c3138'), green = color('#107C10');
  const xf0 = -19.2, xf1 = -13.15;
  run(xf0, -5.4, xf0, 5.4, 'plain', dark, 0);
  run(xf1, -5.4, xf1, 5.4, 'plain', dark, 1.8);
  run(xf0, -5.4, xf1, -5.4, 'plain', dark, 0);
  run(xf0, 5.4, xf1, 5.4, 'plain', dark, 0);
  const [bx, bz] = P(-16.2, 0);
  B.plain.box(bx, y + 0.02, bz, 9.6, 5.2, 0.03, along, color('#3a414a'));
  const [tx, tz] = P(xf0 + 0.2, 0);
  B.plain.box(tx, y + 0.7, tz, 2.8, 0.1, 1.55, along, color('#0c0d10'));
  B.plain.box(tx, y + 0.55, tz, 3.0, 0.16, 0.08, along, green);
  const screen = labelTexture(768, 432, (c, w, h) => {
    c.fillStyle = '#0e1114'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#107C10'; c.beginPath(); c.arc(w / 2, h / 2 - 10, 78, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0e1114'; c.font = '800 92px "Segoe UI", Arial, sans-serif'; c.textAlign = 'center'; c.fillText('X', w / 2, h / 2 + 22);
    c.fillStyle = '#d7ffe0'; c.font = '600 36px "Segoe UI", Arial, sans-serif'; c.fillText('Xbox', w / 2, h - 48);
  });
  board(tx + ox * 0.12, y + 1.5, tz + oz * 0.12, 2.5, 1.4, face, screen, { emissive: 0.85, name: 'xbox screen' });
  B.plain.box(tx + ox * 0.45, y, tz + oz * 0.45, 0.7, 0.32, 0.22, along, color('#0e0e10'));
  B.plain.box(tx + ox * 0.45, y + 0.2, tz + oz * 0.45, 0.18, 0.08, 0.04, along, green);
  for (const s of [-1.7, 1.7]) {
    const [qx, qz] = P(-15.2, s);
    B.plain.box(qx, y, qz, 1.7, 0.72, 0.42, along, color('#5c656f'));
    B.plain.box(qx + ox * 0.28, y + 0.42, qz + oz * 0.28, 1.7, 0.12, 0.38, along, color('#107C10'));
  }
  for (const [s, col] of [[-3.2, '#3dce3d'], [3.2, '#1a1c1f']]) {
    const [qx, qz] = P(-17.4, s);
    B.plain.box(qx, y, qz, 0.7, 0.7, 0.38, along, color(col));
  }
  sign(xf1 + 0.16, 0, face, 'Xbox', '라운지', '#107C10');
  lamp(-16.2, 0, '#e8fff0', 36);
  lamp(-14.2, 0, '#fff6ea', 16);

  // a small sign in the aisle, so the way in from the lift is marked
  const way = labelTexture(640, 200, (c, w, h) => {
    c.fillStyle = '#f6f4ef'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1c1e22'; c.textAlign = 'center';
    c.font = '700 48px "Segoe UI", Arial, sans-serif'; c.fillText('Meeting rooms', w / 2, 78);
    c.font = '400 36px "Malgun Gothic", sans-serif'; c.fillText('회의실', w / 2, 124);
    c.fillStyle = '#107C10'; c.font = '700 40px "Segoe UI", Arial, sans-serif'; c.fillText('Xbox', w / 2, 172);
  });
  const [wx, wz] = P(-3.4, 2.6);
  board(wx, y + 1.35, wz, 1.15, 0.36, face, way, { name: 'floor 12 way' });
}

// ------------------------------------------------------------------ the palace, seen from the south
// Geunjeongjeon is mapped. Gyeonghoeru and the Blue House stand outside the mapped extract, so they are placed
// from their published coordinates and drawn by eye. Bugaksan is the ridge behind them (world.js).

function throneHall() {
  const b = D.buildings.find((q) => /근정전|Geunjeongjeon/.test(`${q.name || ''} ${q.name_en || ''}`));
  if (!b || !b.box) return;
  const B = W.B, C = D.g.neighbours.colors;
  const [cx, cz] = b.box.c, heading = b.box.bearing_deg * DEG;
  const stone = color('#d4cfc2'), timber = color(C.palace_timber), eaves = color(C.palace_eaves);
  B.stone.box(cx, 0, cz, b.box.l + 18, b.box.w + 16, 1.15, heading, stone, stone, 1 / 3.2);
  B.stone.box(cx, 1.15, cz, b.box.l + 7, b.box.w + 6, 0.95, heading, tint('#d4cfc2', 0.04, 0.85), stone, 1 / 3.2);
  const y0 = 2.1, la = b.box.l * 0.31, lb = b.box.w * 0.28, low = 4.6;
  B.plain.box(cx, y0, cz, la * 2, lb * 2, low * 0.8, heading, timber);
  B.plain.box(cx, y0 + low * 0.8, cz, la * 2 + 0.6, lb * 2 + 0.6, low * 0.2, heading, eaves);
  skirtRoof(cx, cz, la + 2.8, lb + 2.4, heading, y0 + low - 0.15, la * 0.74, lb * 0.7, y0 + low + 2.5, 0.5);
  const y1 = y0 + low + 2.5, up = 3.4;
  B.plain.box(cx, y1, cz, la * 1.48, lb * 1.4, up * 0.75, heading, timber);
  B.plain.box(cx, y1 + up * 0.75, cz, la * 1.48 + 0.4, lb * 1.4 + 0.4, up * 0.25, heading, eaves);
  hipRoof(cx, cz, la * 0.74, lb * 0.7, heading, y1 + up - 0.1, 4.4, 1.3, { ridgeColor: '#d6d1c4', lift: 0.4 });
}

// The pavilion on the pond, west of the throne hall. The outline is outside the extract (just past 520 m).
function gyeonghoeru() {
  const B = W.B, C = D.g.neighbours.colors;
  const cx = -349.9, cz = -523.5, heading = Math.PI / 2;
  const water = color('#6a9aab'), stone = color('#d4cfc2');
  B.water.poly([[cx - 58, cz - 40], [cx + 58, cz - 40], [cx + 58, cz + 40], [cx - 58, cz + 40]], 0, water, 1);
  B.stone.box(cx, 0, cz, 28, 20, 1.2, heading, stone, stone, 1 / 3.2);
  const eaves = color(C.palace_eaves);
  for (const s of [-1, 1]) for (const t of [-1, 1]) B.plain.post(cx + s * 11, 1.2, cz + t * 7.2, 0.28, 4.4, color('#6b2418'), 6);
  B.plain.box(cx, 5.5, cz, 26, 18, 0.7, heading, eaves);
  hipRoof(cx, cz, 13, 9, heading, 6.1, 3.8, 2.2, { ridgeColor: '#d6d1c4', lift: 0.45 });
}

// Cheong Wa Dae, the Blue House: the main hall with its blue roof, on the lawn at the foot of Bugaksan.
// Position is the published coordinate of the complex (37.5867 N, 126.9764 E). The building is a guess.
function blueHouse() {
  const B = W.B;
  const cx = -231.6, cz = -1326.8, heading = Math.PI / 2;
  const white = color('#f4f1ea'), blue = color('#1c6e88'), ridge = '#d7e8ef', stone = color('#e7e2d6');
  B.soft.poly([[-980, -548], [560, -548], [780, -2100], [-1600, -2100]], 0, color('#d4e6ae'), 1 / 6);
  B.kerb.poly([[cx - 48, cz + 20], [cx + 48, cz + 20], [cx + 54, cz + 78], [cx - 54, cz + 78]], 0, color('#e6e1d4'), 1 / 2.4);
  B.stone.box(cx, 0, cz, 86, 42, 0.55, heading, stone, stone, 1 / 3.2);
  const hall = (x, z, len, wid, wall, rise) => {
    B.plain.box(x, 0.55, z, len, wid, wall, heading, white);
    B.plain.box(x, 0.55 + wall - 0.35, z, len + 0.4, wid + 0.4, 0.35, heading, color('#d9e3e6'));
    hipRoof(x, z, len / 2, wid / 2, heading, 0.55 + wall, rise, 1.6, { tile: blue, ridgeColor: ridge, lift: 0.28 });
  };
  hall(cx, cz, 68, 28, 8.4, 5.4);
  hall(cx - 46, cz + 2, 22, 16, 6.2, 3.4);
  hall(cx + 46, cz + 2, 22, 16, 6.2, 3.4);
  // a lower reception hall to the south-east, grey tiles, so the compound is not one roof
  const rx = cx + 62, rz = cz + 48;
  B.plain.box(rx, 0, rz, 24, 14, 4.2, heading, color('#8a3324'));
  hipRoof(rx, rz, 12, 7, heading, 4.2, 3.2, 1.4, { ridgeColor: '#d6d1c4', lift: 0.3 });
  // the gate on the south approach
  B.plain.box(cx, 0, cz + 62, 16, 0.6, 4.2, heading, white);
  B.plain.box(cx, 4.2, cz + 62, 18, 1.3, 0.45, heading, color('#1c6e88'));
  pines([
    [cx - 62, cz - 8, 11], [cx - 78, cz + 18, 13], [cx - 54, cz + 36, 9],
    [cx + 64, cz - 10, 12], [cx + 82, cz + 16, 14], [cx + 58, cz - 28, 10],
    [cx - 20, cz - 36, 12], [cx + 8, cz - 42, 15], [cx + 34, cz - 30, 11],
    [cx - 90, cz - 24, 13], [cx + 96, cz - 6, 12], [cx - 8, cz - 48, 10],
  ]);
}

// A few pines: a trunk and three cones. spots are [x, z, height].
function pines(spots) {
  const crown = new THREE.ConeGeometry(1, 1, 6);
  crown.translate(0, 0.5, 0);
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 1, 5);
  trunk.translate(0, 0.5, 0);
  const crowns = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#2a4a30', roughness: 1 }), spots.length * 3);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: '#4a3b30', roughness: 1 }), spots.length);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  spots.forEach((t, i) => {
    const [x, z, h] = t;
    trunks.setMatrixAt(i, m.compose(p.set(x, 0, z), q, s.set(1, h * 0.42, 1)));
    [[0.5, 1, 0.34], [0.68, 0.72, 0.22], [0.84, 0.5, 0.12]].forEach(([ky, sx, sy], k) => {
      crowns.setMatrixAt(i * 3 + k, m.compose(p.set(x, h * ky, z), q, s.set(h * sx * 0.34, h * sy, h * sx * 0.34)));
    });
  });
  crowns.castShadow = trunks.castShadow = false;
  crowns.name = 'blue house pines';
  W.group.add(crowns, trunks);
}

// ------------------------------------------------------------------ Gwanghwamun
// OpenStreetMap maps the gate part by part with heights: the stone base, two timber storeys and the roofs.
// The model follows those heights; arches, colours, the curve of the eaves and the name board are design.
function gate() {
  const g = D.buildings.find((b) => b.style === 'gate');
  if (!g) return;
  const B = W.B, L = D.g.landmarks.gate, C = D.g.neighbours.colors;
  const parts = W.gateParts || [];
  const solid = parts.filter((p) => !p.min_height_m).sort((a, b) => b.area_m2 - a.area_m2);
  const base = solid[0];
  const storeys = parts.filter((p) => p.min_height_m && p.height_m - p.min_height_m >= 2.5 && p.box.fill > 0.9 && p.box.w > 5).sort((a, b) => a.min_height_m - b.min_height_m);
  const stone = color(L.base_color);
  const baseH = base ? base.height_m : L.base_h_m;
  const bx = base ? base.box : g.box;
  const heading = bx.bearing_deg * DEG, fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const [cx, cz] = bx.c, hl = bx.l / 2, hw = bx.w / 2;
  // the base and the flanks that join the palace wall
  if (base) for (const p of solid) {
    B.stone.prism(p.footprint_xz, 0, p.height_m, stone, tint(L.base_color, 0.06, 0.2), 1 / 3.2);
    if (p !== base) B.tile.prism(offsetSafe(p.footprint_xz, 0.25), p.height_m, p.height_m + 0.3, color(C.tile), color(C.tile), 1 / 2.4);
  } else B.stone.prism(g.footprint_xz, 0, baseH, stone, stone, 1 / 3.2);
  // a low parapet round the top of the base
  B.stone.box(cx + rx * (hw - 0.3), baseH, cz + rz * (hw - 0.3), bx.l, 0.5, 0.9, heading, tint(L.base_color, 0.05, 0.8), stone, 1 / 3.2);
  B.stone.box(cx - rx * (hw - 0.3), baseH, cz - rz * (hw - 0.3), bx.l, 0.5, 0.9, heading, tint(L.base_color, 0.05, 0.8), stone, 1 / 3.2);
  // three arches, on both faces
  const dark = color('#1d1815'), doorRed = color('#6e2a1e');
  const offs = [-(L.arch_w_m[0] + L.arch_w_m[1]) / 2 - 2.6, 0, (L.arch_w_m[1] + L.arch_w_m[2]) / 2 + 2.6];
  for (const side of [1, -1]) L.arch_w_m.forEach((aw, k) => {
    const ah = L.arch_h_m + (k === 1 ? 0.5 : 0);
    const face = (s, y, out) => [cx + fx * s + rx * side * (hw + out), y, cz + fz * s + rz * side * (hw + out)];
    const s0 = offs[k], rad = aw / 2, spring = ah - rad;
    const pts = [[s0 - rad, 0], [s0 - rad, spring]];
    for (let i = 1; i < 8; i++) { const a = Math.PI - (i / 8) * Math.PI; pts.push([s0 + Math.cos(a) * rad, spring + Math.sin(a) * rad]); }
    pts.push([s0 + rad, spring], [s0 + rad, 0]);
    const centre = face(s0, spring * 0.5, 0.06);
    for (let i = 0; i < pts.length - 1; i++) {
      const p = face(pts[i][0], pts[i][1], 0.06), q = face(pts[i + 1][0], pts[i + 1][1], 0.06);
      // wound so that the triangle looks away from the gate
      const nx = (p[1] - centre[1]) * (q[2] - centre[2]) - (p[2] - centre[2]) * (q[1] - centre[1]), nz = (p[0] - centre[0]) * (q[1] - centre[1]) - (p[1] - centre[1]) * (q[0] - centre[0]);
      if (nx * rx * side + nz * rz * side > 0) B.plain.tri(centre, p, q, dark); else B.plain.tri(centre, q, p, dark);
    }
    // the leaves of the door, folded back inside the arch
    for (const e of [-1, 1]) {
      const p0 = face(s0 + e * rad, 0, 0.1), p1 = face(s0 + e * (rad - 0.5), 0, 0.1);
      B.plain.box((p0[0] + p1[0]) / 2, 0, (p0[2] + p1[2]) / 2, 0.5, 0.06, spring, heading, doorRed);
    }
  });
  // the timber storeys with their roofs
  const timber = color(C.palace_timber), eaves = color(C.palace_eaves), white = color('#e7e0cf');
  const storey = (p) => {
    const y0 = p.min_height_m, y1 = p.height_m, ring = p.footprint_xz;
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], c = ring[(k + 1) % ring.length];
      B.plain.wall(a[0], a[1], c[0], c[1], y0, y0 + (y1 - y0) * 0.72, timber);
      B.plain.wall(a[0], a[1], c[0], c[1], y0 + (y1 - y0) * 0.72, y1 + 0.4, eaves);
    }
    // columns, and pale panels between them
    const n = Math.round(p.box.l / 3.6), h2 = p.box.bearing_deg * DEG, ux = Math.sin(h2), uz = -Math.cos(h2), vx = -uz, vz = ux;
    for (const side of [1, -1]) for (let i = 0; i <= n; i++) {
      const s = (i / n - 0.5) * p.box.l, t = side * (p.box.w / 2 + 0.03);
      B.plain.post(p.box.c[0] + ux * s + vx * t, y0, p.box.c[1] + uz * s + vz * t, 0.22, (y1 - y0) * 0.72, color('#6b2418'), 6);
      if (i < n) B.plain.box(p.box.c[0] + ux * (s + p.box.l / n / 2) + vx * t, y0 + 0.9, p.box.c[1] + uz * (s + p.box.l / n / 2) + vz * t, p.box.l / n - 0.9, 0.05, (y1 - y0) * 0.72 - 1.3, h2, white);
    }
  };
  const lower = storeys[0], upper = storeys[1];
  const top = Math.max(...parts.map((p) => p.height_m), g.height_m - 0.5);
  if (lower && upper) {
    storey(lower); storey(upper);
    // the roofs reach as far as the mapped roof parts do: beyond the base on every side
    const roofs = parts.filter((p) => p.min_height_m >= upper.height_m - 0.5);
    const ea = roofs.length ? Math.max(...roofs.map((p) => p.box.l)) / 2 : hl + 0.2, eb = Math.max(hw + 1, g.box.w / 2);
    // the lower roof: from the eaves up to the foot of the upper storey
    skirtRoof(cx, cz, ea, eb, heading, lower.height_m - 0.5, upper.box.l / 2, upper.box.w / 2, upper.min_height_m + 0.35, 0.55);
    // the upper roof: hipped, with its ridge at the mapped height
    const y0 = roofs.length ? Math.min(...roofs.map((p) => p.min_height_m)) : upper.height_m;
    hipRoof(cx, cz, ea, eb, heading, y0 - 0.3, top - y0 - 0.1, 0, { ridgeColor: '#d6d1c4', lift: 0.7 });
    // the name board under the upper eaves, on the south face
    const south = rz > 0 ? 1 : -1;
    const tex = labelTexture(512, 192, (c, w, h) => {
      c.fillStyle = '#17130f'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#8a6a2a'; c.lineWidth = 14; c.strokeRect(7, 7, w - 14, h - 14);
      c.fillStyle = '#d9b24a'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '700 120px "Batang", "Noto Serif CJK KR", "Malgun Gothic", serif';
      c.fillText('門化光', w / 2, h / 2 + 6); // read from right to left, as on the gate
    });
    const by = upper.min_height_m + (upper.height_m - upper.min_height_m) * 0.5;
    board(cx + rx * south * (upper.box.w / 2 + 0.45), by, cz + rz * south * (upper.box.w / 2 + 0.45), 3.4, 1.28, Math.atan2(rx * south, -rz * south), tex, { name: 'gate name board' });
  } else {
    // no parts in the data: one storey and one roof from the design's proportions
    B.plain.box(cx, baseH, cz, bx.l * 0.8, bx.w * 0.62, L.tier_h_m[0], heading, timber);
    hipRoof(cx, cz, hl, hw, heading, baseH + L.tier_h_m[0], g.height_m - baseH - L.tier_h_m[0], 1.3, { ridgeColor: '#d6d1c4' });
  }

  // The Woldae, the terrace before the gate: the two mapped railings mark its sides.
  const rails = W.woldaeRails || [];
  if (rails.length === 2) {
    const [r1, r2] = rails.map((w) => w.xz.slice().sort((p, q) => p[1] - q[1])); // each from north to south
    const ringW = [r1[0], r1[r1.length - 1], r2[r2.length - 1], r2[0]];
    B.areas.poly(ringW, 0, color('#d6d0c2'), 1 / 2.4);
    const mid = (a, b2) => [(a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2];
    B.paths.ribbon([mid(r1[0], r2[0]), mid(r1[r1.length - 1], r2[r2.length - 1])], 6.6, 0, color('#c2bcae'), { uvScale: 1 / 2.4 }); // the king's way down the middle
    for (const w of rails) for (let k = 0; k < w.xz.length - 1; k++) {
      const a = w.xz[k], c = w.xz[k + 1], len = Math.hypot(c[0] - a[0], c[1] - a[1]), hh = Math.atan2(c[0] - a[0], -(c[1] - a[1]));
      B.stone.box((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2, len, 0.3, 0.75, hh, stone, stone, 1 / 3.2);
      for (let s = 0; s <= len; s += 2.6) B.stone.post(a[0] + ((c[0] - a[0]) * s) / len, 0, a[1] + ((c[1] - a[1]) * s) / len, 0.2, 1.15, tint(L.base_color, 0.05, 0.2), 4);
    }
  }
}
// growing a thin or hooked outline from its centroid can fold it; such outlines are left as they are
function offsetSafe(ring, d) { return ring.length <= 4 ? offsetRing(ensureClockwise(ring), d) : ring; }
function ensureClockwise(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) { const p = ring[i], q = ring[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return a > 0 ? ring : ring.slice().reverse();
}

// ------------------------------------------------------------------ Dongsipjagak
function pavilion() {
  const p = D.buildings.find((b) => b.style === 'pavilion');
  if (!p) return;
  const B = W.B, L = D.g.landmarks.pavilion, C = D.g.neighbours.colors;
  const stone = color(L.base_color);
  const heading = p.box.bearing_deg * DEG, [cx, cz] = p.box.c, hl = p.box.l / 2, hw = p.box.w / 2;
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  B.stone.prism(p.footprint_xz, 0, L.base_h_m, stone, tint(L.base_color, 0.06, 0.2), 1 / 3.2);
  // the battlement round the top of the base
  for (const [s, t, len, turn] of [[0, hw - 0.25, p.box.l, 0], [0, -(hw - 0.25), p.box.l, 0], [hl - 0.25, 0, p.box.w, 1], [-(hl - 0.25), 0, p.box.w, 1]]) {
    B.stone.box(cx + fx * s + rx * t, L.base_h_m, cz + fz * s + rz * t, len, 0.5, 1.0, heading + turn * Math.PI / 2, tint(L.base_color, 0.05, 0.75), stone, 1 / 3.2);
  }
  const y0 = L.base_h_m, wallH = 2.7, k = 0.56;
  B.plain.box(cx, y0, cz, p.box.l * k, p.box.w * k, wallH * 0.75, heading, color(C.palace_timber));
  B.plain.box(cx, y0 + wallH * 0.75, cz, p.box.l * k + 0.1, p.box.w * k + 0.1, wallH * 0.25 + 0.3, heading, color(C.palace_eaves));
  for (const a of [-1, 1]) for (const b of [-1, 1]) B.plain.post(cx + fx * hl * k * a + rx * hw * k * b, y0, cz + fz * hl * k * a + rz * hw * k * b, 0.2, wallH, color('#6b2418'), 6);
  hipRoof(cx, cz, hl * k, hw * k, heading, y0 + wallH, p.height_m - y0 - wallH - 0.5, 1.7, { pyramid: true, lift: 0.45 });
  B.plain.post(cx, p.height_m - 0.7, cz, 0.28, 0.7, color('#d6d1c4'), 6, 0.1); // the finial
}

// ------------------------------------------------------------------ monuments
function monuments() {
  const B = W.B, S = D.g.landmarks.statue;
  const plinthCol = color(S.plinth_color);
  for (const p of D.points) {
    if (p.kind !== 'statue' || p.footprint_m2) continue;
    const name = `${p.name || ''} ${p.name_en || ''}`;
    const near = Math.abs(p.x) < D.half + 30 && Math.abs(p.z) < D.half + 30;
    if (/세종대왕|King Sejong/.test(name)) {
      // the king, seated, gilt, on a tall plinth, looking south down the square
      B.stone.box(p.x, 0, p.z, 5.2, 5.2, 4.2, 0, plinthCol, plinthCol, 1 / 3.2);
      B.stone.box(p.x, 0, p.z, 7, 7, 0.5, 0, tint(S.plinth_color, 0.05, 0.2), plinthCol, 1 / 3.2);
      seated(B.metal, p.x, 4.2, p.z, Math.PI, 3.4, color(S.gold_color));
      if (near) addBox(p.x, p.z, 3.5, 3.5, 0, 4.2, 'plinth');
    } else if (/해태|HaeTae/i.test(name)) {
      // a stone guardian on its pedestal, facing down the street
      B.stone.box(p.x, 0, p.z, 3.2, 2, 1.5, Math.PI, plinthCol, plinthCol, 1 / 3.2);
      const st = color(S.stone_color);
      B.plain.box(p.x, 1.5, p.z - 0.15, 2.1, 1.15, 1.15, Math.PI, st);          // the body
      B.plain.box(p.x, 2.3, p.z + 0.75, 0.95, 0.95, 0.95, Math.PI, tint(S.stone_color, 0.06, 0.8)); // the head, raised
      B.plain.box(p.x, 2.65, p.z - 0.2, 1.5, 0.5, 0.35, Math.PI, tint(S.stone_color, 0.06, 0.3));  // the mane down its back
      for (const s of [-0.38, 0.38]) B.plain.box(p.x + s, 1.5, p.z + 0.95, 0.5, 0.34, 0.8, Math.PI, st); // forelegs
      if (near) addBox(p.x, p.z, 1.6, 1, Math.PI, 1.5, 'plinth');
    } else if (p.what === 'statue') {
      const tall = /이순신|Yi Sun/.test(name);
      const ph = tall ? 10.5 : 1.3, k = tall ? 3.4 : 1;
      B.stone.box(p.x, 0, p.z, 1.5 * k * (tall ? 0.8 : 1), 1.5 * k * (tall ? 0.8 : 1), ph, 0, plinthCol, plinthCol, 1 / 3.2);
      standing(B.metal, p.x, ph, p.z, Math.PI, k, color(S.bronze_color));
      if (near) addBox(p.x, p.z, 0.75 * k, 0.75 * k, 0, ph, 'plinth');
    } else if (p.what === 'monument' || p.what === 'memorial') {
      B.stone.box(p.x, 0, p.z, 1.5, 1.1, 0.45, 0, plinthCol, plinthCol, 1 / 3.2);
      B.stone.box(p.x, 0.45, p.z, 0.95, 0.4, 2.1, 0, tint(S.stone_color, 0.06, 0.6), plinthCol, 1 / 3.2);
      B.plain.box(p.x, 2.55, p.z, 1.15, 0.6, 0.3, 0, color('#5b5e60'));
      if (near) addBox(p.x, p.z, 0.75, 0.55, 0, 2.5, 'plinth');
    } else if (p.what === 'artwork' || p.what === 'sculpture') {
      B.stone.box(p.x, 0, p.z, 1.3, 1.3, 0.4, 0, plinthCol, plinthCol, 1 / 3.2);
      B.metal.post(p.x, 0.4, p.z, 0.42, 2.4, color(S.bronze_color), 5, 0.12);
      B.metal.box(p.x, 2.2, p.z, 1.5, 0.16, 0.9, 0.6, color('#a8763e'));
      if (near) addCircle(p.x, p.z, 0.7, 0.4, 'plinth');
    }
  }
}
// A standing figure of plain blocks, k times life size, its feet at y, looking along `heading`.
function standing(b, x, y, z, heading, k, col) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  for (const s of [-0.13, 0.13]) b.box(x + rx * s * k, y, z + rz * s * k, 0.2 * k, 0.2 * k, 0.85 * k, heading, col);
  b.box(x, y + 0.85 * k, z, 0.28 * k, 0.5 * k, 0.65 * k, heading, col);
  for (const s of [-0.32, 0.32]) b.box(x + rx * s * k, y + 0.82 * k, z + rz * s * k, 0.16 * k, 0.14 * k, 0.66 * k, heading, col);
  b.post(x, y + 1.52 * k, z, 0.12 * k, 0.26 * k, col, 8);
  b.box(x + fx * 0.02, y, z + fz * 0.02, 0.5 * k, 0.6 * k, 0.05 * k, heading, col);
}
// A seated figure of plain blocks, about k metres across the knees.
function seated(b, x, y, z, heading, k, col) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  b.box(x - fx * 0.25 * k, y, z - fz * 0.25 * k, 0.7 * k, 1.05 * k, 0.55 * k, heading, col);                        // the throne
  b.box(x - fx * 0.52 * k, y + 0.55 * k, z - fz * 0.52 * k, 0.16 * k, 1.05 * k, 0.95 * k, heading, col);              // its back
  b.box(x + fx * 0.12 * k, y + 0.55 * k, z + fz * 0.12 * k, 0.75 * k, 0.9 * k, 0.26 * k, heading, col);              // the lap
  for (const s of [-0.24, 0.24]) b.box(x + fx * 0.42 * k + rx * s * k, y, z + fz * 0.42 * k + rz * s * k, 0.24 * k, 0.26 * k, 0.6 * k, heading, col); // shins
  b.box(x - fx * 0.14 * k, y + 0.8 * k, z - fz * 0.14 * k, 0.36 * k, 0.72 * k, 0.72 * k, heading, col);              // the body
  b.post(x - fx * 0.12 * k, y + 1.52 * k, z - fz * 0.12 * k, 0.17 * k, 0.34 * k, col, 8);                              // the head
  b.box(x - fx * 0.12 * k, y + 1.84 * k, z - fz * 0.12 * k, 0.3 * k, 0.5 * k, 0.07 * k, heading, col);               // the crown's wings
  b.box(x + fx * 0.14 * k - rx * 0.44 * k, y + 0.82 * k, z + fz * 0.14 * k - rz * 0.44 * k, 0.5 * k, 0.15 * k, 0.15 * k, heading, col); // one arm on the knee, with the book
  b.box(x + fx * 0.2 * k + rx * 0.44 * k, y + 1.05 * k, z + fz * 0.2 * k + rz * 0.44 * k, 0.62 * k, 0.15 * k, 0.15 * k, heading, col);  // the other raised
}

// ------------------------------------------------------------------ the Microsoft sign (invented)
function sign() {
  const S = D.g.sign;
  if (!S.enabled) return;
  const B = W.B;
  const front = S.front_bearing_deg * DEG;            // the way the sign looks
  const along = front + Math.PI / 2;                  // the way its length runs
  const fx = Math.sin(front), fz = -Math.cos(front), ax = Math.sin(along), az = -Math.cos(along);
  const { width_m: w, depth_m: dp, height_m: h } = S.plinth;
  B.plain.box(S.at.x, 0, S.at.z, w, dp, h, along, color(S.plinth.color));
  B.plain.box(S.at.x, 0, S.at.z, w + 0.3, dp + 0.3, 0.1, along, color('#bdb9b1'));
  addBox(S.at.x, S.at.z, w / 2, dp / 2, along, h, 'sign');
  // The four squares stand on the plinth. Seen from the front, `along` points to the viewer's left.
  const t = S.logo_m, gap = t * 0.09, c0 = w / 2 - t - gap / 2 - 0.25;
  const cols = S.logo_colors; // red, green, blue, yellow: top left, top right, bottom left, bottom right
  [[1, 1, 0], [-1, 1, 1], [1, 0, 2], [-1, 0, 3]].forEach(([side, row, k]) => {
    const s = c0 + side * (t + gap) / 2;
    B.plain.box(S.at.x + ax * s, h + 0.08 + row * (t + gap), S.at.z + az * s, t, 0.2, t, along, color(cols[k]));
  });
  B.metal.box(S.at.x + ax * c0, h, S.at.z + az * c0, 2 * t + gap + 0.1, 0.28, 0.08, along, color('#8d9094'));
  // the lettering runs along the front of the plinth, under the squares
  const lw = w - 0.4, lh = h - 0.08;
  const tex = labelTexture(1024, Math.round((1024 * lh) / lw), (c, cw, ch) => {
    c.fillStyle = S.plinth.color; c.fillRect(0, 0, cw, ch);
    c.fillStyle = '#5e5e5e'; c.textBaseline = 'alphabetic';
    const face = '"Segoe UI", "Segoe UI Variable", "Helvetica Neue", Arial, sans-serif';
    let size = Math.round(ch * 0.58);
    c.font = `600 ${size}px ${face}`;
    const max = cw - 88;
    while (size > 24 && c.measureText(S.text).width > max) { size -= 2; c.font = `600 ${size}px ${face}`; }
    c.fillText(S.text, 44, ch * 0.58);
    c.fillStyle = '#7a7a7a';
    c.font = `500 ${Math.round(ch * 0.2)}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
    c.fillText(S.text_ko, 50, ch * 0.9);
  });
  board(S.at.x + fx * (dp / 2 + 0.012), h / 2, S.at.z + fz * (dp / 2 + 0.012), lw, lh, front, tex, { name: 'Microsoft sign' });
}

// ------------------------------------------------------------------ the K-Culture Screen
function videoWall() {
  const v = D.points.find((p) => p.kind === 'video_wall');
  if (!v) return;
  const B = W.B;
  // it is mapped as a point; it is drawn as a large screen looking west, towards Sejong-daero
  const bearing = 270 * DEG, along = bearing + Math.PI / 2;
  const w = 16, h = 8, y = 9;
  B.plain.box(v.x, y, v.z, w + 0.6, 0.7, h + 0.6, along, color('#15171a'));
  for (const s of [-w * 0.3, w * 0.3]) { B.metal.post(v.x + Math.sin(along) * s, 0, v.z - Math.cos(along) * s, 0.35, y, color('#6c7075'), 8); addCircle(v.x + Math.sin(along) * s, v.z - Math.cos(along) * s, 0.4, y, 'pole'); }
  const tex = labelTexture(512, 256, (c, cw, ch) => {
    const g = c.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, '#12305e'); g.addColorStop(0.5, '#8a2f6b'); g.addColorStop(1, '#e0762f');
    c.fillStyle = g; c.fillRect(0, 0, cw, ch);
    for (let k = 0; k < 5; k++) { c.fillStyle = ['#d43d2a', '#f2c230', '#2f7fd0', '#f4f1ea', '#1d1d1d'][k]; c.globalAlpha = 0.85; c.fillRect(0, ch * (0.68 + k * 0.064), cw, ch * 0.064); }
    c.globalAlpha = 1; c.fillStyle = '#ffffff'; c.textAlign = 'center';
    c.font = '700 64px "Segoe UI", Arial, sans-serif'; c.fillText(v.name_en || 'Screen', cw / 2, 110);
    c.font = '500 30px "Malgun Gothic", sans-serif'; c.fillText('광화문 · Gwanghwamun', cw / 2, 156);
  });
  board(v.x + Math.sin(bearing) * 0.37, y + h / 2 + 0.3, v.z - Math.cos(bearing) * 0.37, w, h, bearing, tex, { emissive: 0.85, name: 'video wall' });
}
