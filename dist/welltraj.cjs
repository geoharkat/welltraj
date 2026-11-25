/*!
 * welltraj v2.0.0
 * Well trajectory design and analysis library
 * (c) Ismail Harkat — MIT License
 */
'use strict';

/**
 * @module MinCurvature
 * @description Minimum Curvature Method — industry-standard algorithm for converting
 * survey measurements (MD, INC, AZI) into 3D Cartesian coordinates.
 * All angles in degrees. Dogleg severity is reported per 30 units of measured depth,
 * so the usual °/30 m applies when depths are in metres.
 */

const D2R$4 = Math.PI / 180;
const R2D$1 = 180 / Math.PI;
const MD_TOL$1 = 1e-6;

/** Unit tangent [north, east, down] of an orientation. */
function tangent(inc, azi) {
  const i = inc * D2R$4, a = azi * D2R$4;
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
function slerp(t1, t2, f) {
  const dl = _angleBetween(t1, t2);
  if (dl < 1e-8) return [...t2];
  const w1 = Math.sin((1 - f) * dl) / Math.sin(dl);
  const w2 = Math.sin(f * dl) / Math.sin(dl);
  const t = [0, 1, 2].map(k => w1 * t1[k] + w2 * t2[k]);
  const len = Math.hypot(...t);
  return t.map(v => v / len);
}

/** Wrap an azimuth into [0, 360). */
function normalizeAzimuth(azi) {
  const a = ((azi % 360) + 360) % 360;
  return a > 360 - 1e-9 ? 0 : a;
}

/**
 * Orientation of a unit tangent. A vertical tangent has no azimuth,
 * so `fallbackAzi` is returned for it.
 */
function orientation(t, fallbackAzi = 0) {
  const horizontal = Math.hypot(t[0], t[1]);
  const azi = horizontal > 1e-7 ? Math.atan2(t[1], t[0]) * R2D$1 : fallbackAzi;
  return { inc: Math.atan2(horizontal, t[2]) * R2D$1, azi: normalizeAzimuth(azi) };
}

/**
 * Compute dogleg angle between two survey orientations (degrees).
 * @param {number} inc1 - Inclination at station 1 (°)
 * @param {number} azi1 - Azimuth at station 1 (°)
 * @param {number} inc2 - Inclination at station 2 (°)
 * @param {number} azi2 - Azimuth at station 2 (°)
 * @returns {number} Dogleg angle in degrees
 */
function dogleg(inc1, azi1, inc2, azi2) {
  return _angleBetween(tangent(inc1, azi1), tangent(inc2, azi2)) * R2D$1;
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
function doglegSeverity(inc1, azi1, inc2, azi2, dmd) {
  if (dmd <= 0) return 0;
  return dogleg(inc1, azi1, inc2, azi2) / dmd * 30;
}

/**
 * Ratio factor (RF) for the minimum curvature method.
 * RF = (2/DL) * tan(DL/2), with RF→1 as DL→0.
 * @param {number} dl_deg - Dogleg angle in degrees
 * @returns {number} Dimensionless ratio factor
 */
function ratioFactor(dl_deg) {
  const dl_rad = dl_deg * D2R$4;
  return dl_rad < 1e-8 ? 1 : (2 / dl_rad) * Math.tan(dl_rad / 2);
}

/**
 * Compute the position increment for a single survey segment using minimum curvature.
 * @param {{ md:number, inc:number, azi:number }} s1 - Upper station
 * @param {{ md:number, inc:number, azi:number }} s2 - Lower station
 * @returns {{ dTVD:number, dNorth:number, dEast:number, dls:number, dl:number }}
 */
function segment(s1, s2) {
  const dmd = s2.md - s1.md;
  if (dmd <= 0) return { dTVD: 0, dNorth: 0, dEast: 0, dls: 0, dl: 0 };

  const t1 = tangent(s1.inc, s1.azi), t2 = tangent(s2.inc, s2.azi);
  const dl = _angleBetween(t1, t2) * R2D$1;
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
function normalizeStations(stations) {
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
      if (md < prev.md - MD_TOL$1) {
        throw new Error(`Station ${i + 1}: measured depth ${md} is less than the previous ${prev.md}`);
      }
      if (md - prev.md <= MD_TOL$1 && dogleg(prev.inc, prev.azi, inc, azi) > 0.01) {
        throw new Error(`Station ${i + 1}: two different orientations at measured depth ${md}`);
      }
    }
    out.push({ md, inc, azi });
  });
  return out;
}

