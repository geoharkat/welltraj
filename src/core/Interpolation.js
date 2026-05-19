/**
 * @module Interpolation
 * @description Survey interpolation and extrapolation along a computed trajectory.
 * All functions accept the results array from MinCurvature.compute().
 */

import { segment } from './MinCurvature.js';

const D2R = Math.PI / 180;

/**
 * Interpolate (or extrapolate) survey position at a given measured depth.
 * Uses single-segment minimum curvature between the two bounding stations.
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} md - Target measured depth
 * @param {number} [vsAzimuth=0] - VS reference azimuth (°)
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
export function atMD(results, md, vsAzimuth = 0) {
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
export function atTVD(results, tvd, vsAzimuth = 0) {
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
export function atVS(results, vs, vsAzimuth = 0) {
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
  const iRad = station.inc * D2R;
  const aRad = station.azi * D2R;
  const tvd   = station.tvd   + dmd * Math.cos(iRad);
  const north = station.north + dmd * Math.sin(iRad) * Math.cos(aRad);
  const east  = station.east  + dmd * Math.sin(iRad) * Math.sin(aRad);
  return _buildResult(targetMD, station.inc, station.azi, tvd, north, east, vsAzimuth, 0, 0);
}

/** Assemble a full SurveyResult from components. */
function _buildResult(md, inc, azi, tvd, north, east, vsAzimuth, dls, dl) {
  const vsRad = vsAzimuth * D2R;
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
