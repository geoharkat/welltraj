/**
 * @module Survey
 * @description Survey class — the central object for well trajectory data.
 * Wraps raw station data, computes derived quantities, and exposes interpolation.
 */

import { compute, normalizeStations, stats as mcStats } from './MinCurvature.js';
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
