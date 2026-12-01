const EARTH_RADIUS_KM = 6371;

function toRadians(deg) {
  return (Number(deg) * Math.PI) / 180;
}

/**
 * Calculate great-circle distance in kilometers between two WGS-84 coordinates.
 *
 * @param {number} lat1
 * @param {number} lng1
 * @param {number} lat2
 * @param {number} lng2
 * @returns {number}
 */
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Round a distance value in km to N decimal places (default 2).
 *
 * @param {number} km
 * @param {number} [decimals=2]
 * @returns {number}
 */
function roundDistanceKm(km, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(Number(km) * factor) / factor;
}

/**
 * Compute a latitude/longitude bounding box around (lat, lng) for fast SQL index pre-filtering
 * on `idx_stores_lat_lng`.
 *
 * @param {number} lat
 * @param {number} lng
 * @param {number} radiusKm
 * @returns {{ minLat: number, maxLat: number, minLng: number, maxLng: number }}
 */
function getBoundingBox(lat, lng, radiusKm) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  const numRadius = Number(radiusKm);

  const latDelta = numRadius / 111.32;
  const cosLat = Math.max(0.0001, Math.cos(toRadians(numLat)));
  const lngDelta = numRadius / (111.32 * cosLat);

  return {
    minLat: Math.max(-90, numLat - latDelta),
    maxLat: Math.min(90, numLat + latDelta),
    minLng: Math.max(-180, numLng - lngDelta),
    maxLng: Math.min(180, numLng + lngDelta),
  };
}

/**
 * Parameterized MySQL Haversine distance expression (in km).
 * Expects 3 positional parameters returned by `haversineSqlParams(lat, lng)`.
 *
 * @param {string} [latCol='s.latitude']
 * @param {string} [lngCol='s.longitude']
 * @returns {string}
 */
function haversineSqlExpression(latCol = 's.latitude', lngCol = 's.longitude') {
  return `(6371 * ACOS(LEAST(1.0, GREATEST(-1.0, COS(RADIANS(?)) * COS(RADIANS(${latCol})) * COS(RADIANS(${lngCol}) - RADIANS(?)) + SIN(RADIANS(?)) * SIN(RADIANS(${latCol}))))))`;
}

/**
 * Positional parameters matching `haversineSqlExpression`.
 *
 * @param {number} lat
 * @param {number} lng
 * @returns {[number, number, number]}
 */
function haversineSqlParams(lat, lng) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  return [numLat, numLng, numLat];
}

module.exports = {
  EARTH_RADIUS_KM,
  calculateDistanceKm,
  roundDistanceKm,
  getBoundingBox,
  haversineSqlExpression,
  haversineSqlParams,
};
