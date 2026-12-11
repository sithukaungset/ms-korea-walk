// The local frame every tool and the game share. Metres; x east, y up, z south (north is -z), as in three.js.
// The origin is the middle of The K Twin Towers Tower A (OpenStreetMap way 223158453), where Microsoft Korea
// has its offices.

const origin_lat = 37.5747129;
const origin_lon = 126.979011;

// Length of a degree at the origin's latitude on the WGS84 ellipsoid (series from the usual geodesy texts).
const phi = (origin_lat * Math.PI) / 180;
const metres_per_degree_lat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi) - 0.0023 * Math.cos(6 * phi);
const metres_per_degree_lon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);

export const FRAME = {
  origin_lat,
  origin_lon,
  metres_per_degree_lat: +metres_per_degree_lat.toFixed(3),
  metres_per_degree_lon: +metres_per_degree_lon.toFixed(3),
  to_local: 'x = (lon - origin_lon) * metres_per_degree_lon; z = -(lat - origin_lat) * metres_per_degree_lat',
  // The player can walk within study_half_m of the origin; buildings are drawn out to backdrop_half_m.
  study_half_m: 280,
  backdrop_half_m: 520,
};

export const toLocal = (lat, lon) => [
  +((lon - origin_lon) * FRAME.metres_per_degree_lon).toFixed(2),
  +(-(lat - origin_lat) * FRAME.metres_per_degree_lat).toFixed(2),
];

export const toLatLon = (x, z) => [origin_lat - z / FRAME.metres_per_degree_lat, origin_lon + x / FRAME.metres_per_degree_lon];

export const bboxLatLon = (half) => ({
  south: origin_lat - half / FRAME.metres_per_degree_lat,
  north: origin_lat + half / FRAME.metres_per_degree_lat,
  west: origin_lon - half / FRAME.metres_per_degree_lon,
  east: origin_lon + half / FRAME.metres_per_degree_lon,
});
