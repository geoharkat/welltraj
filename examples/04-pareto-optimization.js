/**
 * Example 04 — Multi-objective Pareto optimization
 * Run: node examples/04-pareto-optimization.js
 */

import { Optimizer, paretoFront, selectKnee } from '../src/design/Optimizer.js';
import { statsSummary } from '../src/io/Reporter.js';

console.log('\n=== Pareto Trajectory Optimization ===\n');
console.log('Searching over: KOP depth × build rate × azimuth...\n');

const optimizer = new Optimizer({
  baseOptions: {
    azimuth:   45,
    vsAzimuth: 45,
    target: {
      tvd: 3200,
      vs:  1800
    },
    mdStep: 100  // coarse step for speed in this example
  },
  buildRates:    [2, 2.5, 3, 3.5, 4, 5],
  kopValues:     [300, 400, 500, 600, 700, 800, 1000],
  azimuthValues: [43, 44, 45, 46, 47]
});

const start = Date.now();
const { front, knee, all } = optimizer.run();
const elapsed = Date.now() - start;

console.log(`Candidates evaluated: ${all.length}`);
console.log(`Pareto front size:    ${front.length}`);
console.log(`Elapsed:              ${elapsed}ms\n`);

// Print Pareto front
console.log('Pareto Front:');
console.log('  KOP   | BuildRate | Azi  | MD     | Tortuosity | Collision');
console.log('  ' + '-'.repeat(62));
for (const c of front.sort((a, b) => a.md - b.md)) {
  console.log(
    `  ${String(c.params.kop).padStart(5)} | ` +
    `${String(c.params.buildRate).padStart(9)} | ` +
    `${String(c.params.azimuth).padStart(4)} | ` +
    `${c.md.toFixed(0).padStart(6)} | ` +
    `${c.tortuosity.toFixed(2).padStart(10)} | ` +
    `${c.collision.toFixed(4)}`
  );
}

// Highlight knee point
console.log('\n=== Knee-Point Solution (balanced trade-off) ===\n');
console.log(`  KOP:        ${knee.params.kop} m`);
console.log(`  Build rate: ${knee.params.buildRate} °/30m`);
console.log(`  Azimuth:    ${knee.params.azimuth}°`);
console.log(`  Total MD:   ${knee.md.toFixed(1)} m`);
console.log(`  Tortuosity: ${knee.tortuosity.toFixed(2)}°`);

console.log('\n' + statsSummary(knee.survey));
