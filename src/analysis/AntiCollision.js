/**
 * @module AntiCollision
 * @description Anti-collision analysis: separation factor calculation,
 * offset well scanning, and simplified ISCWSA MWD uncertainty ellipses.
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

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
export function scanAntiCollision(designSurvey, offsetWells, options = {}) {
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
export function minSeparationFactor(designSurvey, offsetWells) {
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
export function uncertaintyRadius(result, errors = {}) {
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
export function separationFactor(a, b, ra = 0.15, rb = 0.15) {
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
export function distanceProfile(designSurvey, offsetWells) {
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
