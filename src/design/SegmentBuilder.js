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

const D2R = Math.PI / 180;

export class SegmentBuilder {
  /**
   * @param {Object} [options]
   * @param {number} [options.azimuth=0]  - Default drilling azimuth (°)
   * @param {number} [options.mdStep=10]  - MD increment for generated stations
   * @param {number} [options.startMD=0]  - Starting MD
   */
  constructor(options = {}) {
    this._azimuth = options.azimuth ?? 0;
    this._mdStep  = options.mdStep  ?? 10;
    this._stations = [];
    this._currentMD  = options.startMD ?? 0;
    this._currentInc = 0;
    this._currentAzi = this._azimuth;

    // Seed first station
    this._push(this._currentMD, 0, this._azimuth);
  }

  // ───────────────── Segment methods ─────────────────

  /**
   * Drill vertically downward (inc = 0) for `length` MD units.
   * @param {number} length - MD distance
   * @returns {SegmentBuilder}
   */
  vertical(length) {
    if (this._currentInc !== 0) {
      // Close any prior inclination to 0 — not physical without a drop segment.
      // Warn but allow; user should chain .drop() first if needed.
    }
    const endMD = this._currentMD + length;
    this._interpolate(endMD, 0, this._currentAzi);
    return this;
  }

  /**
   * Build inclination from current angle to `targetInc` at `buildRate` (°/30m).
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} buildRate  - Build rate (°/30m)
   * @param {number} [azimuth]  - Optional azimuth override
   * @returns {SegmentBuilder}
   */
  build(targetInc, buildRate, azimuth) {
    if (buildRate <= 0) throw new Error('SegmentBuilder.build: buildRate must be > 0');
    const azi = azimuth ?? this._currentAzi;
    const deltaInc = targetInc - this._currentInc;
    if (Math.abs(deltaInc) < 0.001) return this;
    const mdLength = Math.abs(deltaInc) / buildRate * 30;
    const endMD = this._currentMD + mdLength;
    this._interpolate(endMD, targetInc, azi);
    return this;
  }

  /**
   * Drop inclination from current angle to `targetInc` at `dropRate` (°/30m).
   * Syntactic alias for build() with a decreasing inclination.
   * @param {number} targetInc  - Final inclination (°)
   * @param {number} dropRate   - Drop rate (°/30m, positive value)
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
    const endMD = this._currentMD + length;
    this._interpolate(endMD, this._currentInc, this._currentAzi);
    return this;
  }

  /**
   * Turn azimuth from current to `targetAzi` while holding inclination.
   * @param {number} targetAzi  - Final azimuth (°)
   * @param {number} turnRate   - Turn rate (°/30m)
   * @returns {SegmentBuilder}
   */
  turn(targetAzi, turnRate) {
    if (turnRate <= 0) throw new Error('SegmentBuilder.turn: turnRate must be > 0');
    const deltaAzi = _aziDelta(this._currentAzi, targetAzi);
    const mdLength = Math.abs(deltaAzi) / turnRate * 30;
    const endMD = this._currentMD + mdLength;

    let md = this._currentMD + this._mdStep;
    while (md < endMD) {
      const t = (md - this._currentMD) / mdLength;
      const azi = (this._currentAzi + t * deltaAzi + 360) % 360;
      this._push(md, this._currentInc, azi);
      md += this._mdStep;
    }
    this._push(endMD, this._currentInc, targetAzi);
    this._currentMD  = endMD;
    this._currentAzi = targetAzi;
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
    if (md <= this._currentMD) throw new Error('SegmentBuilder.station: MD must be increasing');
    this._push(md, inc, azi);
    this._currentMD  = md;
    this._currentInc = inc;
    this._currentAzi = (azi + 360) % 360;
    return this;
  }

  // ───────────────── Output ─────────────────

  /**
   * Return the raw station array.
   * @returns {Array<{md:number, inc:number, azi:number}>}
   */
  getStations() {
    return [...this._stations];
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
    this._stations.push({ md, inc: +inc.toFixed(6), azi: ((+azi) + 360) % 360 });
  }

  /** Generate interpolated stations from current position to [endMD, endInc, endAzi]. */
  _interpolate(endMD, endInc, endAzi) {
    const startMD  = this._currentMD;
    const startInc = this._currentInc;
    const startAzi = this._currentAzi;
    const length   = endMD - startMD;

    if (length <= 0) return;

    const steps = Math.ceil(length / this._mdStep);
    const actualStep = length / steps;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const md  = startMD + i * actualStep;
      const inc = startInc + t * (endInc - startInc);
      const azi = (startAzi + t * _aziDelta(startAzi, endAzi) + 360) % 360;
      this._push(md, inc, azi);
    }

    this._currentMD  = endMD;
    this._currentInc = endInc;
    this._currentAzi = (endAzi + 360) % 360;
  }
}

/** Shortest-arc azimuth delta (signed, -180 to +180). */
function _aziDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}