/** Add vertical section and closure to a position. */
function withDerived(point, vsAzimuth = 0) {
  const vsRad = vsAzimuth * D2R$4;
  point.vs = point.north * Math.cos(vsRad) + point.east * Math.sin(vsRad);
  point.closure = Math.hypot(point.north, point.east);
  point.closureAzi = point.closure > MD_TOL$1
    ? normalizeAzimuth(Math.atan2(point.east, point.north) * R2D$1)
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
function compute(stations, vsAzimuth = 0, origin = {}) {
  if (!stations || stations.length === 0) return [];
  const list = normalizeStations(stations);
  const o = origin || {};

  let start = { tvd: o.tvd ?? 0, north: o.north ?? 0, east: o.east ?? 0 };
  if (o.tvd === undefined && list[0].md > MD_TOL$1) {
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
function stats(results) {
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

/**
 * @module Interpolation
 * @description Survey interpolation and extrapolation along a computed trajectory.
 * All functions accept the results array from MinCurvature.compute().
 *
 * Between stations the position follows the minimum-curvature arc, so an interpolated
 * point lies on the same path the stations were computed from. Beyond the surveyed
 * interval the path is projected straight along the end tangent and the returned point
 * carries `extrapolated: true`.
 */


const D2R$3 = Math.PI / 180;
const MD_TOL = 1e-6;

/**
 * Interpolate (or extrapolate) survey position at a given measured depth.
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} md - Target measured depth
 * @param {number} [vsAzimuth=0] - VS reference azimuth (°)
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
function atMD(results, md, vsAzimuth = 0) {
  if (!results || results.length === 0 || !Number.isFinite(md)) return null;
  const first = results[0], last = results[results.length - 1];

  if (md < first.md - MD_TOL) return _projectTangent(first, md, vsAzimuth);
  if (md > last.md + MD_TOL)  return _projectTangent(last, md, vsAzimuth);

  // Binary search for the bracketing pair
  let lo = 0, hi = results.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (results[mid].md <= md) lo = mid; else hi = mid;
  }
  const a = results[lo], b = results[hi];
  if (Math.abs(md - a.md) <= MD_TOL) return { ...a };
  if (Math.abs(md - b.md) <= MD_TOL) return { ...b };
  return _onArc(a, b, md, vsAzimuth);
}

/**
 * Find the survey point at a given TVD (first occurrence).
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} tvd
 * @param {number} [vsAzimuth=0]
 * @returns {import('./MinCurvature.js').SurveyResult|null} null if the TVD is never reached
 */
function atTVD(results, tvd, vsAzimuth = 0) {
  return _firstCrossing(results, p => p.tvd - tvd, vsAzimuth);
}

/**
 * Find the survey point at a given Vertical Section distance (first occurrence).
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} vs
 * @param {number} [vsAzimuth] - azimuth the results' `vs` was computed with;
 *                               worked out from the results when omitted
 * @returns {import('./MinCurvature.js').SurveyResult|null} null if the VS is never reached
 */
function atVS(results, vs, vsAzimuth) {
  if (!results || results.length === 0) return null;
  const azimuth = vsAzimuth ?? _vsAzimuthOf(results);
  const c = Math.cos(azimuth * D2R$3), s = Math.sin(azimuth * D2R$3);
  return _firstCrossing(results, p => p.north * c + p.east * s - vs, azimuth);
}

// ─────────────────── Internal ───────────────────

/** Point at `md` on the minimum-curvature arc between stations a and b. */
function _onArc(a, b, md, vsAzimuth) {
  const f = (md - a.md) / (b.md - a.md);
  const t1 = tangent(a.inc, a.azi), t2 = tangent(b.inc, b.azi);
  const dl = dogleg(a.inc, a.azi, b.inc, b.azi);
  const t = slerp(t1, t2, f);
  const k = (md - a.md) / 2 * ratioFactor(dl * f);
  return withDerived({
    md,
    ...orientation(t, b.azi),
    tvd:   a.tvd   + k * (t1[2] + t[2]),
    north: a.north + k * (t1[0] + t[0]),
    east:  a.east  + k * (t1[1] + t[1]),
    dls:   dl / (b.md - a.md) * 30,
    dl:    dl * f
  }, vsAzimuth);
}

/** Project along the tangent of an end station (used for extrapolation). */
function _projectTangent(station, md, vsAzimuth) {
  const d = md - station.md;
  const t = tangent(station.inc, station.azi);
  return withDerived({
    md,
    inc:   station.inc,
    azi:   station.azi,
    tvd:   station.tvd   + d * t[2],
    north: station.north + d * t[0],
    east:  station.east  + d * t[1],
    dls:   0,
    dl:    0,
    extrapolated: true
  }, vsAzimuth);
}

/** First point along the surveyed interval where fn(point) is zero or changes sign. */
function _firstCrossing(results, fn, vsAzimuth) {
  if (!results || results.length === 0) return null;
  const TOL = 1e-6;
  let a = results[0], fa = fn(a);
  if (Math.abs(fa) <= TOL) return { ...a };

  for (let i = 1; i < results.length; i++) {
    const s0 = results[i - 1], s1 = results[i];
    if (s1.md - s0.md <= MD_TOL) continue;
    // Split curved intervals: depth or VS can reverse inside one of them
    const pieces = Math.max(1, Math.ceil(dogleg(s0.inc, s0.azi, s1.inc, s1.azi) / 2));
    for (let j = 1; j <= pieces; j++) {
      const b = j === pieces ? s1 : _onArc(s0, s1, s0.md + (s1.md - s0.md) * j / pieces, vsAzimuth);
      const fb = fn(b);
      if (Math.abs(fb) <= TOL) return atMD(results, b.md, vsAzimuth);
      if (fa * fb < 0) {
        let lo = a.md, hi = b.md;
        for (let k = 0; k < 60; k++) {
          const mid = (lo + hi) / 2;
          if (fn(_onArc(s0, s1, mid, vsAzimuth)) * fa > 0) lo = mid; else hi = mid;
        }
        return atMD(results, (lo + hi) / 2, vsAzimuth);
      }
      a = b; fa = fb;
    }
  }
  return null;
}

/** Recover the VS azimuth from the stored vs = north·cos + east·sin (least squares). */
function _vsAzimuthOf(results) {
  let nn = 0, ee = 0, ne = 0, nv = 0, ev = 0;
  for (const r of results) {
    nn += r.north * r.north; ee += r.east * r.east; ne += r.north * r.east;
    nv += r.north * r.vs;    ev += r.east * r.vs;
  }
  const det = nn * ee - ne * ne;
  if (det > 1e-9 * (nn + ee) ** 2) {
    return Math.atan2(nn * ev - ne * nv, ee * nv - ne * ev) / D2R$3;
  }
  // All stations on one horizontal line: match the farthest one
  const far = results.reduce((m, r) => Math.hypot(r.north, r.east) > Math.hypot(m.north, m.east) ? r : m);
  const h = Math.hypot(far.north, far.east);
  if (h < MD_TOL) return 0;
  const bearing = Math.atan2(far.east, far.north);
  return (bearing + Math.acos(Math.max(-1, Math.min(1, far.vs / h)))) / D2R$3;
}

/**
 * @module Survey
 * @description Survey class — the central object for well trajectory data.
 * Wraps raw station data, computes derived quantities, and exposes interpolation.
 */


/**
 * Represents a directional well survey with computed 3D trajectory coordinates.
 *
 * @example
 * const s = new Survey({ name: 'DEMO-01', vsAzimuth: 45 });
 * s.setStations([
 *   { md: 0,   inc: 0,   azi: 45 },
 *   { md: 500, inc: 0,   azi: 45 },
 *   { md: 800, inc: 30,  azi: 45 },
 *   { md: 1200, inc: 60, azi: 47 }
 * ]);
 * console.log(s.get(-1)); // last computed station
 * console.log(s.atMD(650)); // interpolated position at 650m
 */
class Survey {
  /**
   * @param {Object} [options]
   * @param {string} [options.name='Unnamed Well'] - Well name
   * @param {number} [options.vsAzimuth=0]         - Vertical section reference azimuth (°)
   * @param {{ tvd?:number, north?:number, east?:number }} [options.origin] - With `tvd`: the
   *        position of the first station. Without it: the surface location; a survey that
   *        starts below MD 0 is then tied in assuming a vertical station at MD 0.
   */
  constructor(options = {}) {
    this.name      = options.name      || 'Unnamed Well';
    this.vsAzimuth = options.vsAzimuth || 0;
    this._defaultOrigin = { tvd: 0, north: 0, east: 0 };
    this.origin    = options.origin    || this._defaultOrigin;
    this._stations = [];
    this._results  = [];
    this._dirty    = false;
  }

  // ──────────────────────────── DATA INPUT ─────────────────────────────

  /**
   * Replace all stations with a new array.
   * @param {Array<{md:number, inc:number, azi:number}>} stations
   * @returns {Survey} this (chainable)
   */
  setStations(stations) {
    this._stations = normalizeStations(stations);
    this._recompute();
    return this;
  }

  /**
   * Append a single station and recompute.
   * @param {number} md  - Measured depth
   * @param {number} inc - Inclination (°)
   * @param {number} azi - Azimuth (°)
   * @returns {Survey} this
   */
  addStation(md, inc, azi) {
    this._stations = normalizeStations([...this._stations, { md, inc, azi }]);
    this._recompute();
    return this;
  }

  // ─────────────────────────── RECOMPUTE ───────────────────────────────

  _recompute() {
    this._results = compute(this._stations, this.vsAzimuth, this._givenOrigin() || {});
    this._dirty   = false;
  }

  /** The origin the caller chose, or null while it is still the untouched default. */
  _givenOrigin() {
    if (this.origin !== this._defaultOrigin) return this.origin;
    const { tvd, north, east } = this.origin;
    if (!tvd && !north && !east) return null;
    return tvd ? this.origin : { north, east };
  }

  // ──────────────────────────── ACCESSORS ──────────────────────────────

  /** Number of stations */
  get length() { return this._results.length; }

  /**
   * Get computed result at index (negative indices count from end).
   * @param {number} i
   * @returns {import('./MinCurvature.js').SurveyResult}
   */
  get(i) {
    const n = this._results.length;
    const idx = i < 0 ? n + i : i;
    return this._results[idx] || null;
  }

  /** Return a copy of all computed results */
  getAll() { return [...this._results]; }

  /** Return a copy of raw input stations */
  getStations() { return [...this._stations]; }

  // ─────────────────────────── INTERPOLATION ────────────────────────────

  /**
   * Interpolate/extrapolate survey position at a given measured depth.
   * @param {number} md
   * @returns {import('./MinCurvature.js').SurveyResult|null}
   */
  atMD(md)   { return atMD(this._results, md, this.vsAzimuth); }

  /**
   * Find the point on the survey at a given TVD.
   * Returns the first occurrence if the TVD is reached multiple times.
   * @param {number} tvd
   * @returns {import('./MinCurvature.js').SurveyResult|null}
   */
  atTVD(tvd) { return atTVD(this._results, tvd, this.vsAzimuth); }

  /**
   * Find the point on the survey at a given vertical section distance.
   * @param {number} vs
   * @returns {import('./MinCurvature.js').SurveyResult|null}
   */
  atVS(vs)   { return atVS(this._results, vs, this.vsAzimuth); }

  // ─────────────────────────── STATISTICS ──────────────────────────────

  /**
   * Compute trajectory summary statistics.
   * @returns {Object} Stats object (see MinCurvature.stats())
   */
  stats() { return stats(this._results); }

  // ─────────────────────────── EXPORT ──────────────────────────────────

  /**
   * Export survey results as CSV string.
   * @param {Object} [options]
   * @param {number} [options.decimals=3] - Decimal places for numeric columns
   * @returns {string} CSV text
   */
  toCSV(options = {}) {
    const dp = options.decimals ?? 3;
    const headers = ['MD','INC','AZI','TVD','NORTH','EAST','VS','DLS','CLOSURE','CLOSURE_AZI'];
    const rows = this._results.map(r =>
      [r.md, r.inc, r.azi, r.tvd, r.north, r.east, r.vs, r.dls, r.closure, r.closureAzi]
        .map(v => v.toFixed(dp)).join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  }

  /**
   * Export survey as a structured JSON object.
   * @returns {Object}
   */
  toJSON() {
    const origin = this._givenOrigin();
    return {
      welltraj: 2,                      // format version
      name: this.name,
      vsAzimuth: this.vsAzimuth,
      ...(origin ? { origin } : {}),
      stations: this._stations,
      results: this._results
    };
  }

  // ─────────────────────────── STATIC FACTORIES ────────────────────────

  /**
   * Create a Survey from a comma-, semicolon- or tab-separated string.
   * Columns are found by name, e.g. MD / Measured Depth / Depth, INC / Inclination /
   * Deviation, AZI / Azimuth. Units in brackets are ignored. A "Dip" column is not read
   * as inclination. Rows with no numbers (such as a units row) are skipped; a row with
   * only some of MD, INC and AZI is an error.
   * @param {string} text - CSV text
   * @param {Object} [options] - Same as constructor options
   * @returns {Survey}
   */
  static fromCSV(text, options = {}) {
    const lines = text.replace(/^﻿/, '').trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error('CSV must have header + at least one data row');

    const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
    const unquote = c => c.trim().replace(/^["']|["']$/g, '').trim();
    const headers = lines[0].split(sep).map(unquote);
    const keys = headers.map(h => h.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z]/g, ''));

    const find = (aliases, prefixes) => {
      for (const alias of aliases) {
        const i = keys.indexOf(alias);
        if (i >= 0) return i;
      }
      return keys.findIndex(k => prefixes.some(p => k.startsWith(p)));
    };

    const mdCol = find(
      ['md', 'measureddepth', 'measdepth', 'depthmd', 'mdm', 'mdft', 'depth', 'dept', 'depthm', 'depthft'],
      ['measureddepth', 'measdepth']);
    const incCol = find(
      ['inc', 'incl', 'inclination', 'incdeg', 'incldeg', 'deviation', 'devi', 'dev'],
      ['incl']);
    const aziCol = find(
      ['azi', 'azimuth', 'az', 'azim', 'azideg', 'azdeg', 'hazi', 'gridazimuth', 'direction'],
      ['azim']);

    if (mdCol < 0 || incCol < 0 || aziCol < 0) {
      throw new Error(`Could not detect MD/INC/AZI columns. Found headers: ${headers.join(', ')}`);
    }

    const toNumber = c => {
      let v = unquote(c ?? '');
      if (sep !== ',') v = v.replace(',', '.');
      return v === '' ? NaN : Number(v);
    };
    const stations = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep);
      const [md, inc, azi] = [mdCol, incCol, aziCol].map(c => toNumber(cols[c]));
      const found = [md, inc, azi].filter(Number.isFinite).length;
      if (found === 0) continue;
      if (found < 3) throw new Error(`CSV line ${i + 1}: MD, INC or AZI is blank or not a number`);
      stations.push({ md, inc, azi });
    }
    if (stations.length === 0) throw new Error('CSV has no data rows');

    const s = new Survey(options);
    s.setStations(stations);
    return s;
  }

  /**
   * Create a Survey from a plain JSON object or array.
   * @param {Object|Array} data - JSON object with `stations` array, or raw array
   * @param {Object} [options]
   * @returns {Survey}
   */
  static fromJSON(data, options = {}) {
    const stations = Array.isArray(data) ? data : data?.stations;
    if (!Array.isArray(stations)) throw new Error('Survey.fromJSON: no stations array found');
    let opts = options;
    if (!Array.isArray(data)) {
      // welltraj 1.x wrote an all-zero origin by default. For a survey starting below
      // MD 0 that is not a real position, so it is ignored.
      const o = data.origin;
      const placeholder = !data.welltraj && o && !o.tvd && !o.north && !o.east &&
        Number(stations[0]?.md) > 0;
      opts = { name: data.name, vsAzimuth: data.vsAzimuth, origin: placeholder ? undefined : o, ...options };
    }
    const s = new Survey(opts);
    s.setStations(stations);
    return s;
  }
}

/**
 * @module TrajectoryDesigner
 * @description Generate a build-and-hold (J profile) trajectory from high-level inputs:
 * KOP, build rate, azimuth, and target (TVD + VS or TVD + N/E).
 * Solves the hold inclination exactly and returns a Survey that ends on the target.
 */


const D2R$2 = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * @typedef {Object} TrajectoryTarget
 * @property {number} tvd            - Target True Vertical Depth
 * @property {number} [vs]           - Horizontal distance to the target along the drilling azimuth
 * @property {number} [north]        - Target northing (alternative to vs, used with east)
 * @property {number} [east]         - Target easting
 * @property {number} [tolerance=10] - Allowed sideways miss when an azimuth is also given
 */

/**
 * @typedef {Object} TrajectoryDesignOptions
 * @property {number}   [kop=0]       - Kick-Off Point measured depth
 * @property {number}   [azimuth]     - Drilling azimuth (°). Taken from target north/east when
 *                                      omitted, otherwise 0
 * @property {number}   [buildRate=3] - Build rate (°/30 units)
 * @property {number}   [maxInc=90]   - Maximum inclination (°)
 * @property {number}   [surfaceMD=0] - Measured depth at surface (TVD 0)
 * @property {number}   [mdStep=10]   - MD increment for generated stations
 * @property {TrajectoryTarget} target
 * @property {string}   [name]
 * @property {number}   [vsAzimuth]   - defaults to the drilling azimuth
 */

class TrajectoryDesigner {
  /**
   * @param {TrajectoryDesignOptions} options
   */
  constructor(options = {}) {
    this.kop       = options.kop       ?? 0;
    this.azimuth   = options.azimuth;
    this.buildRate = options.buildRate ?? 3;
    this.maxInc    = options.maxInc    ?? 90;
    this.surfaceMD = options.surfaceMD ?? 0;
    this.mdStep    = options.mdStep    ?? 10;
    this.target    = options.target    ?? null;
    this.name      = options.name      ?? 'Designed Well';
    this.vsAzimuth = options.vsAzimuth;
  }

  /**
   * Solve the geometry and return a Survey: vertical → build → hold to the target.
   * @returns {Survey}
   * @throws {Error} when the target cannot be reached with these parameters
   */
  design() {
    const { azimuth, distance } = this._resolveDirection();
    const { holdInc, holdLength } = this._solve(distance);

    const buildLength = holdInc / this.buildRate * 30;
    const endOfBuild = this.kop + buildLength;
    const stations = [{ md: this.surfaceMD, inc: 0, azi: azimuth }];
    const push = (md, inc) => {
      if (md - stations[stations.length - 1].md > 1e-6) stations.push({ md, inc, azi: azimuth });
    };
    const section = (from, to, incAt) => {
      const n = Math.ceil((to - from) / this.mdStep - 1e-9);
      for (let i = 1; i <= n; i++) {
        const md = i === n ? to : from + i * this.mdStep;
        push(md, incAt(md));
      }
    };

    push(this.kop, 0);
    if (buildLength > 1e-6) {
      section(this.kop, endOfBuild, md => Math.min(holdInc, (md - this.kop) / buildLength * holdInc));
    }
    section(endOfBuild, endOfBuild + holdLength, () => holdInc);

    const survey = new Survey({
      name: this.name,
      vsAzimuth: this.vsAzimuth ?? azimuth,
      origin: { tvd: 0, north: 0, east: 0 }
    });
    survey.setStations(stations);
    return survey;
  }

  /** @private Drilling azimuth and horizontal distance to the target. */
  _resolveDirection() {
    if (!this.target) throw new Error('TrajectoryDesigner: target is required');
    const { vs, north, east, tolerance = 10 } = this.target;
    const given = this.azimuth === undefined ? undefined : normalizeAzimuth(this.azimuth);

    if (vs !== undefined) {
      if (!(Number.isFinite(vs) && vs >= 0)) throw new Error('TrajectoryDesigner: target.vs must be 0 or more');
      return { azimuth: given ?? 0, distance: vs };
    }
    if (north === undefined && east === undefined) return { azimuth: given ?? 0, distance: 0 };
    if (!Number.isFinite(north) || !Number.isFinite(east)) {
      throw new Error('TrajectoryDesigner: give both target.north and target.east');
    }

    const horizontal = Math.hypot(north, east);
    const bearing = horizontal > 1e-9 ? normalizeAzimuth(Math.atan2(east, north) * R2D) : (given ?? 0);
    if (given === undefined) return { azimuth: bearing, distance: horizontal };

    const along = north * Math.cos(given * D2R$2) + east * Math.sin(given * D2R$2);
    const across = Math.abs(north * Math.sin(given * D2R$2) - east * Math.cos(given * D2R$2));
    if (across > tolerance || along < -tolerance) {
      throw new Error(`TrajectoryDesigner: azimuth ${given}° misses the target; the bearing to it is ${bearing.toFixed(2)}°`);
    }
    return { azimuth: given, distance: Math.max(0, along) };
  }

  /**
   * @private
   * Build radius R, then hold inclination θ and hold length L such that
   *   horizontal = R(1 − cos θ) + L sin θ
   *   vertical   = R sin θ + L cos θ      (below the kick-off point)
   */
  _solve(horizontal) {
    const tvd = this.target.tvd;
    if (!(this.buildRate > 0)) throw new Error('TrajectoryDesigner: buildRate must be greater than 0');
    if (!(this.mdStep > 0)) throw new Error('TrajectoryDesigner: mdStep must be greater than 0');
    if (!(this.kop >= this.surfaceMD)) throw new Error('TrajectoryDesigner: kop cannot be above surfaceMD');
    if (!Number.isFinite(tvd)) throw new Error('TrajectoryDesigner: target.tvd is required');

    const vertical = tvd - (this.kop - this.surfaceMD);
    if (!(vertical > 0)) throw new Error('TrajectoryDesigner: the target TVD must be deeper than the kick-off point');

    const radius = 30 / (this.buildRate * D2R$2);
    const reach = Math.hypot(radius - horizontal, vertical);
    if (reach < radius - 1e-9) {
      throw new Error('TrajectoryDesigner: the target cannot be reached; increase buildRate or use a shallower kop');
    }
    const theta = Math.atan2(vertical, radius - horizontal) - Math.acos(Math.min(1, radius / reach));
    const holdInc = Math.max(0, theta * R2D);
    if (holdInc > this.maxInc + 1e-6) {
      throw new Error(`TrajectoryDesigner: the target needs ${holdInc.toFixed(2)}° inclination, above maxInc ${this.maxInc}°`);
    }
    const holdLength = Math.sqrt(Math.max(0, reach * reach - radius * radius));
    return { holdInc, holdLength };
  }
}

/**
 * @module SegmentBuilder
 * @description Fluent API for building trajectories segment-by-segment.
 * Each method appends a segment and returns `this` for chaining.
 *
 * @example
 * const survey = new SegmentBuilder({ azimuth: 45, mdStep: 5 })
 *   .vertical(500)
 *   .build(30, 3)
 *   .hold(400)
 *   .build(60, 3)
 *   .hold(800)
 *   .toSurvey({ name: 'My Well', vsAzimuth: 45 });
 */


const VERTICAL = 1e-6;   // inclination (°) below which the azimuth has no effect

class SegmentBuilder {
  /**
   * @param {Object} [options]
   * @param {number} [options.azimuth=0]  - Default drilling azimuth (°)
   * @param {number} [options.mdStep=10]  - MD increment for generated stations
   * @param {number} [options.startMD=0]  - Starting MD
   */
  constructor(options = {}) {
    this._mdStep = options.mdStep ?? 10;
    if (!(this._mdStep > 0)) throw new Error('SegmentBuilder: mdStep must be greater than 0');
    this._stations = [];
    this._currentMD  = options.startMD ?? 0;
    this._currentInc = 0;
    this._currentAzi = normalizeAzimuth(options.azimuth ?? 0);

    // Seed first station
    this._push(this._currentMD, 0, this._currentAzi);
  }

  // ───────────────── Segment methods ─────────────────

  /**
   * Drill vertically for `length` MD units. The well must already be vertical.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  vertical(length) {
    if (this._currentInc > VERTICAL) {
      throw new Error(`SegmentBuilder.vertical: the well is at ${this._currentInc}°; use drop(0, rate) first`);
    }
    return this.hold(length);
  }

  /**
   * Curve from the current orientation to `targetInc` (and `azimuth`, if given) along one
   * circular arc whose dogleg severity equals `buildRate`. From vertical, the new azimuth
   * applies from the kick-off point.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} buildRate  - Dogleg severity of the arc (°/30 units)
   * @param {number} [azimuth]  - Final azimuth (°)
   * @returns {SegmentBuilder}
   */
  build(targetInc, buildRate, azimuth) {
    if (!(buildRate > 0)) throw new Error('SegmentBuilder.build: buildRate must be > 0');
    if (!(targetInc >= 0 && targetInc <= 180)) {
      throw new Error('SegmentBuilder.build: targetInc must be within 0–180°');
    }
    const azi = azimuth === undefined ? this._currentAzi : normalizeAzimuth(azimuth);

    if (this._currentInc <= VERTICAL) {
      // A vertical station may take any azimuth without moving the path
      this._currentAzi = azi;
      this._stations[this._stations.length - 1].azi = azi;
    }

    const angle = dogleg(this._currentInc, this._currentAzi, targetInc, azi);
    if (angle > 179) throw new Error('SegmentBuilder.build: the change of direction is too close to 180°');
    if (angle >= 0.001) {
      const start = this._currentMD;
      const length = angle / buildRate * 30;
      const t1 = tangent(this._currentInc, this._currentAzi), t2 = tangent(targetInc, azi);
      const steps = Math.ceil(length / this._mdStep - 1e-9);
      for (let i = 1; i < steps; i++) {
        const o = orientation(slerp(t1, t2, i / steps), azi);
        this._push(start + length * i / steps, o.inc, o.azi);
      }
      this._push(start + length, targetInc, azi);
      this._currentMD = start + length;
    }
    this._currentInc = targetInc;
    this._currentAzi = azi;
    return this;
  }

  /**
   * Drop inclination from current angle to `targetInc` at `dropRate` (°/30 units).
   * Syntactic alias for build() with a decreasing inclination.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} dropRate   - Drop rate (°/30 units, positive value)
   * @param {number} [azimuth]
   * @returns {SegmentBuilder}
   */
  drop(targetInc, dropRate, azimuth) {
    return this.build(targetInc, dropRate, azimuth);
  }

  /**
   * Hold current inclination and azimuth for `length` MD units.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  hold(length) {
    if (!(length >= 0)) throw new Error('SegmentBuilder: segment length must be 0 or more');
    if (length === 0) return this;
    const start = this._currentMD;
    const steps = Math.ceil(length / this._mdStep - 1e-9);
    for (let i = 1; i <= steps; i++) {
      this._push(start + length * i / steps, this._currentInc, this._currentAzi);
    }
    this._currentMD = start + length;
    return this;
  }

  /**
   * Turn azimuth from current to `targetAzi` (shortest way) while holding inclination.
   * `turnRate` is the rate of azimuth change; the dogleg severity is lower, by roughly
   * a factor sin(inclination).
   * @param {number} targetAzi  - Final azimuth (°)
   * @param {number} turnRate   - Azimuth change (°/30 units)
   * @returns {SegmentBuilder}
   */
  turn(targetAzi, turnRate) {
    if (!(turnRate > 0)) throw new Error('SegmentBuilder.turn: turnRate must be > 0');
    const delta = _aziDelta(this._currentAzi, targetAzi);
    if (Math.abs(delta) < 0.001) return this;
    const start = this._currentMD;
    const from = this._currentAzi;
    const length = Math.abs(delta) / turnRate * 30;
    const steps = Math.ceil(length / this._mdStep - 1e-9);
    for (let i = 1; i <= steps; i++) {
      this._push(start + length * i / steps, this._currentInc, from + delta * i / steps);
    }
    this._currentMD  = start + length;
    this._currentAzi = normalizeAzimuth(targetAzi);
    return this;
  }

  /**
   * Add a single raw station (override everything).
   * @param {number} md
   * @param {number} inc
   * @param {number} azi
   * @returns {SegmentBuilder}
   */
  station(md, inc, azi) {
    if (!(md > this._currentMD)) throw new Error('SegmentBuilder.station: MD must be increasing');
    this._push(md, inc, azi);
    this._currentMD  = md;
    this._currentInc = inc;
    this._currentAzi = normalizeAzimuth(azi);
    return this;
  }

  // ───────────────── Output ─────────────────

  /**
   * Return the raw station array.
   * @returns {Array<{md:number, inc:number, azi:number}>}
   */
  getStations() {
    return this._stations.map(s => ({ ...s }));
  }

  /**
   * Build and return a Survey.
   * @param {Object} [options] - Survey constructor options
   * @returns {Survey}
   */
  toSurvey(options = {}) {
    const s = new Survey(options);
    s.setStations(this._stations);
    return s;
  }

  // ───────────────── Internal ─────────────────

  _push(md, inc, azi) {
    this._stations.push({ md, inc, azi: normalizeAzimuth(azi) });
  }
}

/** Shortest-arc azimuth delta (signed, -180 to +180). */
function _aziDelta(from, to) {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}

/**
 * @module Closest
 * @description Closest point of a trajectory to a position, searched along the whole
 * path (not only at survey stations).
 */


/** Stations plus arc points no more than `spacing` of measured depth apart. */
function densify(results, spacing) {
  const out = [];
  for (let i = 0; i < results.length; i++) {
    if (i > 0) {
      const a = results[i - 1], b = results[i];
      const n = Math.ceil((b.md - a.md) / spacing);
      for (let j = 1; j < n; j++) out.push(atMD(results, a.md + (b.md - a.md) * j / n));
    }
    out.push(results[i]);
  }
  return out;
}

/**
 * Prepare a trajectory for repeated closest-point searches.
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} [spacing=2] - measured-depth spacing of the search path
 */
function prepareTrajectory(results, spacing = 2) {
  return { results, path: densify(results, spacing) };
}

/**
 * @param {{ results:Array, path:Array }} trajectory - from prepareTrajectory()
 * @param {{ north:number, east:number, tvd:number }} p
 * @returns {{ md:number, distance:number, point:import('./MinCurvature.js').SurveyResult }}
 */
function closestOnTrajectory(trajectory, p) {
  const { path, results } = trajectory;
  let best = Infinity, bestMD = path[0].md;

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const dn = b.north - a.north, de = b.east - a.east, dv = b.tvd - a.tvd;
    const wn = p.north - a.north, we = p.east - a.east, wv = p.tvd - a.tvd;
    const len2 = dn * dn + de * de + dv * dv;
    let t = len2 > 0 ? (wn * dn + we * de + wv * dv) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const x = wn - t * dn, y = we - t * de, z = wv - t * dv;
    const d2 = x * x + y * y + z * z;
    if (d2 < best) { best = d2; bestMD = a.md + t * (b.md - a.md); }
  }

  const point = path.length > 1 ? atMD(results, bestMD) : { ...path[0] };
  const distance = Math.hypot(point.north - p.north, point.east - p.east, point.tvd - p.tvd);
  return { md: point.md, distance, point };
}

/**
 * @module AntiCollision
 * @description Anti-collision screening: closest approach between a design well and
 * offset wells, separation factor, and a simplified positional uncertainty estimate.
 *
 *     SF = D / (rD + rO + k · (uD + uO))
 *
 *   D        centre-to-centre distance from a design-well point to the closest point
 *            of the offset well
 *   rD, rO   borehole radii
 *   uD, uO   positional uncertainty radii (see uncertaintyRadius)
 *   k        multiplier on the uncertainty radii
 *
 * This is a screening calculation. The uncertainty model is NOT the ISCWSA error
 * model and the results are not verified against certified anti-collision software.
 *
 * Design and offset wells must share one coordinate system. Position each well with
 * the Survey `origin` option. Defaults are in metres.
 */


const D2R$1 = Math.PI / 180;

/**
 * @typedef {Object} OffsetWell
 * @property {string} name
 * @property {import('../core/MinCurvature.js').SurveyResult[]} results - Survey.getAll()
 * @property {number} [radius] - Borehole radius
 */

/**
 * @typedef {Object} AntiCollisionOptions
 * @property {number}  [designRadius=0.15]   - Design borehole radius
 * @property {number}  [offsetRadius=0.15]   - Radius for offsets without their own `radius`
 * @property {boolean} [useUncertainty=true] - Include the uncertainty radii in SF
 * @property {number}  [k=1]                 - Multiplier on the uncertainty radii
 * @property {{depthFactor?:number, incError?:number, aziError?:number}} [mwdErrors]
 * @property {number}  [warningSF=1.5]       - Status WARNING below this SF
 * @property {number}  [criticalSF=1]        - Status CRITICAL below this SF
 * @property {number}  [designStep=5]        - MD spacing of evaluation points on the design well
 * @property {number}  [pathStep=2]          - MD spacing of the offset search path
 * @property {boolean} [useIscwsa]           - Deprecated. Forces uncertainty on and copies `sf`
 *                                             to `sfIscwsa`.
 */

/**
 * @typedef {Object} AntiCollisionRecord
 * @property {number}  designMD    - Measured depth on the design well
 * @property {number}  offsetMD    - Measured depth of the closest point on the offset well
 * @property {number}  distance    - Centre-to-centre distance
 * @property {number}  sf          - Separation factor
 * @property {number}  uDesign     - Uncertainty radius at the design point (0 if not used)
 * @property {number}  uOffset     - Uncertainty radius at the offset point (0 if not used)
 * @property {'SAFE'|'WARNING'|'CRITICAL'} status
 * @property {boolean} atOffsetEnd - The closest point is an end of the offset survey: the real
 *                                   well may come closer outside the surveyed interval
 * @property {boolean} isMinimum   - A local minimum of distance or SF
 * @property {string}  wellName
 */

/**
 * Screen the design well against every offset well.
 *
 * The design well is evaluated every `designStep` of measured depth and at each of its
 * stations; the closest point is searched along the whole offset path; every local
 * minimum of distance and of SF is then refined between the evaluation points.
 * Nothing is extrapolated beyond a survey.
 *
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @param {AntiCollisionOptions} [options]
 * @returns {AntiCollisionRecord[]} grouped by offset well, in design-MD order
 */
function scanAntiCollision(designSurvey, offsetWells, options = {}) {
  const p = _parameters(options);
  const design = designSurvey.getAll();
  if (design.length === 0) return [];
  const mds = densify(design, p.designStep).map(r => r.md);

  const records = [];
  offsetWells.forEach((well, i) => {
    const offset = _prepareOffset(well, i, p);
    const evaluate = md => _evaluate(design, offset, md, p);
    const samples = mds.map(evaluate);
    const refined = [];

    for (const key of ['distance', 'sf']) {
      for (let j = 0; j < samples.length; j++) {
        const here = samples[j][key];
        const before = j > 0 ? samples[j - 1][key] : Infinity;
        const after = j < samples.length - 1 ? samples[j + 1][key] : Infinity;
        if (!(here <= before && here < after - 1e-9)) continue;   // ignore rounding noise
        const found = _goldenMinimum(evaluate, key,
          mds[Math.max(0, j - 1)], mds[Math.min(mds.length - 1, j + 1)]);
        if (found[key] < here - 1e-9) { found.isMinimum = true; refined.push(found); }
        else samples[j].isMinimum = true;
      }
    }

    const all = samples.concat(refined).sort((a, b) => a.designMD - b.designMD);
    for (const record of all) records.push(record);
  });
  return records;
}

/**
 * The lowest separation factor between the design well and any offset.
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @param {AntiCollisionOptions} [options]
 * @returns {{ sf:number, record:AntiCollisionRecord|null }}
 */
function minSeparationFactor(designSurvey, offsetWells, options = {}) {
  let record = null;
  for (const r of scanAntiCollision(designSurvey, offsetWells, options)) {
    if (!record || r.sf < record.sf) record = r;
  }
  return { sf: record ? record.sf : Infinity, record };
}

/**
 * Simplified positional uncertainty radius: root-sum-square of a depth term, an
 * inclination term and an azimuth term, each growing with measured depth.
 * This is NOT the ISCWSA error model.
 *
 * @param {{ md:number, inc:number }} result
 * @param {Object} [errors]
 * @param {number} [errors.depthFactor=0.0035] - Depth error per unit of MD
 * @param {number} [errors.incError=0.2]       - Inclination error (°)
 * @param {number} [errors.aziError=0.5]       - Azimuth error (°)
 * @returns {number}
 */
function uncertaintyRadius(result, errors = {}) {
  const { depthFactor = 0.0035, incError = 0.2, aziError = 0.5 } = errors;
  const { md, inc } = result;
  if (!Number.isFinite(md) || !Number.isFinite(inc)) {
    throw new Error('uncertaintyRadius: result needs numeric md and inc');
  }
  return Math.hypot(
    depthFactor * md,
    incError * D2R$1 * md,
    aziError * D2R$1 * md * Math.sin(inc * D2R$1)
  );
}

/**
 * Separation factor between two survey points (see the formula at the top of this module).
 * @param {import('../core/MinCurvature.js').SurveyResult} a
 * @param {import('../core/MinCurvature.js').SurveyResult} b
 * @param {number} [radiusA=0.15]
 * @param {number} [radiusB=0.15]
 * @param {{ useUncertainty?:boolean, k?:number, mwdErrors?:Object }} [options]
 * @returns {number}
 */
function separationFactor(a, b, radiusA = 0.15, radiusB = 0.15, options = {}) {
  const { useUncertainty = true, k = 1, mwdErrors } = options;
  const uncertainty = useUncertainty
    ? k * (uncertaintyRadius(a, mwdErrors) + uncertaintyRadius(b, mwdErrors))
    : 0;
  const distance = Math.hypot(a.north - b.north, a.east - b.east, a.tvd - b.tvd);
  return _ratio(distance, radiusA + radiusB + uncertainty);
}

/**
 * Closest distance to each offset well at every design station.
 * Records are per station; use scanAntiCollision() to find the true minima.
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @param {{ pathStep?:number }} [options]
 * @returns {Array<{ md:number, distances:Object<string, number> }>}
 */
function distanceProfile(designSurvey, offsetWells, options = {}) {
  const p = _parameters(options);
  const used = new Set();
  const offsets = offsetWells.map((well, i) => {
    const offset = _prepareOffset(well, i, p);
    let name = offset.name;
    for (let n = 2; used.has(name); n++) name = `${offset.name} (${n})`;
    used.add(name);
    return { ...offset, name };
  });

  return designSurvey.getAll().map(r => ({
    md: r.md,
    distances: Object.fromEntries(
      offsets.map(o => [o.name, closestOnTrajectory(o.trajectory, r).distance])
    )
  }));
}

// ─────────────────── Internal ───────────────────

function _parameters(options) {
  const p = {
    designRadius: 0.15, offsetRadius: 0.15, useUncertainty: true, k: 1,
    warningSF: 1.5, criticalSF: 1, designStep: 5, pathStep: 2,
    ...options
  };
  if (p.useIscwsa) p.useUncertainty = true;
  for (const key of ['designRadius', 'offsetRadius', 'k', 'warningSF', 'criticalSF']) {
    if (!(Number.isFinite(p[key]) && p[key] >= 0)) {
      throw new Error(`Anti-collision: ${key} must be a number of 0 or more`);
    }
  }
  for (const key of ['designStep', 'pathStep']) {
    if (!(Number.isFinite(p[key]) && p[key] > 0)) {
      throw new Error(`Anti-collision: ${key} must be greater than 0`);
    }
  }
  return p;
}

function _prepareOffset(well, index, p) {
  const name = well?.name ?? `Offset ${index + 1}`;
  const results = well?.results;
  const complete = Array.isArray(results) && results.length > 0 && results.every(r =>
    ['md', 'inc', 'azi', 'north', 'east', 'tvd'].every(key => Number.isFinite(r[key])));
  // An offset that cannot be checked must never be skipped silently
  if (!complete) {
    throw new Error(`Anti-collision: offset "${name}" needs results with numeric md, inc, azi, north, east and tvd (use survey.getAll())`);
  }
  const radius = well.radius ?? p.offsetRadius;
  if (!(Number.isFinite(radius) && radius >= 0)) {
    throw new Error(`Anti-collision: offset "${name}" has an invalid radius`);
  }
  return { name, radius, trajectory: prepareTrajectory(results, p.pathStep) };
}

function _evaluate(design, offset, designMD, p) {
  const d = atMD(design, designMD);
  const c = closestOnTrajectory(offset.trajectory, d);
  const uDesign = p.useUncertainty ? uncertaintyRadius(d, p.mwdErrors) : 0;
  const uOffset = p.useUncertainty ? uncertaintyRadius(c.point, p.mwdErrors) : 0;
  const sf = _ratio(c.distance, p.designRadius + offset.radius + p.k * (uDesign + uOffset));

  const results = offset.trajectory.results;
  const start = results[0].md, end = results[results.length - 1].md;
  const atOffsetEnd = c.distance > 0 && (c.md >= end - 0.5 || (start > 0.5 && c.md <= start + 0.5));

  const record = {
    designMD: d.md, offsetMD: c.md, distance: c.distance, sf, uDesign, uOffset,
    status: sf < p.criticalSF ? 'CRITICAL' : sf < p.warningSF ? 'WARNING' : 'SAFE',
    atOffsetEnd, isMinimum: false, wellName: offset.name
  };
  if (p.useIscwsa) record.sfIscwsa = sf;
  return record;
}

/** Golden-section search for the smallest record[key] between two design depths. */
function _goldenMinimum(evaluate, key, lo, hi) {
  const g = (Math.sqrt(5) - 1) / 2;
  let a = lo, b = hi;
  let c = evaluate(b - g * (b - a)), d = evaluate(a + g * (b - a));
  for (let i = 0; i < 28; i++) {
    if (c[key] < d[key]) { b = d.designMD; d = c; c = evaluate(b - g * (b - a)); }
    else { a = c.designMD; c = d; d = evaluate(a + g * (b - a)); }
  }
  return c[key] < d[key] ? c : d;
}

function _ratio(distance, denominator) {
  if (denominator > 0) return distance / denominator;
  return distance > 0 ? Infinity : 0;
}

/**
 * @module Optimizer
 * @description Multi-objective Pareto optimization for well trajectory design.
 * Minimizes: measured depth (MD), tortuosity (total dogleg), and collision risk (proximity to offset wells).
 * Returns the full Pareto front plus the knee-point (balanced trade-off via Chebyshev distance).
 */


/**
 * @typedef {Object} DesignCandidate
 * @property {import('../core/Survey.js').Survey} survey   - Computed survey
 * @property {number} md          - Total measured depth
 * @property {number} tortuosity  - Sum of dogleg angles (°)
 * @property {number} collision   - Sum over offsets of 1 / minimum separation factor
 *                                 (0 = no offsets, higher = worse)
 * @property {Object} params      - Design parameters that produced this candidate
 */

/**
 * @typedef {Object} OptimizerOptions
 * @property {Object} baseOptions         - Base TrajectoryDesigner options (target, azimuth, etc.)
 * @property {number[]} buildRates        - Build rate samples to try (°/30m)
 * @property {number[]} kopValues         - KOP depth samples to try
 * @property {number[]} [azimuthValues]   - Azimuth perturbations around base azimuth
 * @property {Array<import('../analysis/AntiCollision.js').OffsetWell>} [offsetWells]
 * @property {import('../analysis/AntiCollision.js').AntiCollisionOptions} [antiCollision]
 * @property {number[]} [weights]         - Objective weights [wMD, wTortuosity, wCollision], default [1,1,1]
 */

class Optimizer {
  /**
   * @param {OptimizerOptions} options
   */
  constructor(options = {}) {
    this.baseOptions   = options.baseOptions   ?? {};
    this.buildRates    = options.buildRates    ?? [2, 3, 4, 5];
    this.kopValues     = options.kopValues     ?? [300, 500, 700, 1000];
    this.azimuthValues = options.azimuthValues ?? [this.baseOptions.azimuth];
    this.offsetWells   = options.offsetWells   ?? [];
    this.antiCollision = options.antiCollision ?? {};
    this.weights       = options.weights       ?? [1, 1, 1];
  }

  /**
   * Run the optimization. Returns Pareto front + knee-point.
   * @returns {{ front: DesignCandidate[], knee: DesignCandidate, all: DesignCandidate[] }}
   */
  run() {
    const all = this._generateCandidates();
    if (all.length === 0) {
      const reason = this._lastError ? `: ${this._lastError.message}` : '';
      throw new Error(`Optimizer: no valid candidates generated${reason}`);
    }

    const front = paretoFront(all);
    const knee  = selectKnee(front, this.weights);

    return { front, knee, all };
  }

  /** @private */
  _generateCandidates() {
    const candidates = [];

    for (const kop of this.kopValues) {
      for (const buildRate of this.buildRates) {
        for (const azimuth of this.azimuthValues) {
          let survey;
          try {
            survey = new TrajectoryDesigner({ ...this.baseOptions, kop, buildRate, azimuth }).design();
          } catch (error) {
            this._lastError = error;   // this combination cannot reach the target
            continue;
          }
          const stats = survey.stats();
          if (!stats) continue;

          candidates.push({
            survey,
            md:         stats.totalMD,
            tortuosity: stats.totalTortuosity,
            collision:  this._collisionScore(survey),
            params: { kop, buildRate, azimuth: azimuth ?? survey.get(0).azi }
          });
        }
      }
    }

    return candidates;
  }

  /** Collision risk: sum of 1 / minimum SF over the offset wells. */
  _collisionScore(survey) {
    return this.offsetWells.reduce((score, well) => {
      const { sf } = minSeparationFactor(survey, [well], this.antiCollision);
      return score + 1 / Math.max(sf, 1e-6);
    }, 0);
  }
}

// ──────────────────────────── Pareto utilities ────────────────────────────

/**
 * Extract the Pareto-optimal (non-dominated) set from a list of candidates.
 * Minimizing all three objectives: md, tortuosity, collision.
 * @param {DesignCandidate[]} candidates
 * @returns {DesignCandidate[]}
 */
function paretoFront(candidates) {
  return candidates.filter((c, i) =>
    !candidates.some((other, j) => i !== j && _dominates(other, c))
  );
}

/**
 * Select the knee-point from a Pareto front using normalized Chebyshev distance
 * to the utopia point (the best possible value for each objective independently).
 * @param {DesignCandidate[]} front
 * @param {number[]} [weights=[1,1,1]]  - Relative importance of [md, tortuosity, collision]
 * @returns {DesignCandidate}
 */
function selectKnee(front, weights = [1, 1, 1]) {
  if (front.length === 0) throw new Error('selectKnee: empty Pareto front');
  if (front.length === 1) return front[0];

  const objs = front.map(c => [c.md, c.tortuosity, c.collision]);
  const nObj = 3;

  // Utopia point: min of each objective across the front
  const utopia = Array.from({ length: nObj }, (_, k) => Math.min(...objs.map(o => o[k])));
  const nadir  = Array.from({ length: nObj }, (_, k) => Math.max(...objs.map(o => o[k])));

  const range = nadir.map((n, k) => n - utopia[k] || 1);
  const w = weights.map(wi => wi / weights.reduce((a, b) => a + b, 0));

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < front.length; i++) {
    // Normalized weighted Chebyshev distance to utopia
    const dist = Math.max(...objs[i].map((v, k) => w[k] * (v - utopia[k]) / range[k]));
    if (dist < bestDist) { bestDist = dist; bestIdx = i; }
  }

  return front[bestIdx];
}

// ──────────────────────────── Helpers ────────────────────────────

function _dominates(a, b) {
  // a dominates b if a is no worse in all objectives and strictly better in at least one
  return a.md <= b.md && a.tortuosity <= b.tortuosity && a.collision <= b.collision &&
    (a.md < b.md || a.tortuosity < b.tortuosity || a.collision < b.collision);
}

/**
 * @module Comparison
 * @description Survey vs plan comparison — quantify lateral, vertical, and
 * along-hole deviations between a measured survey and a planned trajectory.
 */


const D2R = Math.PI / 180;

/**
 * Compare every station in `actual` against the corresponding point on `plan`.
 * Plan is interpolated at each actual MD using the plan Survey's `atMD()`.
 *
 * @param {import('../core/Survey.js').Survey} actualSurvey  - Measured (as-drilled) survey
 * @param {import('../core/Survey.js').Survey} planSurvey    - Planned trajectory
 * @returns {ComparisonResult[]}
 */
function compareSurveys(actualSurvey, planSurvey) {
  const actualResults = actualSurvey.getAll();
  return actualResults.map(actual => {
    const plan = planSurvey.atMD(actual.md);
    if (!plan) return null;
    return comparePoints(actual, plan);
  }).filter(Boolean);
}

/**
 * Compare a single actual point against a plan point.
 * All directional components are projected relative to the plan azimuth.
 *
 * @param {import('../core/MinCurvature.js').SurveyResult} actual
 * @param {import('../core/MinCurvature.js').SurveyResult} plan
 * @returns {ComparisonResult}
 */
function comparePoints(actual, plan) {
  const dn = actual.north - plan.north;
  const de = actual.east  - plan.east;
  const dv = actual.tvd   - plan.tvd;

  // Plan azimuth unit vector (horizontal)
  const planAziRad = plan.azi * D2R;
  const ax = Math.sin(planAziRad);  // east component of plan direction
  const ay = Math.cos(planAziRad);  // north component of plan direction

  // Project horizontal offset onto plan azimuth (ahead/behind) and perpendicular (left/right)
  const aheadBehind =  de * ax + dn * ay;   // dot product with plan direction
  const leftRight   =  de * ay - dn * ax;   // cross product (right-hand rule: + = right)

  // Above/below: actual TVD smaller = shallower = above
  const aboveBelow = -(dv);  // + = above (smaller TVD), - = below (larger TVD)

  // Centre-to-centre distances
  const horizontal = Math.sqrt(dn * dn + de * de);
  const ctc = Math.sqrt(dn * dn + de * de + dv * dv);

  return {
    md:          actual.md,
    tvd:         actual.tvd,
    leftRight,
    aboveBelow,
    aheadBehind,
    ctc,
    horizontal,
    plan,
    actual,
    extrapolated: Boolean(plan.extrapolated)
  };
}

/**
 * Find the closest point on the plan trajectory (anywhere along it, not only at
 * stations) to a given 3D position.
 * @param {import('../core/Survey.js').Survey} planSurvey
 * @param {{ north:number, east:number, tvd:number }} point
 * @returns {{ md:number, distance:number, point: import('../core/MinCurvature.js').SurveyResult }}
 */
function closestPlanPoint(planSurvey, point) {
  const planResults = planSurvey.getAll();
  if (planResults.length === 0) return { md: 0, distance: Infinity, point: undefined };
  return closestOnTrajectory(prepareTrajectory(planResults), point);
}

/**
 * Compute landing accuracy: difference between actual TD and target.
 * @param {import('../core/Survey.js').Survey} actualSurvey
 * @param {{ tvd:number, north:number, east:number }} target
 * @returns {{ tvdError:number, northError:number, eastError:number, horizontalError:number, totalError:number }}
 */
function landingAccuracy(actualSurvey, target) {
  const last = actualSurvey.get(-1);
  if (!last) return null;

  const tvdError   = last.tvd   - target.tvd;
  const northError = last.north - target.north;
  const eastError  = last.east  - target.east;
  const horizontalError = Math.sqrt(northError * northError + eastError * eastError);
  const totalError = Math.sqrt(northError * northError + eastError * eastError + tvdError * tvdError);

  return { tvdError, northError, eastError, horizontalError, totalError };
}

/**
 * @module Constraints
 * @description Validate a computed survey against engineering constraints.
 * Returns a list of violations with location and severity.
 */

/**
 * @typedef {Object} ConstraintViolation
 * @property {string}  type      - Violation type identifier
 * @property {string}  message   - Human-readable description
 * @property {number}  md        - Measured depth of violation
 * @property {number}  value     - Actual value at violation
 * @property {number}  limit     - The constraint limit that was exceeded
 * @property {'error'|'warning'} severity
 */

/**
 * @typedef {Object} ConstraintSet
 * @property {number}  [maxDLS]          - Max dogleg severity (°/30m), default none
 * @property {number}  [maxInc]          - Max inclination (°), default 90
 * @property {number}  [minInc]          - Min inclination (°), default 0
 * @property {number}  [maxBuildRate]    - Max rate of inclination increase (°/30m)
 * @property {number}  [maxDropRate]     - Max rate of inclination decrease (°/30m)
 * @property {number}  [maxMD]           - Max allowed measured depth
 * @property {number}  [targetTVD]       - Expected target TVD
 * @property {number}  [targetNorth]     - Expected target northing. With neither northing nor
 * @property {number}  [targetEast]      -   easting, only the TVD of the last station is checked
 * @property {number}  [targetTolerance] - Acceptable miss distance (default 10)
 * @property {number}  [warnDLS]         - Warning threshold for DLS
 */

/**
 * Validate a survey against a constraint set.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {ConstraintSet} constraints
 * @returns {ConstraintViolation[]} Array of violations (empty = all good)
 */
function validate(survey, constraints = {}) {
  const results = survey.getAll();
  const violations = [];

  if (results.length < 2) return violations;

  const {
    maxDLS, warnDLS, maxInc = 90, minInc = 0,
    maxBuildRate, maxDropRate, maxMD,
    targetTVD, targetNorth, targetEast, targetTolerance = 10
  } = constraints;
  const EPS = 1e-6;   // ignore floating-point noise on a value sitting exactly on a limit

  for (const r of results) {
    // DLS check
    if (maxDLS !== undefined && r.dls > maxDLS + EPS) {
      violations.push({
        type: 'MAX_DLS', severity: 'error',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds limit of ${maxDLS}°/30m`,
        md: r.md, value: r.dls, limit: maxDLS
      });
    } else if (warnDLS !== undefined && r.dls > warnDLS + EPS) {
      violations.push({
        type: 'WARN_DLS', severity: 'warning',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds warning threshold of ${warnDLS}°/30m`,
        md: r.md, value: r.dls, limit: warnDLS
      });
    }

    // Inclination checks
    if (r.inc > maxInc + EPS) {
      violations.push({
        type: 'MAX_INC', severity: 'error',
        message: `Inclination ${r.inc.toFixed(2)}° exceeds maximum of ${maxInc}°`,
        md: r.md, value: r.inc, limit: maxInc
      });
    }
    if (r.inc < minInc - EPS) {
      violations.push({
        type: 'MIN_INC', severity: 'error',
        message: `Inclination ${r.inc.toFixed(2)}° below minimum of ${minInc}°`,
        md: r.md, value: r.inc, limit: minInc
      });
    }
  }

  // Max MD check
  if (maxMD !== undefined) {
    const last = results[results.length - 1];
    if (last.md > maxMD) {
      violations.push({
        type: 'MAX_MD', severity: 'error',
        message: `Total MD ${last.md.toFixed(1)} exceeds limit of ${maxMD}`,
        md: last.md, value: last.md, limit: maxMD
      });
    }
  }

  // Build/drop rate checks (per segment, inclination change only)
  if (maxBuildRate !== undefined || maxDropRate !== undefined) {
    for (let i = 1; i < results.length; i++) {
      const r0 = results[i - 1], r1 = results[i];
      if (!(r1.md > r0.md)) continue;
      const rate = (r1.inc - r0.inc) / (r1.md - r0.md) * 30;

      if (maxBuildRate !== undefined && rate > maxBuildRate + EPS) {
        violations.push({
          type: 'MAX_BUILD_RATE', severity: 'error',
          message: `Build rate ${rate.toFixed(2)}°/30m exceeds limit of ${maxBuildRate}°/30m at MD ${r1.md}`,
          md: r1.md, value: rate, limit: maxBuildRate
        });
      }
      if (maxDropRate !== undefined && -rate > maxDropRate + EPS) {
        violations.push({
          type: 'MAX_DROP_RATE', severity: 'error',
          message: `Drop rate ${(-rate).toFixed(2)}°/30m exceeds limit of ${maxDropRate}°/30m at MD ${r1.md}`,
          md: r1.md, value: -rate, limit: maxDropRate
        });
      }
    }
  }

  // Landing target check
  if (targetTVD !== undefined) {
    const last = results[results.length - 1];
    const horizontal = targetNorth !== undefined || targetEast !== undefined;
    const dn = horizontal ? last.north - (targetNorth ?? 0) : 0;
    const de = horizontal ? last.east  - (targetEast  ?? 0) : 0;
    const miss = Math.hypot(dn, de, last.tvd - targetTVD);

    if (miss > targetTolerance) {
      violations.push({
        type: 'TARGET_MISS', severity: 'error',
        message: `Well TD misses target by ${miss.toFixed(1)} (tolerance: ${targetTolerance})`,
        md: last.md, value: miss, limit: targetTolerance
      });
    }
  }

  return violations;
}

/**
 * Quick pass/fail check — returns true if the survey satisfies all constraints.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {ConstraintSet} constraints
 * @returns {boolean}
 */
function passes(survey, constraints) {
  return validate(survey, constraints).filter(v => v.severity === 'error').length === 0;
}

/**
 * Summarize violations into a compact report string.
 * @param {ConstraintViolation[]} violations
 * @returns {string}
 */
function summarize(violations) {
  if (violations.length === 0) return 'All constraints satisfied.';
  const errors   = violations.filter(v => v.severity === 'error').length;
  const warnings = violations.filter(v => v.severity === 'warning').length;
  const lines = [`${errors} error(s), ${warnings} warning(s):`];
  violations.forEach(v => lines.push(`  [${v.severity.toUpperCase()}] MD ${v.md}: ${v.message}`));
  return lines.join('\n');
}

/**
 * @module Parser
 * @description Parse structured survey input from JSON or CSV.
 * Supports multiple column name conventions and LAS-style headers.
 */


/**
 * Parse survey data from any supported format.
 * Auto-detects format from string content or object shape.
 *
 * @param {string|Object|Array} input
 * @param {Object} [options] - Survey constructor options
 * @returns {Survey}
 */
function parse(input, options = {}) {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return parseJSON(trimmed, options);
    }
    return parseCSV(trimmed, options);
  }
  if (Array.isArray(input) || (typeof input === 'object' && input !== null)) {
    return Survey.fromJSON(input, options);
  }
  throw new Error('Parser: unsupported input type');
}

