/**
 * @module MinCurvature
 * @description Minimum Curvature Method — industry-standard algorithm for converting
 * survey measurements (MD, INC, AZI) into 3D Cartesian coordinates.
 * All angles in degrees. Dogleg severity is reported per 30 units of measured depth,
 * so the usual °/30 m applies when depths are in metres.
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const MD_TOL = 1e-6;

/** Unit tangent [north, east, down] of an orientation. */
export function tangent(inc, azi) {
  const i = inc * D2R, a = azi * D2R;
  return [Math.sin(i) * Math.cos(a), Math.sin(i) * Math.sin(a), Math.cos(i)];
}

/** Angle between two unit vectors (radians); stable for very small angles. */
function _angleBetween(t1, t2) {
  const dot = t1[0] * t2[0] + t1[1] * t2[1] + t1[2] * t2[2];
  const cx = t1[1] * t2[2] - t1[2] * t2[1];
  const cy = t1[2] * t2[0] - t1[0] * t2[2];
  const cz = t1[0] * t2[1] - t1[1] * t2[0];
  return Math.atan2(Math.hypot(cx, cy, cz), dot);
}

/** Tangent at fraction `f` (0–1) of the circular arc from `t1` to `t2`. */
export function slerp(t1, t2, f) {
  const dl = _angleBetween(t1, t2);
  if (dl < 1e-8) return [...t2];
  const w1 = Math.sin((1 - f) * dl) / Math.sin(dl);
  const w2 = Math.sin(f * dl) / Math.sin(dl);
  const t = [0, 1, 2].map(k => w1 * t1[k] + w2 * t2[k]);
  const len = Math.hypot(...t);
  return t.map(v => v / len);
}

/** Wrap an azimuth into [0, 360). */
export function normalizeAzimuth(azi) {
  const a = ((azi % 360) + 360) % 360;
  return a > 360 - 1e-9 ? 0 : a;
}

/**
 * Orientation of a unit tangent. A vertical tangent has no azimuth,
 * so `fallbackAzi` is returned for it.
 */
export function orientation(t, fallbackAzi = 0) {
  const horizontal = Math.hypot(t[0], t[1]);
  const azi = horizontal > 1e-7 ? Math.atan2(t[1], t[0]) * R2D : fallbackAzi;
  return { inc: Math.atan2(horizontal, t[2]) * R2D, azi: normalizeAzimuth(azi) };
}

/**
 * Compute dogleg angle between two survey orientations (degrees).
 * @param {number} inc1 - Inclination at station 1 (°)
 * @param {number} azi1 - Azimuth at station 1 (°)
 * @param {number} inc2 - Inclination at station 2 (°)
 * @param {number} azi2 - Azimuth at station 2 (°)
 * @returns {number} Dogleg angle in degrees
 */
export function dogleg(inc1, azi1, inc2, azi2) {
  return _angleBetween(tangent(inc1, azi1), tangent(inc2, azi2)) * R2D;
}

/**
 * Compute Dogleg Severity (DLS) in degrees per 30 units of measured depth.
 * @param {number} inc1 - Inclination at station 1 (°)
 * @param {number} azi1 - Azimuth at station 1 (°)
 * @param {number} inc2 - Inclination at station 2 (°)
 * @param {number} azi2 - Azimuth at station 2 (°)
 * @param {number} dmd  - Measured depth interval between stations
 * @returns {number} DLS in degrees per 30 units
 */
export function doglegSeverity(inc1, azi1, inc2, azi2, dmd) {
  if (dmd <= 0) return 0;
  return dogleg(inc1, azi1, inc2, azi2) / dmd * 30;
}

/**
 * Ratio factor (RF) for the minimum curvature method.
 * RF = (2/DL) * tan(DL/2), with RF→1 as DL→0.
 * @param {number} dl_deg - Dogleg angle in degrees
 * @returns {number} Dimensionless ratio factor
 */
