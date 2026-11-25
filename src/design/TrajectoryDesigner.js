/**
 * @module TrajectoryDesigner
 * @description Generate a build-and-hold (J profile) trajectory from high-level inputs:
 * KOP, build rate, azimuth, and target (TVD + VS or TVD + N/E).
 * Solves the hold inclination exactly and returns a Survey that ends on the target.
 */

import { Survey } from '../core/Survey.js';
import { normalizeAzimuth } from '../core/MinCurvature.js';

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * @typedef {Object} TrajectoryTarget
 * @property {number} tvd            - Target True Vertical Depth
 * @property {number} [vs]           - Horizontal distance to the target along the drilling azimuth
 * @property {number} [north]        - Target northing (alternative to vs, used with east)
 * @property {number} [east]         - Target easting
 * @property {number} [tolerance=10] - Allowed sideways miss when an azimuth is also given
 */

/**
 * @typedef {Object} TrajectoryDesignOptions
 * @property {number}   [kop=0]       - Kick-Off Point measured depth
 * @property {number}   [azimuth]     - Drilling azimuth (°). Taken from target north/east when
 *                                      omitted, otherwise 0
 * @property {number}   [buildRate=3] - Build rate (°/30 units)
 * @property {number}   [maxInc=90]   - Maximum inclination (°)
 * @property {number}   [surfaceMD=0] - Measured depth at surface (TVD 0)
 * @property {number}   [mdStep=10]   - MD increment for generated stations
 * @property {TrajectoryTarget} target
 * @property {string}   [name]
 * @property {number}   [vsAzimuth]   - defaults to the drilling azimuth
 */

export class TrajectoryDesigner {
  /**
   * @param {TrajectoryDesignOptions} options
   */
  constructor(options = {}) {
    this.kop       = options.kop       ?? 0;
    this.azimuth   = options.azimuth;
    this.buildRate = options.buildRate ?? 3;
    this.maxInc    = options.maxInc    ?? 90;
    this.surfaceMD = options.surfaceMD ?? 0;
    this.mdStep    = options.mdStep    ?? 10;
    this.target    = options.target    ?? null;
    this.name      = options.name      ?? 'Designed Well';
    this.vsAzimuth = options.vsAzimuth;
  }

  /**
   * Solve the geometry and return a Survey: vertical → build → hold to the target.
   * @returns {Survey}
   * @throws {Error} when the target cannot be reached with these parameters
   */
  design() {
    const { azimuth, distance } = this._resolveDirection();
    const { holdInc, holdLength } = this._solve(distance);

    const buildLength = holdInc / this.buildRate * 30;
    const endOfBuild = this.kop + buildLength;
    const stations = [{ md: this.surfaceMD, inc: 0, azi: azimuth }];
    const push = (md, inc) => {
      if (md - stations[stations.length - 1].md > 1e-6) stations.push({ md, inc, azi: azimuth });
    };
    const section = (from, to, incAt) => {
      const n = Math.ceil((to - from) / this.mdStep - 1e-9);
      for (let i = 1; i <= n; i++) {
        const md = i === n ? to : from + i * this.mdStep;
        push(md, incAt(md));
      }
    };

    push(this.kop, 0);
    if (buildLength > 1e-6) {
      section(this.kop, endOfBuild, md => Math.min(holdInc, (md - this.kop) / buildLength * holdInc));
    }
    section(endOfBuild, endOfBuild + holdLength, () => holdInc);

    const survey = new Survey({
      name: this.name,
      vsAzimuth: this.vsAzimuth ?? azimuth,
      origin: { tvd: 0, north: 0, east: 0 }
    });
    survey.setStations(stations);
    return survey;
  }

  /** @private Drilling azimuth and horizontal distance to the target. */
  _resolveDirection() {
    if (!this.target) throw new Error('TrajectoryDesigner: target is required');
    const { vs, north, east, tolerance = 10 } = this.target;
    const given = this.azimuth === undefined ? undefined : normalizeAzimuth(this.azimuth);

    if (vs !== undefined) {
      if (!(Number.isFinite(vs) && vs >= 0)) throw new Error('TrajectoryDesigner: target.vs must be 0 or more');
      return { azimuth: given ?? 0, distance: vs };
    }
    if (north === undefined && east === undefined) return { azimuth: given ?? 0, distance: 0 };
    if (!Number.isFinite(north) || !Number.isFinite(east)) {
      throw new Error('TrajectoryDesigner: give both target.north and target.east');
    }

    const horizontal = Math.hypot(north, east);
    const bearing = horizontal > 1e-9 ? normalizeAzimuth(Math.atan2(east, north) * R2D) : (given ?? 0);
    if (given === undefined) return { azimuth: bearing, distance: horizontal };

    const along = north * Math.cos(given * D2R) + east * Math.sin(given * D2R);
    const across = Math.abs(north * Math.sin(given * D2R) - east * Math.cos(given * D2R));
    if (across > tolerance || along < -tolerance) {
      throw new Error(`TrajectoryDesigner: azimuth ${given}° misses the target; the bearing to it is ${bearing.toFixed(2)}°`);
    }
    return { azimuth: given, distance: Math.max(0, along) };
  }

  /**
   * @private
   * Build radius R, then hold inclination θ and hold length L such that
   *   horizontal = R(1 − cos θ) + L sin θ
   *   vertical   = R sin θ + L cos θ      (below the kick-off point)
   */
  _solve(horizontal) {
    const tvd = this.target.tvd;
    if (!(this.buildRate > 0)) throw new Error('TrajectoryDesigner: buildRate must be greater than 0');
    if (!(this.mdStep > 0)) throw new Error('TrajectoryDesigner: mdStep must be greater than 0');
    if (!(this.kop >= this.surfaceMD)) throw new Error('TrajectoryDesigner: kop cannot be above surfaceMD');
    if (!Number.isFinite(tvd)) throw new Error('TrajectoryDesigner: target.tvd is required');

    const vertical = tvd - (this.kop - this.surfaceMD);
    if (!(vertical > 0)) throw new Error('TrajectoryDesigner: the target TVD must be deeper than the kick-off point');

    const radius = 30 / (this.buildRate * D2R);
    const reach = Math.hypot(radius - horizontal, vertical);
    if (reach < radius - 1e-9) {
      throw new Error('TrajectoryDesigner: the target cannot be reached; increase buildRate or use a shallower kop');
    }
    const theta = Math.atan2(vertical, radius - horizontal) - Math.acos(Math.min(1, radius / reach));
    const holdInc = Math.max(0, theta * R2D);
    if (holdInc > this.maxInc + 1e-6) {
      throw new Error(`TrajectoryDesigner: the target needs ${holdInc.toFixed(2)}° inclination, above maxInc ${this.maxInc}°`);
    }
    const holdLength = Math.sqrt(Math.max(0, reach * reach - radius * radius));
    return { holdInc, holdLength };
  }
}
