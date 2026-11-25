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

import { atMD } from '../core/Interpolation.js';
import { densify, prepareTrajectory, closestOnTrajectory } from '../core/Closest.js';

const D2R = Math.PI / 180;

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
export function scanAntiCollision(designSurvey, offsetWells, options = {}) {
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
export function minSeparationFactor(designSurvey, offsetWells, options = {}) {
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
export function uncertaintyRadius(result, errors = {}) {
  const { depthFactor = 0.0035, incError = 0.2, aziError = 0.5 } = errors;
  const { md, inc } = result;
  if (!Number.isFinite(md) || !Number.isFinite(inc)) {
    throw new Error('uncertaintyRadius: result needs numeric md and inc');
  }
  return Math.hypot(
    depthFactor * md,
    incError * D2R * md,
    aziError * D2R * md * Math.sin(inc * D2R)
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
export function separationFactor(a, b, radiusA = 0.15, radiusB = 0.15, options = {}) {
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
export function distanceProfile(designSurvey, offsetWells, options = {}) {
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