export function ratioFactor(dl_deg) {
  const dl_rad = dl_deg * D2R;
  return dl_rad < 1e-8 ? 1 : (2 / dl_rad) * Math.tan(dl_rad / 2);
}

/**
 * Compute the position increment for a single survey segment using minimum curvature.
 * @param {{ md:number, inc:number, azi:number }} s1 - Upper station
 * @param {{ md:number, inc:number, azi:number }} s2 - Lower station
 * @returns {{ dTVD:number, dNorth:number, dEast:number, dls:number, dl:number }}
 */
export function segment(s1, s2) {
  const dmd = s2.md - s1.md;
  if (dmd <= 0) return { dTVD: 0, dNorth: 0, dEast: 0, dls: 0, dl: 0 };

  const t1 = tangent(s1.inc, s1.azi), t2 = tangent(s2.inc, s2.azi);
  const dl = _angleBetween(t1, t2) * R2D;
  const k = (dmd / 2) * ratioFactor(dl);

  return {
    dTVD:   k * (t1[2] + t2[2]),
    dNorth: k * (t1[0] + t2[0]),
    dEast:  k * (t1[1] + t2[1]),
    dls:    dl / dmd * 30,
    dl
  };
}

/**
 * Check raw stations and return clean numeric copies (azimuth wrapped to [0, 360)).
 * Throws on blank or non-numeric values, inclination outside 0–180°, or measured
 * depth going backwards: a silently repaired survey gives a wrong well path.
 * @param {Array<{md:number, inc:number, azi:number}>} stations
 * @returns {Array<{md:number, inc:number, azi:number}>}
 */
export function normalizeStations(stations) {
  if (!Array.isArray(stations)) throw new Error('Survey stations must be an array of {md, inc, azi}');
  const number = (value, name, i) => {
    const blank = value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
    const n = blank ? NaN : Number(value);
    if (!Number.isFinite(n)) throw new Error(`Station ${i + 1}: ${name} is missing or not a number`);
    return n;
  };
  const out = [];
  stations.forEach((s, i) => {
    const md  = number(s?.md, 'md', i);
    const inc = number(s?.inc, 'inc', i);
    const azi = normalizeAzimuth(number(s?.azi, 'azi', i));
    if (inc < 0 || inc > 180) throw new Error(`Station ${i + 1}: inclination ${inc} is outside 0–180°`);
    const prev = out[out.length - 1];
    if (prev) {
      if (md < prev.md - MD_TOL) {
        throw new Error(`Station ${i + 1}: measured depth ${md} is less than the previous ${prev.md}`);
      }
      if (md - prev.md <= MD_TOL && dogleg(prev.inc, prev.azi, inc, azi) > 0.01) {
        throw new Error(`Station ${i + 1}: two different orientations at measured depth ${md}`);
      }
    }
    out.push({ md, inc, azi });
  });
  return out;
}

/** Add vertical section and closure to a position. */
export function withDerived(point, vsAzimuth = 0) {
  const vsRad = vsAzimuth * D2R;
  point.vs = point.north * Math.cos(vsRad) + point.east * Math.sin(vsRad);
  point.closure = Math.hypot(point.north, point.east);
  point.closureAzi = point.closure > MD_TOL
    ? normalizeAzimuth(Math.atan2(point.east, point.north) * R2D)
    : 0;
  return point;
}

