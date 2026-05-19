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
export function validate(survey, constraints = {}) {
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
    const missH  = Math.sqrt(dn * dn + de * de);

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
export function passes(survey, constraints) {
  return validate(survey, constraints).filter(v => v.severity === 'error').length === 0;
}

/**
 * Summarize violations into a compact report string.
 * @param {ConstraintViolation[]} violations
 * @returns {string}
 */
export function summarize(violations) {
  if (violations.length === 0) return 'All constraints satisfied.';
  const errors   = violations.filter(v => v.severity === 'error').length;
  const warnings = violations.filter(v => v.severity === 'warning').length;
  const lines = [`${errors} error(s), ${warnings} warning(s):`];
  violations.forEach(v => lines.push(`  [${v.severity.toUpperCase()}] MD ${v.md}: ${v.message}`));
  return lines.join('\n');
}
