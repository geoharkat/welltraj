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
 * @property {number}  [maxBuildRate]    - Max rate of inclination increase (°/30m)
 * @property {number}  [maxDropRate]     - Max rate of inclination decrease (°/30m)
 * @property {number}  [maxMD]           - Max allowed measured depth
 * @property {number}  [targetTVD]       - Expected target TVD
 * @property {number}  [targetNorth]     - Expected target northing. With neither northing nor
 * @property {number}  [targetEast]      -   easting, only the TVD of the last station is checked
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
    targetTVD, targetNorth, targetEast, targetTolerance = 10
  } = constraints;
  const EPS = 1e-6;   // ignore floating-point noise on a value sitting exactly on a limit

  for (const r of results) {
    // DLS check
    if (maxDLS !== undefined && r.dls > maxDLS + EPS) {
      violations.push({
        type: 'MAX_DLS', severity: 'error',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds limit of ${maxDLS}°/30m`,
        md: r.md, value: r.dls, limit: maxDLS
      });
    } else if (warnDLS !== undefined && r.dls > warnDLS + EPS) {
      violations.push({
        type: 'WARN_DLS', severity: 'warning',
        message: `DLS ${r.dls.toFixed(2)}°/30m exceeds warning threshold of ${warnDLS}°/30m`,
        md: r.md, value: r.dls, limit: warnDLS
      });
    }

    // Inclination checks
    if (r.inc > maxInc + EPS) {
      violations.push({
        type: 'MAX_INC', severity: 'error',
        message: `Inclination ${r.inc.toFixed(2)}° exceeds maximum of ${maxInc}°`,
        md: r.md, value: r.inc, limit: maxInc
      });
    }
    if (r.inc < minInc - EPS) {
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

  // Build/drop rate checks (per segment, inclination change only)
  if (maxBuildRate !== undefined || maxDropRate !== undefined) {
    for (let i = 1; i < results.length; i++) {
      const r0 = results[i - 1], r1 = results[i];
      if (!(r1.md > r0.md)) continue;
      const rate = (r1.inc - r0.inc) / (r1.md - r0.md) * 30;

      if (maxBuildRate !== undefined && rate > maxBuildRate + EPS) {
        violations.push({
          type: 'MAX_BUILD_RATE', severity: 'error',
          message: `Build rate ${rate.toFixed(2)}°/30m exceeds limit of ${maxBuildRate}°/30m at MD ${r1.md}`,
          md: r1.md, value: rate, limit: maxBuildRate
        });
      }
      if (maxDropRate !== undefined && -rate > maxDropRate + EPS) {
        violations.push({
          type: 'MAX_DROP_RATE', severity: 'error',
          message: `Drop rate ${(-rate).toFixed(2)}°/30m exceeds limit of ${maxDropRate}°/30m at MD ${r1.md}`,
          md: r1.md, value: -rate, limit: maxDropRate
        });
      }
    }
  }

  // Landing target check
  if (targetTVD !== undefined) {
    const last = results[results.length - 1];
    const horizontal = targetNorth !== undefined || targetEast !== undefined;
    const dn = horizontal ? last.north - (targetNorth ?? 0) : 0;
    const de = horizontal ? last.east  - (targetEast  ?? 0) : 0;
    const miss = Math.hypot(dn, de, last.tvd - targetTVD);

    if (miss > targetTolerance) {
      violations.push({
        type: 'TARGET_MISS', severity: 'error',
        message: `Well TD misses target by ${miss.toFixed(1)} (tolerance: ${targetTolerance})`,
        md: last.md, value: miss, limit: targetTolerance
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