/**
 * Parse CSV text into a Survey.
 * Accepts comma or tab-separated, auto-detects column names.
 * Supported column aliases:
 *   MD:  "md", "measured depth", "measdepth", "depth"
 *   INC: "inc", "inclination", "incl", "deviation"
 *   AZI: "azi", "azimuth", "az", "azim", "direction"
 *
 * @param {string} text
 * @param {Object} [options]
 * @returns {Survey}
 */
function parseCSV(text, options = {}) {
  return Survey.fromCSV(text, options);
}

/**
 * Parse a JSON string or plain object into a Survey.
 * Accepts:
 *   - Array of stations: [{md, inc, azi}, ...]
 *   - Object with `stations` array (full Survey.toJSON() output)
 *
 * @param {string|Object|Array} input
 * @param {Object} [options]
 * @returns {Survey}
 */
function parseJSON(input, options = {}) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  return Survey.fromJSON(data, options);
}

/**
 * Parse a LAS 2.0 file string. Extracts DEPT/DEPTH, INC, AZI curves.
 * Returns a Survey with metadata from the ~W (well) section if present.
 *
 * @param {string} text - Full LAS 2.0 file content
 * @param {Object} [options]
 * @returns {Survey}
 */
function parseLAS(text, options = {}) {
  const lines  = text.split(/\r?\n/);
  const curveNames = [];
  let inCurve = false, inData = false;
  const dataLines = [];
  let nullValue = -999.25;
  let inWell = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('~')) {
      const section = trimmed.charAt(1).toUpperCase();
      inWell = section === 'W'; inCurve = section === 'C'; inData = section === 'A';
      continue;
    }

    if (inWell) {
      const match = trimmed.match(/^NULL\s*\.\S*\s+(-?[\d.]+)/i);
      if (match) nullValue = Number(match[1]);
    } else if (inCurve) {
      const name = trimmed.split(/[\s.]/)[0].toUpperCase();
      if (name) curveNames.push(name);
    } else if (inData) {
      if (trimmed) dataLines.push(trimmed);
    }
  }

  if (curveNames.length === 0) throw new Error('parseLAS: no curve names found in ~Curves section');

  // Exact mnemonics first, then names starting with them. DIP is not inclination.
  const find = (...keys) => {
    for (const matches of [(n, k) => n === k, (n, k) => k.length > 2 && n.startsWith(k)]) {
      for (const k of keys) {
        const i = curveNames.findIndex(n => matches(n, k));
        if (i >= 0) return i;
      }
    }
    return -1;
  };

  const mdIdx  = find('DEPT', 'DEPTH', 'MD');
  const incIdx = find('INC', 'INCL', 'DEVI', 'DEV');
  const aziIdx = find('AZI', 'AZIM', 'AZ', 'HAZI', 'DIR');

  if (mdIdx < 0 || incIdx < 0 || aziIdx < 0) {
    throw new Error(`parseLAS: could not find MD/INC/AZI curves. Found: ${curveNames.join(', ')}`);
  }

  const stations = [];
  for (const line of dataLines) {
    const cols = line.trim().split(/\s+/);
    const [md, inc, azi] = [mdIdx, incIdx, aziIdx].map(i => {
      const v = Number(cols[i] ?? NaN);
      return Math.abs(v - nullValue) < 1e-6 ? NaN : v;
    });
    if (!Number.isFinite(md) || (!Number.isFinite(inc) && !Number.isFinite(azi))) continue;
    if (!Number.isFinite(inc) || !Number.isFinite(azi)) {
      throw new Error(`parseLAS: inclination or azimuth is missing at depth ${md}`);
    }
    stations.push({ md, inc, azi });
  }

  if (stations.length === 0) throw new Error('parseLAS: no valid data rows found');

  const s = new Survey(options);
  s.setStations(stations);
  return s;
}

