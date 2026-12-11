// Plane geometry on [x, z] pairs, shared by the data tools. Metres; x east, z south.

export const r2 = (v) => Math.round(v * 100) / 100;

// Signed area: positive when the ring runs clockwise seen from above (x east, z south).
export function signedArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % n];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

export function centroid(ring) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % n];
    const k = x1 * z2 - x2 * z1;
    a += k; cx += (x1 + x2) * k; cz += (z1 + z2) * k;
  }
  if (Math.abs(a) < 1e-9) {
    const n = ring.length || 1;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function perimeter(ring, closed = true) {
  let d = 0;
  for (let i = 0, n = ring.length; i < (closed ? n : n - 1); i++) {
    const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % n];
    d += Math.hypot(x2 - x1, z2 - z1);
  }
  return d;
}

// Drops the repeated closing point, repeated points and corners that lie within tol of the line through their neighbours.
export function cleanRing(ring, tol = 0.08) {
  let pts = ring.slice();
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01) pts.pop();
  pts = pts.filter((p, i) => { const q = pts[(i + pts.length - 1) % pts.length]; return i === 0 || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.02; });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const off = len < 1e-6 ? 0 : Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / len;
      const between = (b[0] - a[0]) * (c[0] - a[0]) + (b[1] - a[1]) * (c[1] - a[1]) >= 0 && (b[0] - c[0]) * (a[0] - c[0]) + (b[1] - c[1]) * (a[1] - c[1]) >= 0;
      if (off < tol && between) { pts.splice(i, 1); i--; changed = true; }
    }
  }
  return pts;
}

// Open line: drops repeated points and near-collinear ones.
export function cleanLine(line, tol = 0.05) {
  const pts = line.filter((p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 0.02);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const off = len < 1e-6 ? 0 : Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / len;
    if (off < tol) { pts.splice(i, 1); i--; }
  }
  return pts;
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// The smallest rectangle round a ring, by trying the direction of every edge of its convex hull.
export function orientedBox(ring) {
  const hull = convexHull(ring);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of hull) {
      const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) return null;
  let { ux, uz, minU, maxU, minV, maxV } = best;
  let length = maxU - minU, width = maxV - minV;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
  if (width > length) { [length, width] = [width, length]; [ux, uz] = [-uz, ux]; }
  // bearing of the long axis, clockwise from north, folded into 0..180
  let bearing = (Math.atan2(ux, -uz) * 180) / Math.PI;
  bearing = ((bearing % 180) + 180) % 180;
  return { center_xz: [r2(cx), r2(cz)], length_m: r2(length), width_m: r2(width), long_axis_bearing_deg: +bearing.toFixed(1), fill: +(Math.abs(signedArea(ring)) / Math.max(best.area, 1e-6)).toFixed(3) };
}

export function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (const p of pts.slice().reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// Joins ways that share end points into closed rings (for multipolygon relations).
export function stitchRings(lines) {
  const rings = [];
  const rest = lines.map((l) => l.slice()).filter((l) => l.length > 1);
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  while (rest.length) {
    let cur = rest.shift();
    let grew = true;
    while (!same(cur[0], cur[cur.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < rest.length; i++) {
        const l = rest[i], end = cur[cur.length - 1];
        if (same(l[0], end)) { cur = cur.concat(l.slice(1)); rest.splice(i, 1); grew = true; break; }
        if (same(l[l.length - 1], end)) { cur = cur.concat(l.slice(0, -1).reverse()); rest.splice(i, 1); grew = true; break; }
      }
    }
    if (cur.length >= 4 && same(cur[0], cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}

export function lineLength(line) { return perimeter(line, false); }

// Points every `step` metres along an open line, starting `start` metres in.
export function sampleLine(line, step, start = step / 2) {
  const out = [];
  let need = start;
  for (let i = 0; i < line.length - 1; i++) {
    const [x1, z1] = line[i], [x2, z2] = line[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    while (need <= len) {
      const t = len < 1e-9 ? 0 : need / len;
      out.push([r2(x1 + (x2 - x1) * t), r2(z1 + (z2 - z1) * t)]);
      need += step;
    }
    need -= len;
  }
  return out;
}

export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function distToLine(px, pz, line, closed = false) {
  let d = Infinity;
  const n = line.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = line[i], b = line[(i + 1) % n];
    d = Math.min(d, distToSegment(px, pz, a[0], a[1], b[0], b[1]));
  }
  return d;
}
