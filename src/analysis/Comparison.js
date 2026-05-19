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

const D2R = Math.PI / 180;

/**
 * Compare every station in `actual` against the corresponding point on `plan`.
 * Plan is interpolated at each actual MD using the plan Survey's `atMD()`.
 *
 * @param {import('../core/Survey.js').Survey} actualSurvey  - Measured (as-drilled) survey
 * @param {import('../core/Survey.js').Survey} planSurvey    - Planned trajectory
 * @returns {ComparisonResult[]}
 */
export function compareSurveys(actualSurvey, planSurvey) {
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
export function comparePoints(actual, plan) {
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
    actual
  };
}

/**
 * Find the closest point on the plan trajectory to a given 3D position.
 * @param {import('../core/Survey.js').Survey} planSurvey
 * @param {{ north:number, east:number, tvd:number }} point
 * @returns {{ md:number, distance:number, point: import('../core/MinCurvature.js').SurveyResult }}
 */
export function closestPlanPoint(planSurvey, point) {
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
export function landingAccuracy(actualSurvey, target) {
  const last = actualSurvey.get(-1);
  if (!last) return null;

  const tvdError   = last.tvd   - target.tvd;
  const northError = last.north - target.north;
  const eastError  = last.east  - target.east;
  const horizontalError = Math.sqrt(northError * northError + eastError * eastError);
  const totalError = Math.sqrt(northError * northError + eastError * eastError + tvdError * tvdError);

  return { tvdError, northError, eastError, horizontalError, totalError };
}
