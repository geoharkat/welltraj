/**
 * @module Optimizer
 * @description Multi-objective Pareto optimization for well trajectory design.
 * Minimizes: measured depth (MD), tortuosity (total dogleg), and collision risk (proximity to offset wells).
 * Returns the full Pareto front plus the knee-point (balanced trade-off via Chebyshev distance).
 */

import { TrajectoryDesigner } from './TrajectoryDesigner.js';
import { minSeparationFactor } from '../analysis/AntiCollision.js';

/**
 * @typedef {Object} DesignCandidate
 * @property {import('../core/Survey.js').Survey} survey   - Computed survey
 * @property {number} md          - Total measured depth
 * @property {number} tortuosity  - Sum of dogleg angles (°)
 * @property {number} collision   - Sum over offsets of 1 / minimum separation factor
 *                                 (0 = no offsets, higher = worse)
 * @property {Object} params      - Design parameters that produced this candidate
 */

/**
 * @typedef {Object} OptimizerOptions
 * @property {Object} baseOptions         - Base TrajectoryDesigner options (target, azimuth, etc.)
 * @property {number[]} buildRates        - Build rate samples to try (°/30m)
 * @property {number[]} kopValues         - KOP depth samples to try
 * @property {number[]} [azimuthValues]   - Azimuth perturbations around base azimuth
 * @property {Array<import('../analysis/AntiCollision.js').OffsetWell>} [offsetWells]
 * @property {import('../analysis/AntiCollision.js').AntiCollisionOptions} [antiCollision]
 * @property {number[]} [weights]         - Objective weights [wMD, wTortuosity, wCollision], default [1,1,1]
 */

export class Optimizer {
  /**
   * @param {OptimizerOptions} options
   */
  constructor(options = {}) {
    this.baseOptions   = options.baseOptions   ?? {};
    this.buildRates    = options.buildRates    ?? [2, 3, 4, 5];
    this.kopValues     = options.kopValues     ?? [300, 500, 700, 1000];
    this.azimuthValues = options.azimuthValues ?? [this.baseOptions.azimuth];
    this.offsetWells   = options.offsetWells   ?? [];
    this.antiCollision = options.antiCollision ?? {};
    this.weights       = options.weights       ?? [1, 1, 1];
  }

  /**
   * Run the optimization. Returns Pareto front + knee-point.
   * @returns {{ front: DesignCandidate[], knee: DesignCandidate, all: DesignCandidate[] }}
   */
  run() {
    const all = this._generateCandidates();
    if (all.length === 0) {
      const reason = this._lastError ? `: ${this._lastError.message}` : '';
      throw new Error(`Optimizer: no valid candidates generated${reason}`);
    }

    const front = paretoFront(all);
    const knee  = selectKnee(front, this.weights);

    return { front, knee, all };
  }

  /** @private */
  _generateCandidates() {
    const candidates = [];

    for (const kop of this.kopValues) {
      for (const buildRate of this.buildRates) {
        for (const azimuth of this.azimuthValues) {
          let survey;
          try {
            survey = new TrajectoryDesigner({ ...this.baseOptions, kop, buildRate, azimuth }).design();
          } catch (error) {
            this._lastError = error;   // this combination cannot reach the target
            continue;
          }
          const stats = survey.stats();
          if (!stats) continue;

          candidates.push({
            survey,
            md:         stats.totalMD,
            tortuosity: stats.totalTortuosity,
            collision:  this._collisionScore(survey),
            params: { kop, buildRate, azimuth: azimuth ?? survey.get(0).azi }
          });
        }
      }
    }

    return candidates;
  }

  /** Collision risk: sum of 1 / minimum SF over the offset wells. */
  _collisionScore(survey) {
    return this.offsetWells.reduce((score, well) => {
      const { sf } = minSeparationFactor(survey, [well], this.antiCollision);
      return score + 1 / Math.max(sf, 1e-6);
    }, 0);
  }
}

// ──────────────────────────── Pareto utilities ────────────────────────────

/**
 * Extract the Pareto-optimal (non-dominated) set from a list of candidates.
 * Minimizing all three objectives: md, tortuosity, collision.
 * @param {DesignCandidate[]} candidates
 * @returns {DesignCandidate[]}
 */
export function paretoFront(candidates) {
  return candidates.filter((c, i) =>
    !candidates.some((other, j) => i !== j && _dominates(other, c))
  );
}

/**
 * Select the knee-point from a Pareto front using normalized Chebyshev distance
 * to the utopia point (the best possible value for each objective independently).
 * @param {DesignCandidate[]} front
 * @param {number[]} [weights=[1,1,1]]  - Relative importance of [md, tortuosity, collision]
 * @returns {DesignCandidate}
 */
export function selectKnee(front, weights = [1, 1, 1]) {
  if (front.length === 0) throw new Error('selectKnee: empty Pareto front');
  if (front.length === 1) return front[0];

  const objs = front.map(c => [c.md, c.tortuosity, c.collision]);
  const nObj = 3;

  // Utopia point: min of each objective across the front
  const utopia = Array.from({ length: nObj }, (_, k) => Math.min(...objs.map(o => o[k])));
  const nadir  = Array.from({ length: nObj }, (_, k) => Math.max(...objs.map(o => o[k])));

  const range = nadir.map((n, k) => n - utopia[k] || 1);
  const w = weights.map(wi => wi / weights.reduce((a, b) => a + b, 0));

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < front.length; i++) {
    // Normalized weighted Chebyshev distance to utopia
    const dist = Math.max(...objs[i].map((v, k) => w[k] * (v - utopia[k]) / range[k]));
    if (dist < bestDist) { bestDist = dist; bestIdx = i; }
  }

  return front[bestIdx];
}

// ──────────────────────────── Helpers ────────────────────────────

function _dominates(a, b) {
  // a dominates b if a is no worse in all objectives and strictly better in at least one
  return a.md <= b.md && a.tortuosity <= b.tortuosity && a.collision <= b.collision &&
    (a.md < b.md || a.tortuosity < b.tortuosity || a.collision < b.collision);
}