/**
 * Compute the full survey from an array of raw stations using the minimum curvature method.
 *
 * Position of the first station:
 *  - `origin.tvd` given: `origin` is the position of the first station.
 *  - otherwise `origin.north` / `origin.east` (default 0) are the surface location. A first
 *    station at MD 0 (or above) sits there at TVD 0. A first station deeper than MD 0 is
 *    tied in from the surface, assuming a vertical station at MD 0.
 *
 * @param {Array<{md:number, inc:number, azi:number}>} stations - Raw survey stations
 * @param {number} [vsAzimuth=0] - Reference azimuth for the vertical section projection (°)
 * @param {{ tvd?:number, north?:number, east?:number }} [origin]
 * @returns {Array<SurveyResult>} Computed results, one per station
 *
 * @typedef {Object} SurveyResult
 * @property {number} md          - Measured depth
 * @property {number} inc         - Inclination (°)
 * @property {number} azi         - Azimuth (°)
 * @property {number} tvd         - True Vertical Depth
 * @property {number} north       - Northing
 * @property {number} east        - Easting
 * @property {number} vs          - Vertical Section (projection on vsAzimuth)
 * @property {number} dls         - Dogleg Severity (°/30 units)
 * @property {number} dl          - Dogleg angle for this segment (°)
 * @property {number} closure     - Horizontal closure distance from the coordinate origin
 * @property {number} closureAzi  - Closure azimuth (°)
 */
export function compute(stations, vsAzimuth = 0, origin = {}) {
  if (!stations || stations.length === 0) return [];
  const list = normalizeStations(stations);
  const o = origin || {};

  let start = { tvd: o.tvd ?? 0, north: o.north ?? 0, east: o.east ?? 0 };
  if (o.tvd === undefined && list[0].md > MD_TOL) {
    const tie = segment({ md: 0, inc: 0, azi: list[0].azi }, list[0]);
    start = { tvd: tie.dTVD, north: start.north + tie.dNorth, east: start.east + tie.dEast };
  }

  const results = [withDerived({ ...list[0], ...start, dls: 0, dl: 0 }, vsAzimuth)];

  for (let i = 1; i < list.length; i++) {
    const prev = results[i - 1];
    const seg = segment(list[i - 1], list[i]);
    results.push(withDerived({
      ...list[i],
      tvd:   prev.tvd   + seg.dTVD,
      north: prev.north + seg.dNorth,
      east:  prev.east  + seg.dEast,
      dls:   seg.dls,
      dl:    seg.dl
    }, vsAzimuth));
  }

  return results;
}

/**
 * Compute trajectory statistics from a computed survey.
 * @param {SurveyResult[]} results - Output of compute()
 * @returns {Object} Summary statistics
 */
export function stats(results) {
  if (!results || results.length < 2) return null;
  const last = results[results.length - 1];
  let maxInc = 0, maxIncMD = 0;
  let maxDLS = 0, maxDLSMD = 0;
  let kopMD = null, kopTVD = null;
  let landingMD = null, landingTVD = null;
  let totalTortuosity = 0;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.inc > maxInc)  { maxInc = r.inc;  maxIncMD = r.md; }
    if (r.dls > maxDLS)  { maxDLS = r.dls;  maxDLSMD = r.md; }
    if (i > 0) totalTortuosity += r.dl;
    if (kopMD === null && r.inc > 2)  { kopMD = r.md;  kopTVD  = r.tvd; }
    if (landingMD === null && r.inc >= 85) { landingMD = r.md; landingTVD = r.tvd; }
  }

  let sumDLSxMD = 0, totalMD = 0;
  for (let i = 1; i < results.length; i++) {
    const dmd = results[i].md - results[i - 1].md;
    sumDLSxMD += results[i].dls * dmd;
    totalMD   += dmd;
  }
  const avgDLS = totalMD > 0 ? sumDLSxMD / totalMD : 0;

  return {
    startMD: results[0].md, startTVD: results[0].tvd,
    endMD: last.md, endTVD: last.tvd,
    totalMD: last.md - results[0].md,
    maxInc, maxIncMD,
    maxDLS, maxDLSMD, avgDLS,
    totalTortuosity,
    kopMD, kopTVD,
    landingMD, landingTVD,
    endNorth: last.north, endEast: last.east,
    endVS: last.vs, endClosure: last.closure,
    endClosureAzi: last.closureAzi
  };
}
