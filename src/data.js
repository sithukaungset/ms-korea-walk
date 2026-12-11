// Data access: everything positional comes from data/kr_game_data.json. Units are metres; x east, y up, z south.
import { DEG, OPT } from './core.js';

export const D = {}; // the pack, plus what is worked out from it at start-up

export async function loadData() {
  const res = await fetch(OPT.data, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${OPT.data}: HTTP ${res.status}`);
  const pack = await res.json();
  if (!pack.meta || !pack.towers || !pack.design) throw new Error('the data pack is not a Microsoft Korea walk pack');
  Object.assign(D, pack);
  D.g = pack.design;
  D.half = pack.frame.study_half_m;
  D.far = pack.frame.backdrop_half_m;
  D.sun = sunFor(pack);
  D.towerA = pack.towers.find((t) => t.id === 'A');
  D.towerB = pack.towers.find((t) => t.id === 'B');
  return D;
}

// Where the sun stands at the site on design.time, from the usual low-precision formulas (good to about a
// hundredth of a degree, far finer than a game needs). Azimuth is clockwise from north.
export function sunPosition(dateUtcMs, latDeg, lonDeg) {
  const d = dateUtcMs / 86400000 + 2440587.5 - 2451545.0; // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * DEG;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const e = (23.439 - 0.00000036 * d) * DEG;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lonDeg) * DEG - ra;
  const lat = latDeg * DEG;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
  return { azimuth_deg: ((az / DEG) % 360 + 360) % 360, elevation_deg: el / DEG };
}

function sunFor(pack) {
  const t = pack.design.time;
  let pos = t.sun_override;
  if (!pos) {
    const [y, m, d] = t.date.split('-').map(Number), [hh, mm] = t.local_time.split(':').map(Number);
    pos = sunPosition(Date.UTC(y, m - 1, d, hh - t.utc_offset_hours, mm), pack.frame.origin_lat, pack.frame.origin_lon);
  }
  const az = pos.azimuth_deg * DEG, el = pos.elevation_deg * DEG;
  // the direction towards the sun
  return { ...pos, x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el) };
}

// Card texts quote the pack: "{towers.0.height_m} m" becomes "63.35 m".
export function fill(text) {
  return String(text).replace(/\{([\w.]+)\}/g, (all, path) => {
    let v = D;
    for (const key of path.split('.')) { v = v == null ? undefined : v[key]; }
    if (v == null) return '?';
    return typeof v === 'number' ? v.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : String(v);
  });
}

export const inStudy = (x, z, pad = 0) => Math.abs(x) <= D.half - pad && Math.abs(z) <= D.half - pad;