/**
 * Parse a tab-delimited survey export. This is the same reader as parseCSV;
 * it does not read WITSML XML.
 * @param {string} text
 * @param {Object} [options]
 * @returns {Survey}
 */
function parseWITSML(text, options = {}) {
  return Survey.fromCSV(text, options);
}

/**
 * @module Reporter
 * @description Generate human-readable reports from survey data.
 * Output formats: plain text, Markdown table, CSV, JSON summary.
 */

/**
 * Generate a formatted survey table as a plain-text string.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {Object} [options]
 * @param {number}   [options.decimals=2]   - Decimal places for numeric columns
 * @param {string[]} [options.columns]      - Subset of columns to include
 * @param {string}   [options.units='m']    - Depth units label for header
 * @returns {string}
 */
function surveyTable(survey, options = {}) {
  const { decimals = 2, units = 'm', columns } = options;
  const results = survey.getAll();
  if (results.length === 0) return '(no data)';

  const allCols = [
    { key: 'md',         label: `MD (${units})` },
    { key: 'inc',        label: 'INC (°)' },
    { key: 'azi',        label: 'AZI (°)' },
    { key: 'tvd',        label: `TVD (${units})` },
    { key: 'north',      label: `NORTH (${units})` },
    { key: 'east',       label: `EAST (${units})` },
    { key: 'vs',         label: `VS (${units})` },
    { key: 'dls',        label: 'DLS (°/30m)' },
    { key: 'closure',    label: `CLOSURE (${units})` },
    { key: 'closureAzi', label: 'CLOS AZI (°)' }
  ];

  const activeCols = columns
    ? allCols.filter(c => columns.includes(c.key))
    : allCols;

  const colWidth = 12;
  const header = activeCols.map(c => c.label.padStart(colWidth)).join('  ');
  const sep    = activeCols.map(() => '-'.repeat(colWidth)).join('  ');
  const rows   = results.map(r =>
    activeCols.map(c => _fmt(r[c.key], decimals).padStart(colWidth)).join('  ')
  );

  return [
    `Survey: ${survey.name}`,
    header, sep,
    ...rows
  ].join('\n');
}

