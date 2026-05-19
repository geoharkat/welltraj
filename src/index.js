/**
 * welltraj — Full well trajectory design and analysis library
 * https://github.com/geoharkat/welltraj
 *
 * Entry point — re-exports all public API.
 */

// Core
export { Survey }                                   from './core/Survey.js';
export {
  dogleg,
  doglegSeverity,
  ratioFactor,
  segment,
  compute,
  stats
} from './core/MinCurvature.js';
export { atMD, atTVD, atVS }                        from './core/Interpolation.js';

// Design
export { TrajectoryDesigner }                       from './design/TrajectoryDesigner.js';
export { SegmentBuilder }                           from './design/SegmentBuilder.js';
export { Optimizer, paretoFront, selectKnee }       from './design/Optimizer.js';

// Analysis
export {
  compareSurveys,
  comparePoints,
  closestPlanPoint,
  landingAccuracy
} from './analysis/Comparison.js';
export {
  scanAntiCollision,
  minSeparationFactor,
  uncertaintyRadius,
  separationFactor,
  distanceProfile
} from './analysis/AntiCollision.js';
export { validate, passes, summarize }              from './analysis/Constraints.js';

// I/O
export { parse, parseCSV, parseJSON, parseLAS, parseWITSML } from './io/Parser.js';
export {
  surveyTable,
  surveyMarkdown,
  statsSummary,
  comparisonTable,
  jsonReport
} from './io/Reporter.js';

// Visualization (optional peer deps — import manually if needed)
export { PlotlyRenderer }                           from './viz/PlotlyRenderer.js';
export { ThreeRenderer }                            from './viz/ThreeRenderer.js';
