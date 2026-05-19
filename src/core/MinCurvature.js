/**
 * @module MinCurvature
 * @description Minimum Curvature Method — industry-standard algorithm for converting
 * survey measurements (MD, INC, AZI) into 3D Cartesian coordinates.
 * All angles in degrees; depths and distances in the user's chosen unit (metres or feet).
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * Compute dogleg angle between two survey orientations (degrees).
 * Uses the spherical law of cosines for directional survey calculations.
 * @param {number} inc1 - Inclination at station 1 (°)
 * @param {number} azi1 - Azimuth at station 1 (°)
 * @param {number} inc2 - Inclination at station 2 (°)
 * @param {number} azi2 - Azimuth at station 2 (°)
 * @returns {number} Dogleg angle in degrees
 */
export function dogleg(inc1, azi1, inc2, azi2) {
  const i1 = inc1 * D2R, a1 = azi1 * D2R;
  const i2 = inc2 * D2R, a2 = azi2 * D2R;
  const cos_dl = Math.cos(i2 - i1) - Math.sin(i1) * Math.sin(i2) * (1 - Math.cos(a2 - a1));
  return Math.acos(Math.max(-1, Math.min(1, cos_dl))) * R2D;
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
  return dl_rad < 1e-10 ? 1 : (2 / dl_rad) * Math.tan(dl_rad / 2);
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

  const i1 = s1.inc * D2R, a1 = s1.azi * D2R;
  const i2 = s2.inc * D2R, a2 = s2.azi * D2R;
  const dl = dogleg(s1.inc, s1.azi, s2.inc, s2.azi);
  const rf = ratioFactor(dl);

  return {
    dTVD:   (dmd / 2) * (Math.cos(i1) + Math.cos(i2)) * rf,
    dNorth: (dmd / 2) * (Math.sin(i1) * Math.cos(a1) + Math.sin(i2) * Math.cos(a2)) * rf,
    dEast:  (dmd / 2) * (Math.sin(i1) * Math.sin(a1) + Math.sin(i2) * Math.sin(a2)) * rf,
    dls: doglegSeverity(s1.inc, s1.azi, s2.inc, s2.azi, dmd),
    dl
  };
}

/**
 * Compute the full survey from an array of raw stations using the minimum curvature method.
 * @param {Array<{md:number, inc:number, azi:number}>} stations - Raw survey stations
 * @param {number} [vsAzimuth=0] - Reference azimuth for the vertical section projection (°)
 * @param {{ tvd?:number, north?:number, east?:number }} [origin] - Starting coordinates
 * @returns {Array<SurveyResult>} Computed results for each station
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
 * @property {number} closure     - Horizontal closure distance from origin
 * @property {number} closureAzi  - Closure azimuth (°)
 */
export function compute(stations, vsAzimuth = 0, origin = {}) {
  if (!stations || stations.length === 0) return [];

  const vsRad = vsAzimuth * D2R;
  let tvd   = origin.tvd   || 0;
  let north = origin.north || 0;
  let east  = origin.east  || 0;

  const results = [];

  results.push({
    md: stations[0].md,
    inc: stations[0].inc,
    azi: stations[0].azi,
    tvd, north, east,
    vs: north * Math.cos(vsRad) + east * Math.sin(vsRad),
    dls: 0, dl: 0, closure: 0, closureAzi: 0
  });

  for (let i = 1; i < stations.length; i++) {
    const seg = segment(stations[i - 1], stations[i]);
    tvd   += seg.dTVD;
    north += seg.dNorth;
    east  += seg.dEast;

    const vs = north * Math.cos(vsRad) + east * Math.sin(vsRad);
    const closure = Math.sqrt(north * north + east * east);
    let closureAzi = Math.atan2(east, north) * R2D;
    if (closureAzi < 0) closureAzi += 360;

    results.push({
      md:    stations[i].md,
      inc:   stations[i].inc,
      azi:   stations[i].azi,
      tvd, north, east, vs,
      dls:   seg.dls,
      dl:    seg.dl,
      closure, closureAzi
    });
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