/**
 * Generate a Markdown-formatted survey table.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {Object} [options]
 * @param {number} [options.decimals=2]
 * @param {string} [options.units='m']
 * @returns {string}
 */
function surveyMarkdown(survey, options = {}) {
  const { decimals = 2, units = 'm' } = options;
  const results = survey.getAll();
  if (results.length === 0) return '*(no data)*';

  const cols = [
    ['md', `MD (${units})`], ['inc', 'INC (°)'], ['azi', 'AZI (°)'],
    ['tvd', `TVD (${units})`], ['north', `N (${units})`], ['east', `E (${units})`],
    ['vs', `VS (${units})`], ['dls', 'DLS']
  ];

  const header = `| ${cols.map(c => c[1]).join(' | ')} |`;
  const align  = `| ${cols.map(() => '---:').join(' | ')} |`;
  const rows   = results.map(r =>
    `| ${cols.map(c => _fmt(r[c[0]], decimals)).join(' | ')} |`
  );

  return [`## ${survey.name}`, '', header, align, ...rows].join('\n');
}

/**
 * Generate a trajectory statistics summary as a plain-text block.
 * @param {import('../core/Survey.js').Survey} survey
 * @returns {string}
 */
function statsSummary(survey) {
  const s = survey.stats();
  if (!s) return '(insufficient data for statistics)';

  const lines = [
    `Well: ${survey.name}`,
    '─'.repeat(40),
    `MD range:      ${_fmt(s.startMD)} – ${_fmt(s.endMD)} m  (total ${_fmt(s.totalMD)} m)`,
    `TVD range:     ${_fmt(s.startTVD)} – ${_fmt(s.endTVD)} m`,
    `Max inclination: ${_fmt(s.maxInc)}° at MD ${_fmt(s.maxIncMD)}`,
    `Max DLS:       ${_fmt(s.maxDLS)}°/30m at MD ${_fmt(s.maxDLSMD)}`,
    `Avg DLS:       ${_fmt(s.avgDLS)}°/30m`,
    `Total tortuosity: ${_fmt(s.totalTortuosity)}°`,
  ];

  if (s.kopMD !== null)     lines.push(`KOP:           MD ${_fmt(s.kopMD)}, TVD ${_fmt(s.kopTVD)}`);
  if (s.landingMD !== null) lines.push(`Landing:       MD ${_fmt(s.landingMD)}, TVD ${_fmt(s.landingTVD)}`);

  lines.push(
    `End N/E:       ${_fmt(s.endNorth)} / ${_fmt(s.endEast)}`,
    `End VS:        ${_fmt(s.endVS)}`,
    `End closure:   ${_fmt(s.endClosure)} @ ${_fmt(s.endClosureAzi)}°`
  );

  return lines.join('\n');
}

