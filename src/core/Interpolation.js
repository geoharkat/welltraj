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

import { dogleg, ratioFactor, tangent, slerp, orientation, withDerived } from './MinCurvature.js';

const D2R = Math.PI / 180;
const MD_TOL = 1e-6;

/**
 * Interpolate (or extrapolate) survey position at a given measured depth.
 * @param {import('./MinCurvature.js').SurveyResult[]} results
 * @param {number} md - Target measured depth
 * @param {number} [vsAzimuth=0] - VS reference azimuth (°)
 * @returns {import('./MinCurvature.js').SurveyResult|null}
 */
export function atMD(results, md, vsAzimuth = 0) {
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
export function atTVD(results, tvd, vsAzimuth = 0) {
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
export function atVS(results, vs, vsAzimuth) {
  if (!results || results.length === 0) return null;
  const azimuth = vsAzimuth ?? _vsAzimuthOf(results);
  const c = Math.cos(azimuth * D2R), s = Math.sin(azimuth * D2R);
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
    return Math.atan2(nn * ev - ne * nv, ee * nv - ne * ev) / D2R;
  }
  // All stations on one horizontal line: match the farthest one
  const far = results.reduce((m, r) => Math.hypot(r.north, r.east) > Math.hypot(m.north, m.east) ? r : m);
  const h = Math.hypot(far.north, far.east);
  if (h < MD_TOL) return 0;
  const bearing = Math.atan2(far.east, far.north);
  return (bearing + Math.acos(Math.max(-1, Math.min(1, far.vs / h)))) / D2R;
}
