/**
 * @module Survey
 * @description Survey class — the central object for well trajectory data.
 * Wraps raw station data, computes derived quantities, and exposes interpolation.
 */

import { compute, stats as mcStats } from './MinCurvature.js';
import { atMD, atTVD, atVS } from './Interpolation.js';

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
export class Survey {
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
  stats() { return mcStats(this._results); }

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