/**
 * Format comparison results as a plain-text table.
 * @param {import('../analysis/Comparison.js').ComparisonResult[]} comparisons
 * @param {Object} [options]
 * @param {number} [options.decimals=2]
 * @returns {string}
 */
function comparisonTable(comparisons, options = {}) {
  const { decimals = 2 } = options;
  const w = 10;
  const header = ['MD', 'TVD', 'L/R', 'A/B', 'Ahead', 'CTC'].map(h => h.padStart(w)).join('  ');
  const sep    = Array(6).fill('-'.repeat(w)).join('  ');
  const rows   = comparisons.map(r => [
    r.md, r.tvd, r.leftRight, r.aboveBelow, r.aheadBehind, r.ctc
  ].map(v => _fmt(v, decimals).padStart(w)).join('  '));

  return ['Plan vs Actual Comparison', header, sep, ...rows].join('\n');
}

/**
 * Export the full survey + stats as a structured JSON report object.
 * @param {import('../core/Survey.js').Survey} survey
 * @returns {Object}
 */
function jsonReport(survey) {
  return {
    ...survey.toJSON(),
    stats: survey.stats()
  };
}

function _fmt(v, dp = 2) {
  if (v == null || isNaN(v)) return '-';
  return typeof v === 'number' ? v.toFixed(dp) : String(v);
}

