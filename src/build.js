// Geometry and texture helpers. The level is thousands of small pieces (walls, roofs, road ribbons); each
// Builder gathers the pieces that share a material into one mesh, so the whole city is a few dozen draw calls.
import * as THREE from '../vendor/three.module.js';
import { rng } from './core.js';

export class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; this.count = 0; }

  vert(x, y, z, nx, ny, nz, u, v, col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.c.push(col.r, col.g, col.b);
    return this.count++;
  }

  // A flat quad a-b-c-d (counter-clockwise seen from its front). uv: [u0, v0, u1, v1] spread over a..c.
  quad(a, b, c, d, col, uv = [0, 0, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1], col);
    this.vert(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[1], col);
    this.vert(c[0], c[1], c[2], nx, ny, nz, uv[2], uv[3], col);
    this.vert(d[0], d[1], d[2], nx, ny, nz, uv[0], uv[3], col);
    this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }

  tri(a, b, c, col, uva = [0, 0], uvb = [1, 0], uvc = [0.5, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, uva[0], uva[1], col);
    this.vert(b[0], b[1], b[2], nx, ny, nz, uvb[0], uvb[1], col);
    this.vert(c[0], c[1], c[2], nx, ny, nz, uvc[0], uvc[1], col);
    this.i.push(i0, i0 + 1, i0 + 2);
  }

  // A wall from (ax, az) to (bx, bz) between y0 and y1 whose front is on the right of a -> b seen from above
  // with north up: the outside of an outline that runs clockwise.
  wall(ax, az, bx, bz, y0, y1, col, u0 = 0, u1 = 1, v0 = 0, v1 = 1) {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;
    const i0 = this.vert(ax, y0, az, nx, 0, nz, u0, v0, col);
    this.vert(ax, y1, az, nx, 0, nz, u0, v1, col);
    this.vert(bx, y1, bz, nx, 0, nz, u1, v1, col);
    this.vert(bx, y0, bz, nx, 0, nz, u1, v0, col);
    this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }

  // A level polygon at height y, facing up (or down). ring: [[x, z], ...]. uvScale: texture repeats per metre.
  poly(ring, y, col, uvScale = 1, up = true) {
    if (ring.length < 3) return;
    const contour = ring.map((q) => new THREE.Vector2(q[0], q[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const i0 = this.count;
    for (const q of ring) this.vert(q[0], y, q[1], 0, up ? 1 : -1, 0, q[0] * uvScale, q[1] * uvScale, col);
    for (const f of faces) {
      const a = ring[f[0]], b = ring[f[1]], c = ring[f[2]];
      // the triangle faces up when it runs counter-clockwise seen from above, which in (x, z) is a negative cross product
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if ((cross < 0) === up) this.i.push(i0 + f[0], i0 + f[1], i0 + f[2]); else this.i.push(i0 + f[0], i0 + f[2], i0 + f[1]);
    }
  }

  // A box: centre of its base (cx, y0, cz), size along its heading (len), across (wid) and up (hgt).
  // With uvScale (texture repeats per metre) the sides carry a texture at its true size.
  box(cx, y0, cz, len, wid, hgt, heading, col, top = col, uvScale = 0) {
    const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
    const hl = len / 2, hw = wid / 2;
    const corner = (a, b) => [cx + fx * hl * a + rx * hw * b, cz + fz * hl * a + rz * hw * b];
    const ring = [corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)]; // clockwise from above
    for (let k = 0; k < 4; k++) {
      const a = ring[k], b = ring[(k + 1) % 4];
      if (uvScale) this.wall(a[0], a[1], b[0], b[1], y0, y0 + hgt, col, 0, (k % 2 ? len : wid) * uvScale, y0 * uvScale, (y0 + hgt) * uvScale);
      else this.wall(a[0], a[1], b[0], b[1], y0, y0 + hgt, col);
    }
    this.quad([ring[0][0], y0 + hgt, ring[0][1]], [ring[3][0], y0 + hgt, ring[3][1]], [ring[2][0], y0 + hgt, ring[2][1]], [ring[1][0], y0 + hgt, ring[1][1]], top);
  }

  // A prism on a ring between y0 and y1, with a lid. The ring may run either way.
  prism(ring, y0, y1, col, top = col, uvScale = 0.25) {
    const cw = signedArea(ring) > 0 ? ring : ring.slice().reverse();
    for (let k = 0; k < cw.length; k++) { const a = cw[k], b = cw[(k + 1) % cw.length]; this.wall(a[0], a[1], b[0], b[1], y0, y1, col, 0, Math.hypot(b[0] - a[0], b[1] - a[1]) * uvScale, y0 * uvScale, y1 * uvScale); }
    this.poly(cw, y1, top, uvScale, true);
  }

  // A vertical post with n sides.
  post(cx, y0, cz, r, hgt, col, n = 6, rTop = r) {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      // clockwise from above (north up) so that the faces look out
      const p0 = [cx + Math.sin(a0) * r, cz - Math.cos(a0) * r], p1 = [cx + Math.sin(a1) * r, cz - Math.cos(a1) * r];
      const q0 = [cx + Math.sin(a0) * rTop, cz - Math.cos(a0) * rTop], q1 = [cx + Math.sin(a1) * rTop, cz - Math.cos(a1) * rTop];
      this.quad([p0[0], y0, p0[1]], [q0[0], y0 + hgt, q0[1]], [q1[0], y0 + hgt, q1[1]], [p1[0], y0, p1[1]], col);
      this.tri([cx, y0 + hgt, cz], [q1[0], y0 + hgt, q1[1]], [q0[0], y0 + hgt, q0[1]], col);
    }
  }

  // A flat ribbon along a line, on the ground at height y. Mitred corners, with round patches at the bends and
  // (when caps is set) at the ends, so that streets meet without gaps. uv follows the world, so textures do not stretch.
  ribbon(line, width, y, col, { uvScale = 0.25, caps = false, offset = 0 } = {}) {
    const n = line.length;
    if (n < 2) return;
    const hw = width / 2;
    const L = [], Rr = [];
    for (let k = 0; k < n; k++) {
      const p = line[k], a = line[Math.max(0, k - 1)], b = line[Math.min(n - 1, k + 1)];
      let d0x = p[0] - a[0], d0z = p[1] - a[1], d1x = b[0] - p[0], d1z = b[1] - p[1];
      let l0 = Math.hypot(d0x, d0z), l1 = Math.hypot(d1x, d1z);
      if (l0 < 1e-6) { d0x = d1x; d0z = d1z; l0 = l1; }
      if (l1 < 1e-6) { d1x = d0x; d1z = d0z; l1 = l0; }
      if (l0 < 1e-6) { L.push(p); Rr.push(p); continue; }
      d0x /= l0; d0z /= l0; d1x /= l1; d1z /= l1;
      // normals to the right of each segment; the mitre is their mean, stretched (but no more than 2.2 times)
      let mx = d0z + d1z, mz = -(d0x + d1x);
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-4) { mx = d0z; mz = -d0x; } else { mx /= ml; mz /= ml; }
      const cos = mx * d0z + mz * -d0x;
      const k2 = Math.min(2.2, 1 / Math.max(cos, 0.2));
      const cxp = p[0] + mx * offset * k2, czp = p[1] + mz * offset * k2;
      Rr.push([cxp + mx * hw * k2, czp + mz * hw * k2]);
      L.push([cxp - mx * hw * k2, czp - mz * hw * k2]);
      const bend = Math.abs(d0x * d1z - d0z * d1x);
      if (offset === 0 && ((k > 0 && k < n - 1 && bend > 0.2) || (caps && (k === 0 || k === n - 1)))) this.disc(p[0], p[1], hw, y, col, uvScale, 12);
    }
    for (let k = 0; k < n - 1; k++) {
      const i0 = this.count;
      for (const q of [L[k], Rr[k], Rr[k + 1], L[k + 1]]) this.vert(q[0], y, q[1], 0, 1, 0, q[0] * uvScale, q[1] * uvScale, col);
      // L -> R -> R' -> L' is clockwise seen from above; the front must face up
      this.i.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    }
  }

  disc(cx, cz, r, y, col, uvScale = 0.25, n = 12) {
    const i0 = this.vert(cx, y, cz, 0, 1, 0, cx * uvScale, cz * uvScale, col);
    for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2; const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; this.vert(x, y, z, 0, 1, 0, x * uvScale, z * uvScale, col); }
    for (let k = 0; k < n; k++) this.i.push(i0, i0 + 2 + k, i0 + 1 + k);
  }

  // Bars across a line: every `step` metres a bar `dash` long and `width` wide (a dashed lane line when the bar
  // is long and thin; a zebra crossing when it is short and wide).
  dashes(line, width, dash, gap, y, col, { trim = 0, offset = 0 } = {}) {
    let total = 0;
    for (let k = 0; k < line.length - 1; k++) total += Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
    if (total <= 2 * trim + dash * 0.5) return;
    let s = trim, seg = 0, segStart = 0;
    const step = dash + gap;
    while (s + dash <= total - trim + 1e-6) {
      const mid = s + dash / 2;
      while (seg < line.length - 2 && segStart + Math.hypot(line[seg + 1][0] - line[seg][0], line[seg + 1][1] - line[seg][1]) < mid) { segStart += Math.hypot(line[seg + 1][0] - line[seg][0], line[seg + 1][1] - line[seg][1]); seg++; }
      const a = line[seg], b = line[seg + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
      const t = mid - segStart;
      const cx = a[0] + dx * t + dz * offset, cz = a[1] + dz * t - dx * offset;
      const hx = dx * dash / 2, hz = dz * dash / 2, wx = dz * width / 2, wz = -dx * width / 2;
      const i0 = this.count;
      for (const q of [[cx - hx - wx, cz - hz - wz], [cx - hx + wx, cz - hz + wz], [cx + hx + wx, cz + hz + wz], [cx + hx - wx, cz + hz - wz]]) this.vert(q[0], y, q[1], 0, 1, 0, q[0] * 0.25, q[1] * 0.25, col);
      this.i.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
      s += step;
    }
  }

  get empty() { return this.count === 0; }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  mesh(material, { cast = true, receive = true, order = 0, name = '' } = {}) {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = cast; m.receiveShadow = receive; m.renderOrder = order; m.name = name;
    m.matrixAutoUpdate = false;
    return m;
  }
}

