/**
 * @module Parser
 * @description Parse structured survey input from JSON or CSV.
 * Supports multiple column name conventions and LAS-style headers.
 */

import { Survey } from '../core/Survey.js';

/**
 * Parse survey data from any supported format.
 * Auto-detects format from string content or object shape.
 *
 * @param {string|Object|Array} input
 * @param {Object} [options] - Survey constructor options
 * @returns {Survey}
 */
export function parse(input, options = {}) {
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
export function parseCSV(text, options = {}) {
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
export function parseJSON(input, options = {}) {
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
export function parseLAS(text, options = {}) {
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
export function parseWITSML(text, options = {}) {
  return Survey.fromCSV(text, options);
}
