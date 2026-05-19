/**
 * @module Optimizer
 * @description Multi-objective Pareto optimization for well trajectory design.
 * Minimizes: measured depth (MD), tortuosity (total dogleg), and collision risk (proximity to offset wells).
 * Returns the full Pareto front plus the knee-point (balanced trade-off via Chebyshev distance).
 */

import { TrajectoryDesigner } from './TrajectoryDesigner.js';

/**
 * @typedef {Object} DesignCandidate
 * @property {import('../core/Survey.js').Survey} survey   - Computed survey
 * @property {number} md          - Total measured depth
 * @property {number} tortuosity  - Sum of dogleg angles (°)
 * @property {number} collision   - Collision risk score (0 = best, higher = worse)
 * @property {Object} params      - Design parameters that produced this candidate
 */

/**
 * @typedef {Object} OptimizerOptions
 * @property {Object} baseOptions         - Base TrajectoryDesigner options (target, azimuth, etc.)
 * @property {number[]} buildRates        - Build rate samples to try (°/30m)
 * @property {number[]} kopValues         - KOP depth samples to try
 * @property {number[]} [azimuthValues]   - Azimuth perturbations around base azimuth
 * @property {Array<import('../analysis/AntiCollision.js').OffsetWell>} [offsetWells]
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
    this.azimuthValues = options.azimuthValues ?? [this.baseOptions.azimuth ?? 0];
    this.offsetWells   = options.offsetWells   ?? [];
    this.weights       = options.weights       ?? [1, 1, 1];
  }

  /**
   * Run the optimization. Returns Pareto front + knee-point.
   * @returns {{ front: DesignCandidate[], knee: DesignCandidate, all: DesignCandidate[] }}
   */
  run() {
    const all = this._generateCandidates();
    if (all.length === 0) throw new Error('Optimizer: no valid candidates generated');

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
          try {
            const opts = {
              ...this.baseOptions,
              kop,
              buildRate,
              azimuth,
              vsAzimuth: this.baseOptions.vsAzimuth ?? azimuth
            };
            const designer = new TrajectoryDesigner(opts);
            const survey = designer.design();
            const stats = survey.stats();
            if (!stats) continue;

            const collision = this._collisionScore(survey);

            candidates.push({
              survey,
              md:         stats.totalMD,
              tortuosity: stats.totalTortuosity,
              collision,
              params: { kop, buildRate, azimuth }
            });
          } catch (_) {
            // Skip invalid combinations silently
          }
        }
      }
    }

    return candidates;
  }

  /** Collision risk: sum of (1/SF) for all offset wells across all survey stations. */
  _collisionScore(survey) {
    if (this.offsetWells.length === 0) return 0;
    const results = survey.getAll();
    let score = 0;
    for (const r of results) {
      for (const ow of this.offsetWells) {
        const sf = _simpleSF(r, ow);
        if (sf > 0) score += 1 / sf;
      }
    }
    return score;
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

function _simpleSF(r, ow) {
  if (!ow || !ow.results || ow.results.length === 0) return Infinity;
  let minDist = Infinity;
  for (const or of ow.results) {
    const dn = r.north - or.north;
    const de = r.east  - or.east;
    const dv = r.tvd   - or.tvd;
    const d  = Math.sqrt(dn * dn + de * de + dv * dv);
    if (d < minDist) minDist = d;
  }
  const r1 = ow.radius ?? 5;
  const r2 = 5; // design well assumed radius
  return minDist / (r1 + r2);
}