export function signedArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) { const p = ring[i], q = ring[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export function ringCentroid(ring) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = ring.length; i < n; i++) { const p = ring[i], q = ring[(i + 1) % n]; const k = p[0] * q[1] - q[0] * p[1]; a += k; cx += (p[0] + q[0]) * k; cz += (p[1] + q[1]) * k; }
  if (Math.abs(a) < 1e-9) return [ring[0][0], ring[0][1]];
  return [cx / (3 * a), cz / (3 * a)];
}
// A ring grown (or shrunk, d < 0) away from its centroid by about d metres: enough for eaves and kerbs.
export function growRing(ring, d) {
  const [cx, cz] = ringCentroid(ring);
  return ring.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x + ((x - cx) / l) * d, z + ((z - cz) / l) * d]; });
}

export const color = (hex) => new THREE.Color(hex);
export function tint(hex, amount, seed) { // a colour nudged lighter or darker, repeatably
  const c = new THREE.Color(hex);
  const k = 1 + (seed - 0.5) * 2 * amount;
  return c.multiplyScalar(k);
}

// ---------------------------------------------------------------- textures drawn in code
function canvasTexture(w, h, draw, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
function speckle(ctx, w, h, r, n, lo, hi, alpha = 0.08) {
  for (let k = 0; k < n; k++) {
    const v = Math.round(lo + (hi - lo) * r());
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    const s = 1 + r() * 2.5;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

export function makeTextures() {
  const T = {};
  // Paving: square concrete setts, 8 x 8 to the tile (the tile is 2.4 m).
  T.paving = canvasTexture(256, 256, (c, w, h) => {
    const r = rng(11);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = 226 + Math.round(r() * 26);
      c.fillStyle = `rgb(${v},${v},${v - 2})`;
      c.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
    }
    c.strokeStyle = 'rgba(90,86,80,0.55)'; c.lineWidth = 1.2;
    for (let k = 0; k <= 8; k++) { c.beginPath(); c.moveTo(k * 32, 0); c.lineTo(k * 32, h); c.moveTo(0, k * 32); c.lineTo(w, k * 32); c.stroke(); }
    speckle(c, w, h, r, 2600, 120, 255, 0.07);
  });
  // Asphalt: fine aggregate.
  T.asphalt = canvasTexture(256, 256, (c, w, h) => {
    const r = rng(12);
    c.fillStyle = '#f4f4f4'; c.fillRect(0, 0, w, h);
    speckle(c, w, h, r, 9000, 110, 255, 0.16);
    speckle(c, w, h, r, 1200, 40, 120, 0.12);
  });
  // Grass: blades of several greens, kept light so that the area's own colour shows through.
  T.grass = canvasTexture(256, 256, (c, w, h) => {
    const r = rng(13);
    c.fillStyle = '#f2f2f2'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 5000; k++) { const v = 150 + Math.round(r() * 105); c.fillStyle = `rgba(${v - 20},${v},${v - 40},0.22)`; c.fillRect(r() * w, r() * h, 1.5, 3 + r() * 3); }
  });
  // Sand of the palace courts.
  T.sand = canvasTexture(256, 256, (c, w, h) => { const r = rng(14); c.fillStyle = '#fafafa'; c.fillRect(0, 0, w, h); speckle(c, w, h, r, 7000, 170, 255, 0.14); });

  // Office front: 4 x 4 windows to the tile, each a bay wide and a storey high. White wall: the building's own colour tints it.
  const facade = (seed, { wx, wy, ww, wh, split, sill, glass }) => canvasTexture(512, 512, (c, w, h) => {
    const r = rng(seed);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    speckle(c, w, h, r, 5000, 190, 255, 0.07);
    const S = 128;
    for (let row = 0; row < 4; row++) for (let colm = 0; colm < 4; colm++) {
      const x = colm * S + wx * S, y = row * S + wy * S, ww2 = ww * S, wh2 = wh * S;
      const g = c.createLinearGradient(0, y, 0, y + wh2);
      const shade = 0.82 + r() * 0.3;
      g.addColorStop(0, shadeHex(glass[0], shade)); g.addColorStop(1, shadeHex(glass[1], shade));
      c.fillStyle = g; c.fillRect(x, y, ww2, wh2);
      if (r() < 0.3) { c.fillStyle = `rgba(232,226,212,${0.5 + r() * 0.35})`; c.fillRect(x, y, ww2, wh2 * (0.2 + r() * 0.5)); } // a blind, part way down
      c.strokeStyle = 'rgba(60,64,68,0.9)'; c.lineWidth = 3; c.strokeRect(x, y, ww2, wh2);
      c.lineWidth = 2;
      for (let s2 = 1; s2 < split; s2++) { c.beginPath(); c.moveTo(x + (ww2 * s2) / split, y); c.lineTo(x + (ww2 * s2) / split, y + wh2); c.stroke(); }
      if (sill) { c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(x - 3, y + wh2, ww2 + 6, 5); }
    }
    c.fillStyle = 'rgba(0,0,0,0.07)';
    for (let row = 0; row < 4; row++) c.fillRect(0, row * S, w, 3); // a floor line
  });
  T.office = facade(21, { wx: 0.14, wy: 0.2, ww: 0.72, wh: 0.52, split: 2, sill: true, glass: ['#8fa9bb', '#506676'] });
  T.low = facade(22, { wx: 0.22, wy: 0.24, ww: 0.56, wh: 0.44, split: 2, sill: true, glass: ['#7f97a8', '#465a69'] });
  // Curtain wall: glass from floor to floor, a dark spandrel at each slab, thin mullions.
  const curtain = (seed, glassA, glassB, spandrel, mullion, bays = 4) => canvasTexture(512, 512, (c, w, h) => {
    const r = rng(seed);
    const S = 128;
    for (let row = 0; row < 4; row++) {
      for (let colm = 0; colm < bays; colm++) {
        const bw = w / bays, x = colm * bw, y = row * S;
        const shade = 0.9 + r() * 0.2;
        const g = c.createLinearGradient(0, y, 0, y + S);
        g.addColorStop(0, shadeHex(glassA, shade)); g.addColorStop(1, shadeHex(glassB, shade));
        c.fillStyle = g; c.fillRect(x, y, bw, S);
        if (r() < 0.16) { c.fillStyle = 'rgba(240,236,226,0.4)'; c.fillRect(x, y + S * 0.26, bw, S * (0.15 + r() * 0.35)); }
      }
      c.fillStyle = spandrel; c.fillRect(0, row * S, w, S * 0.24);
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(0, row * S + S * 0.24, w, 2);
    }
    c.fillStyle = mullion;
    for (let colm = 0; colm < bays; colm++) c.fillRect((colm * w) / bays - 1.5, 0, 3, h);
  });
  T.glass = curtain(31, '#b8cddb', '#7d98ab', '#5c6c78', 'rgba(205,212,218,0.9)');
  T.tower = curtain(32, '#a9c3d4', '#6e8ea4', '#3f505c', 'rgba(214,220,226,0.95)');
  T.towerWarm = curtain(33, '#c4c9bb', '#94a097', '#454d50', 'rgba(220,222,220,0.95)');
  // Ground floor: shop fronts (4 to the tile, one storey high).
  T.shop = canvasTexture(512, 128, (c, w, h) => {
    const r = rng(41);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    const signs = ['#c8402f', '#2f6fb0', '#e0a92e', '#3f7f54', '#444a52', '#b85c8a', '#e9e4d8', '#1f2a36'];
    for (let k = 0; k < 4; k++) {
      const x = k * 128;
      c.fillStyle = signs[Math.floor(r() * signs.length)]; c.fillRect(x + 6, 8, 116, 26); // the sign board
      c.fillStyle = 'rgba(255,255,255,0.75)';
      for (let s = 0; s < 5; s++) c.fillRect(x + 16 + s * 19 + r() * 4, 15, 9 + r() * 6, 12); // something like lettering
      const g = c.createLinearGradient(0, 40, 0, h);
      g.addColorStop(0, '#93aabb'); g.addColorStop(1, '#3d4d5a');
      c.fillStyle = g; c.fillRect(x + 6, 40, 116, 84);
      c.strokeStyle = '#30363c'; c.lineWidth = 3; c.strokeRect(x + 6, 40, 116, 84);
      const door = 22 + Math.floor(r() * 60);
      c.strokeRect(x + door, 52, 30, 72);
      if (r() < 0.5) { c.fillStyle = 'rgba(255,220,150,0.35)'; c.fillRect(x + 8, 42, 112, 30); } // lights on inside
    }
  });
  // Lobby glass of the taller buildings: clear, two storeys, slim frames.
  T.lobby = canvasTexture(256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c9dbe6'); g.addColorStop(0.55, '#88a4b6'); g.addColorStop(1, '#5a7384');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,236,190,0.22)'; c.fillRect(0, h * 0.5, w, h * 0.36);
    c.fillStyle = 'rgba(210,216,222,0.95)';
    c.fillRect(0, 0, w, 10); c.fillRect(0, h * 0.5 - 2, w, 4); c.fillRect(0, h - 14, w, 14);
    c.fillRect(0, 0, 3, h); c.fillRect(w / 2 - 1.5, 0, 3, h); c.fillRect(w - 3, 0, 3, h);
  });
  // Giwa: rows of dark roof tiles, the round cover tiles standing proud.
  T.tile = canvasTexture(128, 128, (c, w, h) => {
    const r = rng(51);
    c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < 8; x++) {
      const g = c.createLinearGradient(x * 16, 0, x * 16 + 16, 0);
      g.addColorStop(0, '#8a8a8a'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(0.7, '#c8c8c8'); g.addColorStop(1, '#7a7a7a');
      c.fillStyle = g; c.fillRect(x * 16, 0, 16, h);
    }
    c.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < 8; y++) c.fillRect(0, y * 16, w, 2);
    speckle(c, w, h, r, 900, 60, 255, 0.08);
  });
  // Dressed stone: the palace wall and the gate's base.
  T.stone = canvasTexture(256, 256, (c, w, h) => {
    const r = rng(52);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    for (let row = 0; row < 8; row++) {
      let x = (row % 2) * -20;
      while (x < w) {
        const bw = 40 + r() * 34, v = 214 + Math.round(r() * 38);
        c.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
        c.fillRect(x + 1, row * 32 + 1, bw - 2, 30);
        x += bw;
      }
    }
    c.strokeStyle = 'rgba(70,62,50,0.5)'; c.lineWidth = 1.5;
    for (let row = 0; row <= 8; row++) { c.beginPath(); c.moveTo(0, row * 32); c.lineTo(w, row * 32); c.stroke(); }
    speckle(c, w, h, r, 3000, 120, 255, 0.08);
  });
  // Fallen leaves: a soft-edged scatter, used under the trees.
  T.leaves = canvasTexture(128, 128, (c, w, h) => {
    const r = rng(53);
    c.clearRect(0, 0, w, h);
    for (let k = 0; k < 520; k++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * 60;
      const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
      c.fillStyle = `rgba(255,255,255,${0.35 + r() * 0.6})`;
      c.beginPath(); c.ellipse(x, y, 1.6 + r() * 1.8, 1 + r(), r() * 3, 0, Math.PI * 2); c.fill();
    }
  }, { repeat: false });
  return T;
}

function shadeHex(hex, k) {
  const c = new THREE.Color(hex);
  const f = (v) => Math.round(Math.min(1, Math.max(0, Math.pow(v, 1 / 2.2) * k)) * 255); // back to display values, then scaled
  return `rgb(${f(c.r)},${f(c.g)},${f(c.b)})`;
}

// A flat label: text (and optional logo tiles) drawn on a canvas, as a texture.
export function labelTexture(w, h, draw) { return canvasTexture(w, h, draw, { repeat: false }); }
