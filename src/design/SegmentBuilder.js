/**
 * @module SegmentBuilder
 * @description Fluent API for building trajectories segment-by-segment.
 * Each method appends a segment and returns `this` for chaining.
 *
 * @example
 * const survey = new SegmentBuilder({ azimuth: 45, mdStep: 5 })
 *   .vertical(500)
 *   .build(30, 3)
 *   .hold(400)
 *   .build(60, 3)
 *   .hold(800)
 *   .toSurvey({ name: 'My Well', vsAzimuth: 45 });
 */

import { Survey } from '../core/Survey.js';
import { dogleg, tangent, slerp, orientation, normalizeAzimuth } from '../core/MinCurvature.js';

const VERTICAL = 1e-6;   // inclination (°) below which the azimuth has no effect

export class SegmentBuilder {
  /**
   * @param {Object} [options]
   * @param {number} [options.azimuth=0]  - Default drilling azimuth (°)
   * @param {number} [options.mdStep=10]  - MD increment for generated stations
   * @param {number} [options.startMD=0]  - Starting MD
   */
  constructor(options = {}) {
    this._mdStep = options.mdStep ?? 10;
    if (!(this._mdStep > 0)) throw new Error('SegmentBuilder: mdStep must be greater than 0');
    this._stations = [];
    this._currentMD  = options.startMD ?? 0;
    this._currentInc = 0;
    this._currentAzi = normalizeAzimuth(options.azimuth ?? 0);

    // Seed first station
    this._push(this._currentMD, 0, this._currentAzi);
  }

  // ───────────────── Segment methods ─────────────────

  /**
   * Drill vertically for `length` MD units. The well must already be vertical.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  vertical(length) {
    if (this._currentInc > VERTICAL) {
      throw new Error(`SegmentBuilder.vertical: the well is at ${this._currentInc}°; use drop(0, rate) first`);
    }
    return this.hold(length);
  }

  /**
   * Curve from the current orientation to `targetInc` (and `azimuth`, if given) along one
   * circular arc whose dogleg severity equals `buildRate`. From vertical, the new azimuth
   * applies from the kick-off point.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} buildRate  - Dogleg severity of the arc (°/30 units)
   * @param {number} [azimuth]  - Final azimuth (°)
   * @returns {SegmentBuilder}
   */
  build(targetInc, buildRate, azimuth) {
    if (!(buildRate > 0)) throw new Error('SegmentBuilder.build: buildRate must be > 0');
    if (!(targetInc >= 0 && targetInc <= 180)) {
      throw new Error('SegmentBuilder.build: targetInc must be within 0–180°');
    }
    const azi = azimuth === undefined ? this._currentAzi : normalizeAzimuth(azimuth);

    if (this._currentInc <= VERTICAL) {
      // A vertical station may take any azimuth without moving the path
      this._currentAzi = azi;
      this._stations[this._stations.length - 1].azi = azi;
    }

    const angle = dogleg(this._currentInc, this._currentAzi, targetInc, azi);
    if (angle > 179) throw new Error('SegmentBuilder.build: the change of direction is too close to 180°');
    if (angle >= 0.001) {
      const start = this._currentMD;
      const length = angle / buildRate * 30;
      const t1 = tangent(this._currentInc, this._currentAzi), t2 = tangent(targetInc, azi);
      const steps = Math.ceil(length / this._mdStep - 1e-9);
      for (let i = 1; i < steps; i++) {
        const o = orientation(slerp(t1, t2, i / steps), azi);
        this._push(start + length * i / steps, o.inc, o.azi);
      }
      this._push(start + length, targetInc, azi);
      this._currentMD = start + length;
    }
    this._currentInc = targetInc;
    this._currentAzi = azi;
    return this;
  }

  /**
   * Drop inclination from current angle to `targetInc` at `dropRate` (°/30 units).
   * Syntactic alias for build() with a decreasing inclination.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} dropRate   - Drop rate (°/30 units, positive value)
   * @param {number} [azimuth]
   * @returns {SegmentBuilder}
   */
  drop(targetInc, dropRate, azimuth) {
    return this.build(targetInc, dropRate, azimuth);
  }

  /**
   * Hold current inclination and azimuth for `length` MD units.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  hold(length) {
    if (!(length >= 0)) throw new Error('SegmentBuilder: segment length must be 0 or more');
    if (length === 0) return this;
    const start = this._currentMD;
    const steps = Math.ceil(length / this._mdStep - 1e-9);
    for (let i = 1; i <= steps; i++) {
      this._push(start + length * i / steps, this._currentInc, this._currentAzi);
    }
    this._currentMD = start + length;
    return this;
  }

  /**
   * Turn azimuth from current to `targetAzi` (shortest way) while holding inclination.
   * `turnRate` is the rate of azimuth change; the dogleg severity is lower, by roughly
   * a factor sin(inclination).
   * @param {number} targetAzi  - Final azimuth (°)
   * @param {number} turnRate   - Azimuth change (°/30 units)
   * @returns {SegmentBuilder}
   */
  turn(targetAzi, turnRate) {
    if (!(turnRate > 0)) throw new Error('SegmentBuilder.turn: turnRate must be > 0');
    const delta = _aziDelta(this._currentAzi, targetAzi);
    if (Math.abs(delta) < 0.001) return this;
    const start = this._currentMD;
    const from = this._currentAzi;
    const length = Math.abs(delta) / turnRate * 30;
    const steps = Math.ceil(length / this._mdStep - 1e-9);
    for (let i = 1; i <= steps; i++) {
      this._push(start + length * i / steps, this._currentInc, from + delta * i / steps);
    }
    this._currentMD  = start + length;
    this._currentAzi = normalizeAzimuth(targetAzi);
    return this;
  }

  /**
   * Add a single raw station (override everything).
   * @param {number} md
   * @param {number} inc
   * @param {number} azi
   * @returns {SegmentBuilder}
   */
  station(md, inc, azi) {
    if (!(md > this._currentMD)) throw new Error('SegmentBuilder.station: MD must be increasing');
    this._push(md, inc, azi);
    this._currentMD  = md;
    this._currentInc = inc;
    this._currentAzi = normalizeAzimuth(azi);
    return this;
  }

  // ───────────────── Output ─────────────────

  /**
   * Return the raw station array.
   * @returns {Array<{md:number, inc:number, azi:number}>}
   */
  getStations() {
    return this._stations.map(s => ({ ...s }));
  }

  /**
   * Build and return a Survey.
   * @param {Object} [options] - Survey constructor options
   * @returns {Survey}
   */
  toSurvey(options = {}) {
    const s = new Survey(options);
    s.setStations(this._stations);
    return s;
  }

  // ───────────────── Internal ─────────────────

  _push(md, inc, azi) {
    this._stations.push({ md, inc, azi: normalizeAzimuth(azi) });
  }
}

/** Shortest-arc azimuth delta (signed, -180 to +180). */
function _aziDelta(from, to) {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}
