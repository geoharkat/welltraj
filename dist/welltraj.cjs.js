/*!
 * welltraj v1.0.0
 * Well trajectory design and analysis library
 * (c) Ismail Harkat — MIT License
 */
'use strict';

/**
 * @module MinCurvature
 * @description Minimum Curvature Method — industry-standard algorithm for converting
 * survey measurements (MD, INC, AZI) into 3D Cartesian coordinates.
 * All angles in degrees; depths and distances in the user's chosen unit (metres or feet).
 */

const D2R$4 = Math.PI / 180;
const R2D$1 = 180 / Math.PI;

/**
 * Compute dogleg angle between two survey orientations (degrees).
 * Uses the spherical law of cosines for directional survey calculations.
 * @param {number} inc1 - Inclination at station 1 (°)
 * @param {number} azi1 - Azimuth at station 1 (°)
 * @param {number} inc2 - Inclination at station 2 (°)
 * @param {number} azi2 - Azimuth at station 2 (°)
 * @returns {number} Dogleg angle in degrees
 */
function dogleg(inc1, azi1, inc2, azi2) {
  const i1 = inc1 * D2R$4, a1 = azi1 * D2R$4;
  const i2 = inc2 * D2R$4, a2 = azi2 * D2R$4;
  const cos_dl = Math.cos(i2 - i1) - Math.sin(i1) * Math.sin(i2) * (1 - Math.cos(a2 - a1));
  return Math.acos(Math.max(-1, Math.min(1, cos_dl))) * R2D$1;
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
  return dl_rad < 1e-10 ? 1 : (2 / dl_rad) * Math.tan(dl_rad / 2);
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

  const i1 = s1.inc * D2R$4, a1 = s1.azi * D2R$4;
  const i2 = s2.inc * D2R$4, a2 = s2.azi * D2R$4;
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
function compute(stations, vsAzimuth = 0, origin = {}) {
  if (!stations || stations.length === 0) return [];

  const vsRad = vsAzimuth * D2R$4;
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
    let closureAzi = Math.atan2(east, north) * R2D$1;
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
 */


const D2R$3 = Math.PI / 180;

/**
 * Interpolate (or extrapolate) survey position at a given measured depth.
 * Uses single-segment minimum curvature between the two bounding stations.
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} md - Target measured depth
 * @param {number} [vsAzimuth=0] - VS reference azimuth (°)
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
function atMD(results, md, vsAzimuth = 0) {
  if (!results || results.length === 0) return null;

  // Exact match
  const exact = results.find(r => r.md === md);
  if (exact) return { ...exact };

  // Extrapolate below first station
  if (md < results[0].md) {
    return _interpolateSegment(results[0], results[Math.min(1, results.length - 1)], md, vsAzimuth);
  }

  // Extrapolate beyond last station
  if (md > results[results.length - 1].md) {
    const n = results.length;
    return _interpolateSegment(results[n - 2], results[n - 1], md, vsAzimuth);
  }

  // Binary search for bracketing pair
  let lo = 0, hi = results.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (results[mid].md <= md) lo = mid; else hi = mid;
  }

  return _interpolateSegment(results[lo], results[hi], md, vsAzimuth);
}

/**
 * Find the survey point at a given TVD (first occurrence).
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} tvd
 * @param {number} [vsAzimuth=0]
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
function atTVD(results, tvd, vsAzimuth = 0) {
  if (!results || results.length === 0) return null;

  const exact = results.find(r => r.tvd === tvd);
  if (exact) return { ...exact };

  for (let i = 1; i < results.length; i++) {
    const r0 = results[i - 1], r1 = results[i];
    if ((r0.tvd <= tvd && tvd <= r1.tvd) || (r1.tvd <= tvd && tvd <= r0.tvd)) {
      const t = (tvd - r0.tvd) / (r1.tvd - r0.tvd);
      const md = r0.md + t * (r1.md - r0.md);
      return _interpolateSegment(r0, r1, md, vsAzimuth);
    }
  }

  return null;
}

/**
 * Find the survey point at a given Vertical Section distance (first occurrence).
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} vs
 * @param {number} [vsAzimuth=0]
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
function atVS(results, vs, vsAzimuth = 0) {
  if (!results || results.length === 0) return null;

  const exact = results.find(r => r.vs === vs);
  if (exact) return { ...exact };

  for (let i = 1; i < results.length; i++) {
    const r0 = results[i - 1], r1 = results[i];
    if ((r0.vs <= vs && vs <= r1.vs) || (r1.vs <= vs && vs <= r0.vs)) {
      const t = (vs - r0.vs) / (r1.vs - r0.vs);
      const md = r0.md + t * (r1.md - r0.md);
      return _interpolateSegment(r0, r1, md, vsAzimuth);
    }
  }

  return null;
}

// ─────────────────── Internal ───────────────────

/**
 * Interpolate a point at `targetMD` inside (or beyond) the segment [s0, s1].
 * Works for extrapolation too — just continues the segment's curvature.
 */
function _interpolateSegment(s0, s1, targetMD, vsAzimuth) {
  const dmd_full = s1.md - s0.md;

  // If both stations are at the same MD, return s0 coords at targetMD
  if (Math.abs(dmd_full) < 1e-10) {
    return _buildResult(targetMD, s0.inc, s0.azi, s0.tvd, s0.north, s0.east, vsAzimuth, 0, 0);
  }

  // For extrapolation beyond s1 (or below s0), project from s1 (or s0) using the
  // orientation at that station, holding the direction constant (tangential method).
  if (targetMD > s1.md) {
    return _projectTangent(s1, targetMD, vsAzimuth);
  }
  if (targetMD < s0.md) {
    return _projectTangent(s0, targetMD, vsAzimuth);
  }

  // Standard interpolation within segment using minimum curvature
  const t = (targetMD - s0.md) / dmd_full;
  const midInc = s0.inc + t * (s1.inc - s0.inc);
  const midAzi = _lerpAzi(s0.azi, s1.azi, t);

  const syntheticEnd = { md: targetMD, inc: midInc, azi: midAzi };
  const seg = segment(s0, syntheticEnd);

  const tvd   = s0.tvd   + seg.dTVD;
  const north = s0.north + seg.dNorth;
  const east  = s0.east  + seg.dEast;

  return _buildResult(targetMD, midInc, midAzi, tvd, north, east, vsAzimuth, seg.dls, seg.dl);
}

/** Project along current tangent direction (used for extrapolation). */
function _projectTangent(station, targetMD, vsAzimuth) {
  const dmd = targetMD - station.md;
  const iRad = station.inc * D2R$3;
  const aRad = station.azi * D2R$3;
  const tvd   = station.tvd   + dmd * Math.cos(iRad);
  const north = station.north + dmd * Math.sin(iRad) * Math.cos(aRad);
  const east  = station.east  + dmd * Math.sin(iRad) * Math.sin(aRad);
  return _buildResult(targetMD, station.inc, station.azi, tvd, north, east, vsAzimuth, 0, 0);
}

/** Assemble a full SurveyResult from components. */
function _buildResult(md, inc, azi, tvd, north, east, vsAzimuth, dls, dl) {
  const vsRad = vsAzimuth * D2R$3;
  const vs = north * Math.cos(vsRad) + east * Math.sin(vsRad);
  const closure = Math.sqrt(north * north + east * east);
  let closureAzi = Math.atan2(east, north) * (180 / Math.PI);
  if (closureAzi < 0) closureAzi += 360;
  return { md, inc, azi, tvd, north, east, vs, dls, dl, closure, closureAzi };
}

/** Linearly interpolate azimuth with short-arc correction. */
function _lerpAzi(a0, a1, t) {
  let diff = ((a1 - a0 + 540) % 360) - 180; // shortest arc
  return (a0 + t * diff + 360) % 360;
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
   * @param {{ tvd?:number, north?:number, east?:number }} [options.origin] - Starting coords
   */
  constructor(options = {}) {
    this.name      = options.name      || 'Unnamed Well';
    this.vsAzimuth = options.vsAzimuth || 0;
    this.origin    = options.origin    || { tvd: 0, north: 0, east: 0 };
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
    this._stations = stations.map(s => ({
      md:  +s.md,
      inc: +s.inc,
      azi: +s.azi
    }));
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
    this._stations.push({ md: +md, inc: +inc, azi: +azi });
    this._recompute();
    return this;
  }

  // ─────────────────────────── RECOMPUTE ───────────────────────────────

  _recompute() {
    this._results = compute(this._stations, this.vsAzimuth, this.origin);
    this._dirty   = false;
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
    return {
      name: this.name,
      vsAzimuth: this.vsAzimuth,
      origin: this.origin,
      stations: this._stations,
      results: this._results
    };
  }

  // ─────────────────────────── STATIC FACTORIES ────────────────────────

  /**
   * Create a Survey from a CSV string.
   * Auto-detects column names (MD/INC/AZI or DEPTH/INCLINATION/AZIMUTH etc.)
   * @param {string} text - CSV text
   * @param {Object} [options] - Same as constructor options
   * @returns {Survey}
   */
  static fromCSV(text, options = {}) {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error('CSV must have header + at least one data row');

    const sep = lines[0].includes('\t') ? '\t' : ',';
    const headers = lines[0].split(sep).map(h => h.trim().toLowerCase());

    const find = (...keys) => {
      for (const k of keys) {
        const i = headers.findIndex(h => h.includes(k));
        if (i >= 0) return i;
      }
      return -1;
    };

    const mdCol  = find('md', 'depth', 'measured');
    const incCol = find('inc', 'inclination', 'incl', 'dip');
    const aziCol = find('azi', 'azimuth', 'az', 'azim');

    if (mdCol < 0 || incCol < 0 || aziCol < 0) {
      throw new Error(`Could not detect MD/INC/AZI columns. Found headers: ${headers.join(', ')}`);
    }

    const stations = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map(c => c.trim().replace(/^["']|["']$/g, ''));
      const md  = parseFloat(cols[mdCol]);
      const inc = parseFloat(cols[incCol]);
      const azi = parseFloat(cols[aziCol]);
      if (!isNaN(md) && !isNaN(inc) && !isNaN(azi)) {
        stations.push({ md, inc, azi });
      }
    }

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
    const opts = Array.isArray(data)
      ? options
      : { name: data.name, vsAzimuth: data.vsAzimuth, origin: data.origin, ...options };
    const stations = Array.isArray(data) ? data : data.stations;
    const s = new Survey(opts);
    s.setStations(stations);
    return s;
  }
}

/**
 * @module TrajectoryDesigner
 * @description Generate a complete wellbore trajectory from high-level inputs:
 * KOP, build rate, azimuth, and target (TVD + VS or TVD + N/E).
 * Solves the geometry automatically and returns a Survey.
 */


const D2R$2 = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * @typedef {Object} TrajectoryTarget
 * @property {number} tvd           - Target True Vertical Depth
 * @property {number} [vs]          - Target Vertical Section distance (preferred)
 * @property {number} [north]       - Target northing (alternative to vs)
 * @property {number} [east]        - Target easting (alternative to vs)
 * @property {number} [tolerance]   - Acceptable radius around target (default 10)
 */

/**
 * @typedef {Object} TrajectoryDesignOptions
 * @property {number}   kop         - Kick-Off Point measured depth
 * @property {number}   azimuth     - Drilling azimuth (°)
 * @property {number}   buildRate   - Build rate (°/30m)
 * @property {number}   [maxInc=90] - Maximum inclination (°), default 90
 * @property {number}   [surfaceMD=0]
 * @property {number}   [mdStep=10] - MD increment for generated stations
 * @property {TrajectoryTarget} target
 * @property {string}   [name]
 * @property {number}   [vsAzimuth] - defaults to azimuth
 */

class TrajectoryDesigner {
  /**
   * @param {TrajectoryDesignOptions} options
   */
  constructor(options = {}) {
    this.kop       = options.kop       ?? 0;
    this.azimuth   = options.azimuth   ?? 0;
    this.buildRate = options.buildRate ?? 3;       // °/30m
    this.maxInc    = options.maxInc    ?? 90;
    this.surfaceMD = options.surfaceMD ?? 0;
    this.mdStep    = options.mdStep    ?? 10;
    this.target    = options.target    ?? null;
    this.name      = options.name      ?? 'Designed Well';
    this.vsAzimuth = options.vsAzimuth ?? this.azimuth;
  }

  /**
   * Solve the trajectory geometry and return a Survey.
   * Profile: vertical → build → hold-or-drop → land at target
   * @returns {Survey}
   */
  design() {
    if (!this.target) throw new Error('TrajectoryDesigner: target is required');
    const { tvd } = this.target;

    // Resolve target horizontal distance
    const targetDist = this._resolveHorizontalDistance();

    // 1. Build section geometry
    const buildRateRad = (this.buildRate / 30) * D2R$2;
    const radius = buildRateRad > 0 ? 1 / buildRateRad : Infinity;

    // Hold inclination is the one that allows the well to reach target TVD/dist
    // Solve: given KOP, build rate, target (dTVD, dHD), find hold angle.
    tvd - this.kop * 0; // KOP is MD, need TVD at KOP

    const stations = this._buildStations(targetDist, tvd, radius);
    const survey = new Survey({
      name: this.name,
      vsAzimuth: this.vsAzimuth
    });
    survey.setStations(stations);
    return survey;
  }

  /** @private */
  _resolveHorizontalDistance() {
    const { vs, north, east } = this.target;
    if (vs !== undefined) return vs;
    if (north !== undefined && east !== undefined) {
      return north * Math.cos(this.vsAzimuth * D2R$2) + east * Math.sin(this.vsAzimuth * D2R$2);
    }
    return 0;
  }

  /** @private Build station array using build-hold-drop profile */
  _buildStations(targetHD, targetTVD, radius) {
    const step = this.mdStep;
    const stations = [];

    // Vertical section: surface → KOP
    stations.push({ md: this.surfaceMD, inc: 0, azi: this.azimuth });
    if (this.kop > this.surfaceMD) {
      stations.push({ md: this.kop, inc: 0, azi: this.azimuth });
    }

    // Solve for hold inclination
    const holdInc = this._solveHoldInclination(targetHD, targetTVD, radius);
    const clampedHoldInc = Math.min(holdInc, this.maxInc);

    // Build section: KOP → EOB (End of Build)
    const buildMD = clampedHoldInc / this.buildRate * 30; // MD to build from 0 to holdInc
    const eobMD = this.kop + buildMD;

    // Generate build stations
    let md = this.kop + step;
    while (md < eobMD) {
      const inc = Math.min((md - this.kop) / buildMD * clampedHoldInc, clampedHoldInc);
      stations.push({ md, inc, azi: this.azimuth });
      md += step;
    }
    stations.push({ md: eobMD, inc: clampedHoldInc, azi: this.azimuth });

    // Compute TVD/HD at EOB using approximate integration
    const eobTVD = this._tvdAtEOB(clampedHoldInc, buildMD);
    const eobHD  = this._hdAtEOB(clampedHoldInc, buildMD, radius);

    const remainTVD = targetTVD - eobTVD;
    const remainHD  = targetHD  - eobHD;

    if (remainTVD <= 0) {
      // Target reached during build — just stop at EOB
      return stations;
    }

    // Hold section: EOB → drop/land
    // Check if we need a drop section to land horizontal
    if (clampedHoldInc >= 85 && remainTVD > 0) {
      // Horizontal well: hold to target
      const holdMD = eobMD + remainHD / Math.sin(clampedHoldInc * D2R$2);
      md = eobMD + step;
      while (md < holdMD) {
        stations.push({ md, inc: clampedHoldInc, azi: this.azimuth });
        md += step;
      }
      stations.push({ md: holdMD, inc: clampedHoldInc, azi: this.azimuth });
    } else {
      // Slant well: hold at angle until target TVD
      const holdMD = eobMD + remainTVD / Math.cos(clampedHoldInc * D2R$2);
      md = eobMD + step;
      while (md < holdMD) {
        stations.push({ md, inc: clampedHoldInc, azi: this.azimuth });
        md += step;
      }
      stations.push({ md: holdMD, inc: clampedHoldInc, azi: this.azimuth });
    }

    return stations;
  }

  /** Approximate TVD gained during build (arc of circle) */
  _tvdAtEOB(holdInc, buildMD) {
    // TVD = R * sin(holdInc) where R = buildMD / holdInc_rad
    const holdRad = holdInc * D2R$2;
    if (holdRad < 1e-10) return buildMD;
    const R = buildMD / holdRad;
    return R * Math.sin(holdRad);
  }

  /** Approximate horizontal distance gained during build */
  _hdAtEOB(holdInc, buildMD, radius) {
    const holdRad = holdInc * D2R$2;
    if (holdRad < 1e-10) return 0;
    const R = buildMD / holdRad;
    return R * (1 - Math.cos(holdRad));
  }

  /**
   * Solve the hold inclination using geometric inversion.
   * Given target (dTVD, dHD) from KOP, build rate, find hold angle.
   * Uses Newton's method on the residual.
   */
  _solveHoldInclination(targetHD, targetTVD, radius) {
    // dTVD_total = dTVD_build + dTVD_hold
    // dHD_total  = dHD_build  + dHD_hold
    // dTVD_build = R*(1-cos(θ)), dHD_build = R*sin(θ) where R = 30/buildRate * R2D
    // dTVD_hold  = D_hold * cos(θ)
    // dHD_hold   = D_hold * sin(θ)
    // Solve for θ: targetHD/targetTVD = tan(θ) at hold level (first-order approx)

    const holdInc = Math.atan2(targetHD, targetTVD) * R2D;
    return Math.max(0, Math.min(holdInc, this.maxInc));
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


class SegmentBuilder {
  /**
   * @param {Object} [options]
   * @param {number} [options.azimuth=0]  - Default drilling azimuth (°)
   * @param {number} [options.mdStep=10]  - MD increment for generated stations
   * @param {number} [options.startMD=0]  - Starting MD
   */
  constructor(options = {}) {
    this._azimuth = options.azimuth ?? 0;
    this._mdStep  = options.mdStep  ?? 10;
    this._stations = [];
    this._currentMD  = options.startMD ?? 0;
    this._currentInc = 0;
    this._currentAzi = this._azimuth;

    // Seed first station
    this._push(this._currentMD, 0, this._azimuth);
  }

  // ───────────────── Segment methods ─────────────────

  /**
   * Drill vertically downward (inc = 0) for `length` MD units.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  vertical(length) {
    if (this._currentInc !== 0) ;
    const endMD = this._currentMD + length;
    this._interpolate(endMD, 0, this._currentAzi);
    return this;
  }

  /**
   * Build inclination from current angle to `targetInc` at `buildRate` (°/30m).
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} buildRate  - Build rate (°/30m)
   * @param {number} [azimuth]  - Optional azimuth override
   * @returns {SegmentBuilder}
   */
  build(targetInc, buildRate, azimuth) {
    if (buildRate <= 0) throw new Error('SegmentBuilder.build: buildRate must be > 0');
    const azi = azimuth ?? this._currentAzi;
    const deltaInc = targetInc - this._currentInc;
    if (Math.abs(deltaInc) < 0.001) return this;
    const mdLength = Math.abs(deltaInc) / buildRate * 30;
    const endMD = this._currentMD + mdLength;
    this._interpolate(endMD, targetInc, azi);
    return this;
  }

  /**
   * Drop inclination from current angle to `targetInc` at `dropRate` (°/30m).
   * Syntactic alias for build() with a decreasing inclination.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} dropRate   - Drop rate (°/30m, positive value)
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
    const endMD = this._currentMD + length;
    this._interpolate(endMD, this._currentInc, this._currentAzi);
    return this;
  }

  /**
   * Turn azimuth from current to `targetAzi` while holding inclination.
   * @param {number} targetAzi  - Final azimuth (°)
   * @param {number} turnRate   - Turn rate (°/30m)
   * @returns {SegmentBuilder}
   */
  turn(targetAzi, turnRate) {
    if (turnRate <= 0) throw new Error('SegmentBuilder.turn: turnRate must be > 0');
    const deltaAzi = _aziDelta(this._currentAzi, targetAzi);
    const mdLength = Math.abs(deltaAzi) / turnRate * 30;
    const endMD = this._currentMD + mdLength;

    let md = this._currentMD + this._mdStep;
    while (md < endMD) {
      const t = (md - this._currentMD) / mdLength;
      const azi = (this._currentAzi + t * deltaAzi + 360) % 360;
      this._push(md, this._currentInc, azi);
      md += this._mdStep;
    }
    this._push(endMD, this._currentInc, targetAzi);
    this._currentMD  = endMD;
    this._currentAzi = targetAzi;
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
    if (md <= this._currentMD) throw new Error('SegmentBuilder.station: MD must be increasing');
    this._push(md, inc, azi);
    this._currentMD  = md;
    this._currentInc = inc;
    this._currentAzi = (azi + 360) % 360;
    return this;
  }

  // ───────────────── Output ─────────────────

  /**
   * Return the raw station array.
   * @returns {Array<{md:number, inc:number, azi:number}>}
   */
  getStations() {
    return [...this._stations];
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
    this._stations.push({ md, inc: +inc.toFixed(6), azi: ((+azi) + 360) % 360 });
  }

  /** Generate interpolated stations from current position to [endMD, endInc, endAzi]. */
  _interpolate(endMD, endInc, endAzi) {
    const startMD  = this._currentMD;
    const startInc = this._currentInc;
    const startAzi = this._currentAzi;
    const length   = endMD - startMD;

    if (length <= 0) return;

    const steps = Math.ceil(length / this._mdStep);
    const actualStep = length / steps;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const md  = startMD + i * actualStep;
      const inc = startInc + t * (endInc - startInc);
      const azi = (startAzi + t * _aziDelta(startAzi, endAzi) + 360) % 360;
      this._push(md, inc, azi);
    }

    this._currentMD  = endMD;
    this._currentInc = endInc;
    this._currentAzi = (endAzi + 360) % 360;
  }
}

/** Shortest-arc azimuth delta (signed, -180 to +180). */
function _aziDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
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
 * @property {number} collision   - Collision risk score (0 = best, higher = worse)
 * @property {Object} params      - Design parameters that produced this candidate
 */

/**
 * @typedef {Object} OptimizerOptions
 * @property {Object} baseOptions         - Base TrajectoryDesigner options (target, azimuth, etc.)
 * @property {number[]} buildRates        - Build rate samples to try (°/30m)
 * @property {number[]} kopValues         - KOP depth samples to try
 * @property {number[]} [azimuthValues]   - Azimuth perturbations around base azimuth
 * @property {Array<import('../analysis/AntiCollision.js').OffsetWell>} [offsetWells]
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
    this.azimuthValues = options.azimuthValues ?? [this.baseOptions.azimuth ?? 0];
    this.offsetWells   = options.offsetWells   ?? [];
    this.weights       = options.weights       ?? [1, 1, 1];
  }

  /**
   * Run the optimization. Returns Pareto front + knee-point.
   * @returns {{ front: DesignCandidate[], knee: DesignCandidate, all: DesignCandidate[] }}
   */
  run() {
    const all = this._generateCandidates();
    if (all.length === 0) throw new Error('Optimizer: no valid candidates generated');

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
          try {
            const opts = {
              ...this.baseOptions,
              kop,
              buildRate,
              azimuth,
              vsAzimuth: this.baseOptions.vsAzimuth ?? azimuth
            };
            const designer = new TrajectoryDesigner(opts);
            const survey = designer.design();
            const stats = survey.stats();
            if (!stats) continue;

            const collision = this._collisionScore(survey);

            candidates.push({
              survey,
              md:         stats.totalMD,
              tortuosity: stats.totalTortuosity,
              collision,
              params: { kop, buildRate, azimuth }
            });
          } catch (_) {
            // Skip invalid combinations silently
          }
        }
      }
    }

    return candidates;
  }

  /** Collision risk: sum of (1/SF) for all offset wells across all survey stations. */
  _collisionScore(survey) {
    if (this.offsetWells.length === 0) return 0;
    const results = survey.getAll();
    let score = 0;
    for (const r of results) {
      for (const ow of this.offsetWells) {
        const sf = _simpleSF(r, ow);
        if (sf > 0) score += 1 / sf;
      }
    }
    return score;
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

function _simpleSF(r, ow) {
  if (!ow || !ow.results || ow.results.length === 0) return Infinity;
  let minDist = Infinity;
  for (const or of ow.results) {
    const dn = r.north - or.north;
    const de = r.east  - or.east;
    const dv = r.tvd   - or.tvd;
    const d  = Math.sqrt(dn * dn + de * de + dv * dv);
    if (d < minDist) minDist = d;
  }
  const r1 = ow.radius ?? 5;
  const r2 = 5; // design well assumed radius
  return minDist / (r1 + r2);
}

/**
 * @module Comparison
 * @description Survey vs plan comparison — quantify lateral, vertical, and
 * along-hole deviations between a measured survey and a planned trajectory.
 */

/**
 * @typedef {Object} ComparisonResult
 * @property {number} md          - Measured depth of the survey station
 * @property {number} tvd         - TVD of the survey station
 * @property {number} leftRight   - Lateral offset relative to plan azimuth: + = right, − = left
 * @property {number} aboveBelow  - Vertical offset relative to plan: + = above, − = below
 * @property {number} aheadBehind - Along-hole offset in the plan azimuth direction: + = ahead, − = behind
 * @property {number} ctc         - Centre-to-centre 3D distance from plan
 * @property {number} horizontal  - Horizontal C-to-C distance
 * @property {import('../core/MinCurvature.js').SurveyResult} plan   - Interpolated plan point
 * @property {import('../core/MinCurvature.js').SurveyResult} actual - Actual survey station
 */

const D2R$1 = Math.PI / 180;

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
  const planAziRad = plan.azi * D2R$1;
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
    actual
  };
}

/**
 * Find the closest point on the plan trajectory to a given 3D position.
 * @param {import('../core/Survey.js').Survey} planSurvey
 * @param {{ north:number, east:number, tvd:number }} point
 * @returns {{ md:number, distance:number, point: import('../core/MinCurvature.js').SurveyResult }}
 */
function closestPlanPoint(planSurvey, point) {
  const planResults = planSurvey.getAll();
  let minDist = Infinity;
  let closestMD = planResults[0]?.md ?? 0;
  let closestPt = planResults[0];

  for (const r of planResults) {
    const dn = point.north - r.north;
    const de = point.east  - r.east;
    const dv = point.tvd   - r.tvd;
    const d  = Math.sqrt(dn * dn + de * de + dv * dv);
    if (d < minDist) {
      minDist = d;
      closestMD = r.md;
      closestPt = r;
    }
  }

  return { md: closestMD, distance: minDist, point: closestPt };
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
 * @module AntiCollision
 * @description Anti-collision analysis: separation factor calculation,
 * offset well scanning, and simplified ISCWSA MWD uncertainty ellipses.
 */

const D2R = Math.PI / 180;

/**
 * @typedef {Object} OffsetWell
 * @property {string}  [name]    - Offset well name
 * @property {Array<import('../core/MinCurvature.js').SurveyResult>} results - Computed survey
 * @property {number}  [radius]  - Physical wellbore radius (default 0.15 m)
 */

/**
 * @typedef {Object} CollisionRecord
 * @property {number} designMD     - MD on design well
 * @property {number} offsetMD     - MD on offset well
 * @property {number} distance     - Centre-to-centre distance
 * @property {number} sf           - Separation factor (distance / sum-of-radii)
 * @property {number} [sfIscwsa]   - Separation factor using ISCWSA uncertainty ellipses
 * @property {string} [wellName]
 */

/**
 * Scan one design survey against all offset wells and return a table of
 * closest-approach records (one per design station per offset well).
 *
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @param {Object}  [options]
 * @param {boolean} [options.useIscwsa=false]  - Include ISCWSA uncertainty SF
 * @param {Object}  [options.mwdErrors]        - MWD error model parameters
 * @returns {CollisionRecord[]}
 */
function scanAntiCollision(designSurvey, offsetWells, options = {}) {
  const { useIscwsa = false, mwdErrors } = options;
  const designResults = designSurvey.getAll();
  const records = [];

  for (const ow of offsetWells) {
    const owRadius = ow.radius ?? 0.15;

    for (const dr of designResults) {
      let minDist = Infinity;
      let minOffMD = null;

      for (const or of ow.results) {
        const d = _dist3D(dr, or);
        if (d < minDist) { minDist = d; minOffMD = or.md; }
      }

      if (minOffMD === null) continue;

      const designRadius = 0.15;
      const sf = minDist / (designRadius + owRadius);

      const record = {
        designMD:  dr.md,
        offsetMD:  minOffMD,
        distance:  minDist,
        sf,
        wellName: ow.name
      };

      if (useIscwsa) {
        const designR = uncertaintyRadius(dr, mwdErrors);
        const offsetR = uncertaintyRadius(ow.results.find(r => r.md === minOffMD) ?? ow.results[0], mwdErrors);
        record.sfIscwsa = minDist / (designR + offsetR);
      }

      records.push(record);
    }
  }

  return records;
}

/**
 * Find the minimum separation factor between a design well and all offsets.
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @returns {{ sf: number, record: CollisionRecord } | null}
 */
function minSeparationFactor(designSurvey, offsetWells) {
  const records = scanAntiCollision(designSurvey, offsetWells);
  if (records.length === 0) return null;
  const min = records.reduce((best, r) => r.sf < best.sf ? r : best);
  return { sf: min.sf, record: min };
}

/**
 * Simplified ISCWSA MWD uncertainty model (3-term: depth, inclination, azimuth).
 * Returns the 1-sigma position uncertainty radius at a survey station.
 *
 * @param {import('../core/MinCurvature.js').SurveyResult} result
 * @param {Object} [errors]
 * @param {number} [errors.depthFactor=0.0035]  - Depth error coefficient (m/m)
 * @param {number} [errors.incError=0.2]         - Inclination error (°)
 * @param {number} [errors.aziError=0.5]         - Azimuth error (°)
 * @returns {number} Position uncertainty radius (m, 1-sigma)
 */
function uncertaintyRadius(result, errors = {}) {
  const { depthFactor = 0.0035, incError = 0.2, aziError = 0.5 } = errors;
  const { md, inc } = result;

  // Depth uncertainty component (along wellbore, projected to position)
  const dDepth = depthFactor * md;

  // Inclination uncertainty component (lateral, °→rad)
  const dInc = (incError * D2R) * md;

  // Azimuth uncertainty component (lateral, decreases at low inclinations)
  const dAzi = (aziError * D2R) * md * Math.sin(inc * D2R);

  // Combine as RSS (root-sum-of-squares)
  return Math.sqrt(dDepth * dDepth + dInc * dInc + dAzi * dAzi);
}

/**
 * Compute separation factor between two specific survey points.
 * @param {import('../core/MinCurvature.js').SurveyResult} a
 * @param {import('../core/MinCurvature.js').SurveyResult} b
 * @param {number} [ra=0.15] - Radius of well a (m)
 * @param {number} [rb=0.15] - Radius of well b (m)
 * @returns {number} Separation factor
 */
function separationFactor(a, b, ra = 0.15, rb = 0.15) {
  const d = _dist3D(a, b);
  return d / (ra + rb);
}

/**
 * Build a "spider plot" dataset: distance from design well to each offset well
 * at every design MD, for all offset wells simultaneously.
 * @param {import('../core/Survey.js').Survey} designSurvey
 * @param {OffsetWell[]} offsetWells
 * @returns {Array<{ md:number, distances: Object<string,number> }>}
 */
function distanceProfile(designSurvey, offsetWells) {
  const designResults = designSurvey.getAll();
  return designResults.map(dr => {
    const distances = {};
    for (const ow of offsetWells) {
      let minDist = Infinity;
      for (const or of ow.results) {
        const d = _dist3D(dr, or);
        if (d < minDist) minDist = d;
      }
      distances[ow.name ?? 'offset'] = minDist;
    }
    return { md: dr.md, distances };
  });
}

// ─────────────────── Internal ───────────────────

function _dist3D(a, b) {
  const dn = a.north - b.north;
  const de = a.east  - b.east;
  const dv = a.tvd   - b.tvd;
  return Math.sqrt(dn * dn + de * de + dv * dv);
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
 * @property {number}  [maxBuildRate]    - Max build rate (°/30m), alias for maxDLS during build
 * @property {number}  [maxDropRate]     - Max drop rate (°/30m)
 * @property {number}  [maxMD]           - Max allowed measured depth
 * @property {number}  [targetTVD]       - Expected target TVD
 * @property {number}  [targetNorth]     - Expected target northing
 * @property {number}  [targetEast]      - Expected target easting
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
    targetTVD, targetNorth = 0, targetEast = 0, targetTolerance = 10
  } = constraints;

  for (const r of results) {
    // DLS check
    if (maxDLS !== undefined && r.dls > maxDLS) {
      violations.push({
        type: 'MAX_DLS', severity: 'error',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds limit of ${maxDLS}°/30m`,
        md: r.md, value: r.dls, limit: maxDLS
      });
    } else if (warnDLS !== undefined && r.dls > warnDLS) {
      violations.push({
        type: 'WARN_DLS', severity: 'warning',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds warning threshold of ${warnDLS}°/30m`,
        md: r.md, value: r.dls, limit: warnDLS
      });
    }

    // Inclination checks
    if (r.inc > maxInc) {
      violations.push({
        type: 'MAX_INC', severity: 'error',
        message: `Inclination ${r.inc.toFixed(2)}° exceeds maximum of ${maxInc}°`,
        md: r.md, value: r.inc, limit: maxInc
      });
    }
    if (r.inc < minInc) {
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

  // Build/drop rate checks (per-segment)
  const effMaxBuild = maxBuildRate ?? maxDLS;
  const effMaxDrop  = maxDropRate  ?? maxDLS;

  if (effMaxBuild !== undefined || effMaxDrop !== undefined) {
    for (let i = 1; i < results.length; i++) {
      const r0 = results[i - 1], r1 = results[i];
      const deltaInc = r1.inc - r0.inc;

      if (deltaInc > 0 && effMaxBuild !== undefined && r1.dls > effMaxBuild) {
        violations.push({
          type: 'MAX_BUILD_RATE', severity: 'error',
          message: `Build rate ${r1.dls.toFixed(2)}°/30m exceeds limit of ${effMaxBuild}°/30m at MD ${r1.md}`,
          md: r1.md, value: r1.dls, limit: effMaxBuild
        });
      }
      if (deltaInc < 0 && effMaxDrop !== undefined && r1.dls > effMaxDrop) {
        violations.push({
          type: 'MAX_DROP_RATE', severity: 'error',
          message: `Drop rate ${r1.dls.toFixed(2)}°/30m exceeds limit of ${effMaxDrop}°/30m at MD ${r1.md}`,
          md: r1.md, value: r1.dls, limit: effMaxDrop
        });
      }
    }
  }

  // Landing target check
  if (targetTVD !== undefined) {
    const last = results[results.length - 1];
    const dn = last.north - targetNorth;
    const de = last.east  - targetEast;
    const dv = last.tvd   - targetTVD;
    const miss3D = Math.sqrt(dn * dn + de * de + dv * dv);

    if (miss3D > targetTolerance) {
      violations.push({
        type: 'TARGET_MISS', severity: 'error',
        message: `Well TD misses target by ${miss3D.toFixed(1)} (tolerance: ${targetTolerance})`,
        md: last.md, value: miss3D, limit: targetTolerance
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
 *   MD:  "md", "depth", "measured depth", "measdepth", "measureddepth"
 *   INC: "inc", "inclination", "incl", "dip", "deviation"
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

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('~W')) { inCurve = false; inData = false; continue; }
    if (trimmed.startsWith('~C')) { inCurve = true;  inData = false; continue; }
    if (trimmed.startsWith('~A')) { inCurve = false; inData = true;  continue; }
    if (trimmed.startsWith('~')) { inCurve = false;  inData = false; continue; }

    if (inCurve) {
      const name = trimmed.split(/[\s.]/)[0].toUpperCase();
      if (name) curveNames.push(name);
    } else if (inData) {
      if (trimmed) dataLines.push(trimmed);
    }
  }

  if (curveNames.length === 0) throw new Error('parseLAS: no curve names found in ~Curves section');

  const find = (...keys) => {
    for (const k of keys) {
      const i = curveNames.findIndex(n => n.includes(k));
      if (i >= 0) return i;
    }
    return -1;
  };

  const mdIdx  = find('DEPT', 'DEPTH', 'MD');
  const incIdx = find('INC', 'INCL', 'DIP', 'DEV');
  const aziIdx = find('AZI', 'AZIM', 'AZ', 'DIR');

  if (mdIdx < 0 || incIdx < 0 || aziIdx < 0) {
    throw new Error(`parseLAS: could not find MD/INC/AZI curves. Found: ${curveNames.join(', ')}`);
  }

  const stations = [];
  for (const line of dataLines) {
    const cols = line.trim().split(/\s+/);
    const md  = parseFloat(cols[mdIdx]);
    const inc = parseFloat(cols[incIdx]);
    const azi = parseFloat(cols[aziIdx]);
    if (!isNaN(md) && !isNaN(inc) && !isNaN(azi)) {
      stations.push({ md, inc, azi });
    }
  }

  if (stations.length === 0) throw new Error('parseLAS: no valid data rows found');

  const s = new Survey(options);
  s.setStations(stations);
  return s;
}

/**
 * Parse a Landmark WITSML-style tab-delimited survey export.
 * This is a thin wrapper around parseCSV with tab-separated detection already handled.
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
    name:      survey.name,
    vsAzimuth: survey.vsAzimuth,
    origin:    survey.origin,
    stats:     survey.stats(),
    stations:  survey.getStations(),
    results:   survey.getAll()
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
//# sourceMappingURL=welltraj.cjs.js.map