/**
 * @module PlotlyRenderer
 * @description 2D and 3D trajectory visualization using Plotly.js.
 * Requires `plotly.js-dist` as a peer dependency.
 *
 * @example
 * import Plotly from 'plotly.js-dist';
 * import { PlotlyRenderer } from 'welltraj';
 * const r = new PlotlyRenderer(Plotly);
 * r.plot3D('my-div', [survey1, survey2]);
 */

class PlotlyRenderer {
  /**
   * @param {Object} Plotly - The Plotly library instance (passed in to avoid bundling it)
   */
  constructor(Plotly) {
    if (!Plotly) throw new Error('PlotlyRenderer: Plotly instance is required');
    this.Plotly = Plotly;
  }

  // ──────────────── 3D Trajectory ────────────────

  /**
   * Render a 3D trajectory plot.
   * @param {string|HTMLElement} container - DOM element or element ID
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @param {string} [options.title]
   * @param {boolean} [options.showMarkers=true]
   * @param {Object} [options.layout] - Plotly layout overrides
   * @returns {Promise}
   */
  plot3D(container, surveys, options = {}) {
    const { title = '3D Well Trajectory', showMarkers = true } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter3d',
        mode: showMarkers ? 'lines+markers' : 'lines',
        name: s.name,
        x: results.map(r => r.east),
        y: results.map(r => r.north),
        z: results.map(r => -r.tvd),  // negate TVD so depth goes down
        marker: { size: 3, color: _color(i) },
        line:   { width: 4, color: _color(i) },
        hovertemplate: 'MD: %{customdata[0]:.1f}<br>TVD: %{customdata[1]:.1f}<br>INC: %{customdata[2]:.1f}°',
        customdata: results.map(r => [r.md, r.tvd, r.inc])
      };
    });

    const layout = {
      title,
      scene: {
        xaxis: { title: 'Easting' },
        yaxis: { title: 'Northing' },
        zaxis: { title: 'TVD (–)' },
        aspectmode: 'manual',
        aspectratio: { x: 1, y: 1, z: 1.5 }
      },
      margin: { l: 0, r: 0, b: 0, t: 40 },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Plan View (horizontal) ────────────────

  /**
   * Render a 2D plan view (horizontal projection: East vs North).
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotPlanView(container, surveys, options = {}) {
    const { title = 'Plan View (Horizontal)' } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: s.name,
        x: results.map(r => r.east),
        y: results.map(r => r.north),
        marker: { size: 5, color: _color(i) },
        line:   { width: 2, color: _color(i) },
        hovertemplate: 'E: %{x:.1f}<br>N: %{y:.1f}<br>MD: %{customdata:.1f}',
        customdata: results.map(r => r.md)
      };
    });

    const layout = {
      title,
      xaxis: { title: 'Easting', scaleanchor: 'y' },
      yaxis: { title: 'Northing' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Vertical Section ────────────────

  /**
   * Render a vertical section plot (VS vs TVD).
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotVerticalSection(container, surveys, options = {}) {
    const { title = 'Vertical Section' } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: s.name,
        x: results.map(r => r.vs),
        y: results.map(r => r.tvd),
        marker: { size: 5, color: _color(i) },
        line:   { width: 2, color: _color(i) },
        hovertemplate: 'VS: %{x:.1f}<br>TVD: %{y:.1f}<br>MD: %{customdata:.1f}',
        customdata: results.map(r => r.md)
      };
    });

    const layout = {
      title,
      xaxis: { title: 'Vertical Section' },
      yaxis: { title: 'TVD', autorange: 'reversed' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── DLS Profile ────────────────

  /**
   * Render a DLS vs MD profile chart.
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @param {number} [options.warnDLS]   - Warning threshold line
   * @param {number} [options.maxDLS]    - Error threshold line
   * @returns {Promise}
   */
  plotDLS(container, surveys, options = {}) {
    const { title = 'Dogleg Severity Profile', warnDLS, maxDLS } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines',
        name: s.name,
        x: results.map(r => r.md),
        y: results.map(r => r.dls),
        line: { width: 2, color: _color(i) }
      };
    });

    if (warnDLS !== undefined) {
      const mdRange = _mdRange(surveys);
      traces.push({ type: 'scatter', mode: 'lines', name: 'Warn', showlegend: false,
        x: mdRange, y: [warnDLS, warnDLS], line: { color: 'orange', dash: 'dash', width: 1 } });
    }
    if (maxDLS !== undefined) {
      const mdRange = _mdRange(surveys);
      traces.push({ type: 'scatter', mode: 'lines', name: 'Max', showlegend: false,
        x: mdRange, y: [maxDLS, maxDLS], line: { color: 'red', dash: 'dash', width: 1 } });
    }

    const layout = {
      title,
      xaxis: { title: 'MD' },
      yaxis: { title: 'DLS (°/30m)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Anti-collision Spider ────────────────

  /**
   * Render anti-collision distance profile (MD vs closest distance to each offset).
   * @param {string|HTMLElement} container
   * @param {Array<{md:number, distances:Object}>} distanceProfile
   * @param {Object} [options]
   * @param {number} [options.sfLimit=1.5] - SF limit to render as a horizontal line
   * @returns {Promise}
   */
  plotAntiCollision(container, distanceProfile, options = {}) {
    const { title = 'Anti-Collision Distance Profile' } = options;
    const mds = distanceProfile.map(p => p.md);
    const wellNames = Object.keys(distanceProfile[0]?.distances ?? {});

    const traces = wellNames.map((name, i) => ({
      type: 'scatter', mode: 'lines', name,
      x: mds,
      y: distanceProfile.map(p => p.distances[name] ?? null),
      line: { width: 2, color: _color(i) }
    }));

    const layout = {
      title,
      xaxis: { title: 'MD' },
      yaxis: { title: 'Distance (m)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Pareto Front ────────────────

  /**
   * Render a 2D Pareto front scatter: MD vs Tortuosity, colored by collision risk.
   * Highlights the knee-point.
   * @param {string|HTMLElement} container
   * @param {import('../design/Optimizer.js').DesignCandidate[]} allCandidates
   * @param {import('../design/Optimizer.js').DesignCandidate[]} frontCandidates
   * @param {import('../design/Optimizer.js').DesignCandidate} knee
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotParetoFront(container, allCandidates, frontCandidates, knee, options = {}) {
    const traces = [
      {
        type: 'scatter', mode: 'markers', name: 'All candidates',
        x: allCandidates.map(c => c.md),
        y: allCandidates.map(c => c.tortuosity),
        marker: { size: 5, color: 'rgba(150,150,150,0.4)' }
      },
      {
        type: 'scatter', mode: 'lines+markers', name: 'Pareto front',
        x: frontCandidates.map(c => c.md),
        y: frontCandidates.map(c => c.tortuosity),
        marker: { size: 8, color: 'steelblue' },
        line: { width: 2, color: 'steelblue' }
      },
      {
        type: 'scatter', mode: 'markers', name: 'Knee point',
        x: [knee.md], y: [knee.tortuosity],
        marker: { size: 14, color: 'crimson', symbol: 'star' }
      }
    ];

    const layout = {
      title: options.title ?? 'Pareto Front: MD vs Tortuosity',
      xaxis: { title: 'Total MD' },
      yaxis: { title: 'Tortuosity (°)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }
}

// ─────────────── helpers ───────────────

const PALETTE$1 = ['#1f77b4','#ff7f0e','#2ca02c','#d62728','#9467bd','#8c564b','#e377c2'];
function _color(i) { return PALETTE$1[i % PALETTE$1.length]; }
function _el(c)    { return typeof c === 'string' ? document.getElementById(c) : c; }
function _mdRange(surveys) {
  const all = surveys.flatMap(s => s.getAll().map(r => r.md));
  return [Math.min(...all), Math.max(...all)];
}

/**
 * @module ThreeRenderer
 * @description 3D well trajectory rendering using Three.js.
 * Requires `three` as a peer dependency.
 *
 * @example
 * import * as THREE from 'three';
 * import { ThreeRenderer } from 'welltraj';
 * const renderer = new ThreeRenderer(THREE, document.getElementById('canvas'));
 * renderer.addSurvey(survey, { color: 0x1f77b4 });
 * renderer.render();
 */

class ThreeRenderer {
  /**
   * @param {Object} THREE             - The Three.js library namespace
   * @param {HTMLCanvasElement|HTMLElement} container  - Canvas or container element
   * @param {Object} [options]
   * @param {number} [options.width]   - Renderer width (default: container clientWidth)
   * @param {number} [options.height]  - Renderer height (default: container clientHeight)
   * @param {number} [options.background=0x1a1a2e] - Scene background color
   */
  constructor(THREE, container, options = {}) {
    if (!THREE) throw new Error('ThreeRenderer: THREE instance is required');
    this.THREE     = THREE;
    this.container = container;
    this._surveys  = [];

    const w = options.width  ?? container.clientWidth  ?? 800;
    const h = options.height ?? container.clientHeight ?? 600;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background ?? 0x1a1a2e);

    // Camera
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100000);
    this.camera.position.set(500, -500, 500);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 0, -500);

    // Renderer
    const isCanvas = container instanceof THREE.WebGLRenderer ? false :
      (container.tagName === 'CANVAS');
    this.renderer = new THREE.WebGLRenderer({
      canvas:     isCanvas ? container : undefined,
      antialias:  true,
      alpha:      false
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(window.devicePixelRatio ?? 1);

    if (!isCanvas) container.appendChild(this.renderer.domElement);

    // Lights
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(1000, -1e3, 1000);
    this.scene.add(dir);

    // Grid helper at Z=0
    const grid = new THREE.GridHelper(2000, 20, 0x444466, 0x333355);
    grid.rotation.x = Math.PI / 2;
    this.scene.add(grid);

    this._colorIndex = 0;
  }

  // ──────────────── API ────────────────

  /**
   * Add a survey trajectory to the scene.
   * @param {import('../core/Survey.js').Survey} survey
   * @param {Object} [options]
   * @param {number}  [options.color]          - Line color (hex int, e.g. 0x1f77b4)
   * @param {number}  [options.lineWidth=2]    - Line width
   * @param {boolean} [options.showDots=false] - Show station dots
   * @param {number}  [options.dotRadius=3]    - Dot sphere radius
   * @returns {ThreeRenderer} this
   */
  addSurvey(survey, options = {}) {
    const THREE = this.THREE;
    const color = options.color ?? PALETTE[this._colorIndex++ % PALETTE.length];
    const results = survey.getAll();
    if (results.length < 2) return this;

    const points = results.map(r => new THREE.Vector3(r.east, r.north, -r.tvd));

    // Line
    const geo    = new THREE.BufferGeometry().setFromPoints(points);
    const mat    = new THREE.LineBasicMaterial({ color, linewidth: options.lineWidth ?? 2 });
    const line   = new THREE.Line(geo, mat);
    line.name    = survey.name;
    this.scene.add(line);

    // Optional dots
    if (options.showDots) {
      const dotGeo = new THREE.SphereGeometry(options.dotRadius ?? 3, 8, 8);
      const dotMat = new THREE.MeshBasicMaterial({ color });
      for (const p of points) {
        const mesh = new THREE.Mesh(dotGeo, dotMat);
        mesh.position.copy(p);
        this.scene.add(mesh);
      }
    }

    this._surveys.push({ survey, color });
    this._fitCamera();
    return this;
  }

  /**
   * Clear all trajectory lines from the scene.
   * @returns {ThreeRenderer}
   */
  clearSurveys() {
    this.scene.children = this.scene.children.filter(c => !c.name || c.type === 'AmbientLight' || c.type === 'DirectionalLight' || c.type === 'GridHelper');
    this._surveys = [];
    this._colorIndex = 0;
    return this;
  }

  /**
   * Render one frame.
   * @returns {ThreeRenderer}
   */
  render() {
    this.renderer.render(this.scene, this.camera);
    return this;
  }

  /**
   * Start a continuous animation loop (requestAnimationFrame).
   * @returns {ThreeRenderer}
   */
  startAnimation() {
    const loop = () => {
      this._animId = requestAnimationFrame(loop);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
    return this;
  }

  /** Stop the animation loop. */
  stopAnimation() {
    if (this._animId) cancelAnimationFrame(this._animId);
    return this;
  }

  /**
   * Resize the renderer and update camera aspect ratio.
   * @param {number} width
   * @param {number} height
   */
  resize(width, height) {
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    return this;
  }

  /**
   * Dispose and free WebGL resources.
   */
  dispose() {
    this.stopAnimation();
    this.renderer.dispose();
  }

  // ──────────────── Internal ────────────────

  _fitCamera() {
    if (this._surveys.length === 0) return;
    const THREE = this.THREE;
    const allPoints = this._surveys.flatMap(s =>
      s.survey.getAll().map(r => new THREE.Vector3(r.east, r.north, -r.tvd))
    );
    const box = new THREE.Box3().setFromPoints(allPoints);
    const center = box.getCenter(new THREE.Vector3());
    const size   = box.getSize(new THREE.Vector3()).length();

    this.camera.position.set(
      center.x + size * 0.6,
      center.y - size * 0.6,
      center.z + size * 0.4
    );
    this.camera.lookAt(center);
    this.camera.far = size * 10;
    this.camera.updateProjectionMatrix();
  }
}

const PALETTE = [0x1f77b4, 0xff7f0e, 0x2ca02c, 0xd62728, 0x9467bd, 0x8c564b, 0xe377c2];

exports.Optimizer = Optimizer;
exports.PlotlyRenderer = PlotlyRenderer;
exports.SegmentBuilder = SegmentBuilder;
exports.Survey = Survey;
exports.ThreeRenderer = ThreeRenderer;
exports.TrajectoryDesigner = TrajectoryDesigner;
exports.atMD = atMD;
exports.atTVD = atTVD;
exports.atVS = atVS;
exports.closestPlanPoint = closestPlanPoint;
exports.comparePoints = comparePoints;
exports.compareSurveys = compareSurveys;
exports.comparisonTable = comparisonTable;
exports.compute = compute;
exports.distanceProfile = distanceProfile;
exports.dogleg = dogleg;
exports.doglegSeverity = doglegSeverity;
exports.jsonReport = jsonReport;
exports.landingAccuracy = landingAccuracy;
exports.minSeparationFactor = minSeparationFactor;
exports.paretoFront = paretoFront;
exports.parse = parse;
exports.parseCSV = parseCSV;
exports.parseJSON = parseJSON;
exports.parseLAS = parseLAS;
exports.parseWITSML = parseWITSML;
exports.passes = passes;
exports.ratioFactor = ratioFactor;
exports.scanAntiCollision = scanAntiCollision;
exports.segment = segment;
exports.selectKnee = selectKnee;
exports.separationFactor = separationFactor;
exports.stats = stats;
exports.statsSummary = statsSummary;
exports.summarize = summarize;
exports.surveyMarkdown = surveyMarkdown;
exports.surveyTable = surveyTable;
exports.uncertaintyRadius = uncertaintyRadius;
exports.validate = validate;
//# sourceMappingURL=welltraj.cjs.map
