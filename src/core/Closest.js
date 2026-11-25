/**
 * @module Closest
 * @description Closest point of a trajectory to a position, searched along the whole
 * path (not only at survey stations).
 */

import { atMD } from './Interpolation.js';

/** Stations plus arc points no more than `spacing` of measured depth apart. */
export function densify(results, spacing) {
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
export function prepareTrajectory(results, spacing = 2) {
  return { results, path: densify(results, spacing) };
}

/**
 * @param {{ results:Array, path:Array }} trajectory - from prepareTrajectory()
 * @param {{ north:number, east:number, tvd:number }} p
 * @returns {{ md:number, distance:number, point:import('./MinCurvature.js').SurveyResult }}
 */
export function closestOnTrajectory(trajectory, p) {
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
