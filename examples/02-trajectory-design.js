/**
 * Example 02 — Trajectory design and segment builder
 * Run: node examples/02-trajectory-design.js
 */

import { SegmentBuilder } from '../src/design/SegmentBuilder.js';
import { TrajectoryDesigner } from '../src/design/TrajectoryDesigner.js';
import { statsSummary, surveyTable } from '../src/io/Reporter.js';

// ── Method 1: SegmentBuilder (manual profile) ─────────────────────────────────
console.log('\n=== Method 1: SegmentBuilder ===\n');

const built = new SegmentBuilder({ azimuth: 60, mdStep: 50 })
  .vertical(600)           // drill straight down to 600m MD
  .build(90, 3)            // build at 3°/30m to 90° inclination
  .hold(1500)              // horizontal hold section 1500m
  .toSurvey({ name: 'SegmentBuilder Demo', vsAzimuth: 60 });

console.log(statsSummary(built));
console.log('\nStation count:', built.length);

// ── Method 2: TrajectoryDesigner (from target) ────────────────────────────────
console.log('\n\n=== Method 2: TrajectoryDesigner ===\n');

const designed = new TrajectoryDesigner({
  kop:       500,
  azimuth:   45,
  buildRate: 3,
  target: {
    tvd: 3200,
    vs:  1800,
    tolerance: 20
  },
  name:      'Designed-01',
  vsAzimuth: 45,
  mdStep:    50
}).design();

console.log(statsSummary(designed));

// Print landing stats
const last = designed.get(-1);
console.log('\nTD coordinates:');
console.log(`  MD:    ${last.md.toFixed(1)}`);
console.log(`  TVD:   ${last.tvd.toFixed(1)}`);
console.log(`  VS:    ${last.vs.toFixed(1)}`);
console.log(`  North: ${last.north.toFixed(1)}`);
console.log(`  East:  ${last.east.toFixed(1)}`);

// ── Fluent turn example ───────────────────────────────────────────────────────
console.log('\n\n=== Azimuth turn example ===\n');

const turning = new SegmentBuilder({ azimuth: 0, mdStep: 20 })
  .vertical(400)
  .build(45, 3)
  .turn(90, 5)    // turn from 0° to 90° azimuth at 5°/30m while holding 45° inc
  .hold(600)
  .toSurvey({ name: 'Turn Demo', vsAzimuth: 45 });

const td = turning.get(-1);
console.log(`End North: ${td.north.toFixed(1)}`);
console.log(`End East:  ${td.east.toFixed(1)}`);
console.log(`End AZI:   ${td.azi.toFixed(1)}°`);
