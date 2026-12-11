// What stops the walker, the cars, the ball and the camera: the outlines of buildings and walls, as line
// segments with a thickness, and round things (trunks, plinths, posts) as points with a radius. All are kept
// in a grid of square cells so that a query looks at a handful of segments, not thousands.

const CELL = 10;
const cells = new Map();
const segs = []; // { ax, az, bx, bz, pad, h, kind }
const key = (cx, cz) => cx * 4096 + cz;

// `base` is where the obstacle starts. The door lintel uses it: solid above the opening, walkable through below.
export function addSegment(ax, az, bx, bz, pad = 0, h = 100, kind = 'wall', base = 0) {
  const s = { ax, az, bx, bz, pad, h, base, kind, stamp: 0 };
  const id = segs.push(s) - 1;
  const x0 = Math.floor((Math.min(ax, bx) - pad - 1) / CELL), x1 = Math.floor((Math.max(ax, bx) + pad + 1) / CELL);
  const z0 = Math.floor((Math.min(az, bz) - pad - 1) / CELL), z1 = Math.floor((Math.max(az, bz) + pad + 1) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const k = key(cx, cz);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(id);
  }
  return s;
}
export const addCircle = (x, z, r, h = 100, kind = 'post') => addSegment(x, z, x, z, r, h, kind);
export function addRing(ring, pad = 0, h = 100, kind = 'wall') {
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; addSegment(a[0], a[1], b[0], b[1], pad, h, kind); }
}
export function addLine(line, pad = 0, h = 100, kind = 'wall') {
  for (let i = 0; i < line.length - 1; i++) addSegment(line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], pad, h, kind);
}
// A box given by its centre, half sizes and heading (the way its length points).
export function addBox(cx, cz, halfL, halfW, heading, h = 100, kind = 'box') {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [cx + fx * halfL * a + rx * halfW * b, cz + fz * halfL * a + rz * halfW * b]);
  addRing(c, 0, h, kind);
}

let stamp = 0;
const found = [];
function near(x, z, r) {
  found.length = 0;
  stamp++;
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL), z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const list = cells.get(key(cx, cz));
    if (!list) continue;
    for (const id of list) { const s = segs[id]; if (s.stamp !== stamp) { s.stamp = stamp; found.push(s); } }
  }
  return found;
}

// Pushes a circle out of whatever it overlaps. `out` gets the new x, z and whether anything was touched
// (hit) with the direction of the last push (nx, nz). `above` is the height of the circle's underside:
// things lower than that (a kerb, a low block when jumping) are stepped over.
export function pushOut(x, z, r, out, above = 0) {
  out.hit = false; out.nx = 0; out.nz = 0;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const s of near(x, z, r + 0.5)) {
      if (s.h <= above) continue;
      if (s.base > above + 1.75) continue; // it starts above head height: the opening under a lintel
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const px = s.ax + dx * t, pz = s.az + dz * t;
      let ox = x - px, oz = z - pz;
      const need = r + s.pad;
      let d2 = ox * ox + oz * oz;
      if (d2 >= need * need) continue;
      let d = Math.sqrt(d2);
      if (d < 1e-6) { // exactly on the line: leave along its normal
        const l = Math.sqrt(l2) || 1; ox = -dz / l; oz = dx / l; d = 1e-6;
      } else { ox /= d; oz /= d; }
      x = px + ox * need; z = pz + oz * need;
      out.hit = true; out.nx = ox; out.nz = oz; out.kind = s.kind;
      moved = true;
    }
    if (!moved) break;
  }
  out.x = x; out.z = z;
  return out;
}

// The first thing a line from a to b meets, as a fraction 0..1 of the way (1 when it is clear). Only things
// at least `minH` tall count: the camera looks over hedges and plinths.
export function firstHit(ax, az, bx, bz, minH = 0, slack = 0.15) {
  let best = 1;
  const mx = (ax + bx) / 2, mz = (az + bz) / 2, reach = Math.hypot(bx - ax, bz - az) / 2 + 1;
  const dx = bx - ax, dz = bz - az;
  for (const s of near(mx, mz, reach)) {
    if (s.h < minH) continue;
    if (s.base > minH + 0.2) continue; // the ray is about minH high, so a wall that starts above it does not stop it
    const ex = s.bx - s.ax, ez = s.bz - s.az;
    const pad = s.pad + slack;
    if (ex * ex + ez * ez < 1e-9) { // a round thing: ray against a circle
      const fx = ax - s.ax, fz = az - s.az;
      const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - pad * pad;
      const disc = b * b - 4 * a * c;
      if (disc < 0 || a < 1e-9) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t >= 0 && t < best) best = t;
      continue;
    }
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((s.ax - ax) * ez - (s.az - az) * ex) / den;
    const u = ((s.ax - ax) * dz - (s.az - az) * dx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      const back = pad / Math.max(Math.hypot(dx, dz), 1e-6); // stop a little short of the wall
      if (t - back < best) best = Math.max(0, t - back);
    }
  }
  return best;
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export const segmentCount = () => segs.length;
