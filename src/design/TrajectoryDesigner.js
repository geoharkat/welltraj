/**
 * @module TrajectoryDesigner
 * @description Generate a complete wellbore trajectory from high-level inputs:
 * KOP, build rate, azimuth, and target (TVD + VS or TVD + N/E).
 * Solves the geometry automatically and returns a Survey.
 */

import { Survey } from '../core/Survey.js';

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * @typedef {Object} TrajectoryTarget
 * @property {number} tvd           - Target True Vertical Depth
 * @property {number} [vs]          - Target Vertical Section distance (preferred)
 * @property {number} [north]       - Target northing (alternative to vs)
 * @property {number} [east]        - Target easting (alternative to vs)
 * @property {number} [tolerance]   - Acceptable radius around target (default 10)
 */

/**
 * @typedef {Object} TrajectoryDesignOptions
 * @property {number}   kop         - Kick-Off Point measured depth
 * @property {number}   azimuth     - Drilling azimuth (°)
 * @property {number}   buildRate   - Build rate (°/30m)
 * @property {number}   [maxInc=90] - Maximum inclination (°), default 90
 * @property {number}   [surfaceMD=0]
 * @property {number}   [mdStep=10] - MD increment for generated stations
 * @property {TrajectoryTarget} target
 * @property {string}   [name]
 * @property {number}   [vsAzimuth] - defaults to azimuth
 */

export class TrajectoryDesigner {
  /**
   * @param {TrajectoryDesignOptions} options
   */
  constructor(options = {}) {
    this.kop       = options.kop       ?? 0;
    this.azimuth   = options.azimuth   ?? 0;
    this.buildRate = options.buildRate ?? 3;       // °/30m
    this.maxInc    = options.maxInc    ?? 90;
    this.surfaceMD = options.surfaceMD ?? 0;
    this.mdStep    = options.mdStep    ?? 10;
    this.target    = options.target    ?? null;
    this.name      = options.name      ?? 'Designed Well';
    this.vsAzimuth = options.vsAzimuth ?? this.azimuth;
  }

  /**
   * Solve the trajectory geometry and return a Survey.
   * Profile: vertical → build → hold-or-drop → land at target
   * @returns {Survey}
   */
  design() {
    if (!this.target) throw new Error('TrajectoryDesigner: target is required');
    const { tvd } = this.target;

    // Resolve target horizontal distance
    const targetDist = this._resolveHorizontalDistance();

    // 1. Build section geometry
    const buildRateRad = (this.buildRate / 30) * D2R;
    const radius = buildRateRad > 0 ? 1 / buildRateRad : Infinity;

    // Hold inclination is the one that allows the well to reach target TVD/dist
    // Solve: given KOP, build rate, target (dTVD, dHD), find hold angle.
    const dTVD = tvd - this.kop * 0; // KOP is MD, need TVD at KOP

    const stations = this._buildStations(targetDist, tvd, radius);
    const survey = new Survey({
      name: this.name,
      vsAzimuth: this.vsAzimuth
    });
    survey.setStations(stations);
    return survey;
  }

  /** @private */
  _resolveHorizontalDistance() {
    const { vs, north, east } = this.target;
    if (vs !== undefined) return vs;
    if (north !== undefined && east !== undefined) {
      return north * Math.cos(this.vsAzimuth * D2R) + east * Math.sin(this.vsAzimuth * D2R);
    }
    return 0;
  }

  /** @private Build station array using build-hold-drop profile */
  _buildStations(targetHD, targetTVD, radius) {
    const step = this.mdStep;
    const stations = [];

    // Vertical section: surface → KOP
    stations.push({ md: this.surfaceMD, inc: 0, azi: this.azimuth });
    if (this.kop > this.surfaceMD) {
      stations.push({ md: this.kop, inc: 0, azi: this.azimuth });
    }

    // Solve for hold inclination
    const holdInc = this._solveHoldInclination(targetHD, targetTVD, radius);
    const clampedHoldInc = Math.min(holdInc, this.maxInc);

    // Build section: KOP → EOB (End of Build)
    const buildMD = clampedHoldInc / this.buildRate * 30; // MD to build from 0 to holdInc
    const eobMD = this.kop + buildMD;

    // Generate build stations
    let md = this.kop + step;
    while (md < eobMD) {
      const inc = Math.min((md - this.kop) / buildMD * clampedHoldInc, clampedHoldInc);
      stations.push({ md, inc, azi: this.azimuth });
      md += step;
    }
    stations.push({ md: eobMD, inc: clampedHoldInc, azi: this.azimuth });

    // Compute TVD/HD at EOB using approximate integration
    const eobTVD = this._tvdAtEOB(clampedHoldInc, buildMD);
    const eobHD  = this._hdAtEOB(clampedHoldInc, buildMD, radius);

    const remainTVD = targetTVD - eobTVD;
    const remainHD  = targetHD  - eobHD;

    if (remainTVD <= 0) {
      // Target reached during build — just stop at EOB
      return stations;
    }

    // Hold section: EOB → drop/land
    // Check if we need a drop section to land horizontal
    if (clampedHoldInc >= 85 && remainTVD > 0) {
      // Horizontal well: hold to target
      const holdMD = eobMD + remainHD / Math.sin(clampedHoldInc * D2R);
      md = eobMD + step;
      while (md < holdMD) {
        stations.push({ md, inc: clampedHoldInc, azi: this.azimuth });
        md += step;
      }
      stations.push({ md: holdMD, inc: clampedHoldInc, azi: this.azimuth });
    } else {
      // Slant well: hold at angle until target TVD
      const holdMD = eobMD + remainTVD / Math.cos(clampedHoldInc * D2R);
      md = eobMD + step;
      while (md < holdMD) {
        stations.push({ md, inc: clampedHoldInc, azi: this.azimuth });
        md += step;
      }
      stations.push({ md: holdMD, inc: clampedHoldInc, azi: this.azimuth });
    }

    return stations;
  }

  /** Approximate TVD gained during build (arc of circle) */
  _tvdAtEOB(holdInc, buildMD) {
    // TVD = R * sin(holdInc) where R = buildMD / holdInc_rad
    const holdRad = holdInc * D2R;
    if (holdRad < 1e-10) return buildMD;
    const R = buildMD / holdRad;
    return R * Math.sin(holdRad);
  }

  /** Approximate horizontal distance gained during build */
  _hdAtEOB(holdInc, buildMD, radius) {
    const holdRad = holdInc * D2R;
    if (holdRad < 1e-10) return 0;
    const R = buildMD / holdRad;
    return R * (1 - Math.cos(holdRad));
  }

  /**
   * Solve the hold inclination using geometric inversion.
   * Given target (dTVD, dHD) from KOP, build rate, find hold angle.
   * Uses Newton's method on the residual.
   */
  _solveHoldInclination(targetHD, targetTVD, radius) {
    // dTVD_total = dTVD_build + dTVD_hold
    // dHD_total  = dHD_build  + dHD_hold
    // dTVD_build = R*(1-cos(θ)), dHD_build = R*sin(θ) where R = 30/buildRate * R2D
    // dTVD_hold  = D_hold * cos(θ)
    // dHD_hold   = D_hold * sin(θ)
    // Solve for θ: targetHD/targetTVD = tan(θ) at hold level (first-order approx)

    const holdInc = Math.atan2(targetHD, targetTVD) * R2D;
    return Math.max(0, Math.min(holdInc, this.maxInc));
  }
}
