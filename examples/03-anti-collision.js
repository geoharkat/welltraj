/**
 * Example 03 — Anti-collision screening
 * Run: node examples/03-anti-collision.js
 */

import { Survey } from '../src/core/Survey.js';
import { scanAntiCollision, minSeparationFactor, uncertaintyRadius } from '../src/analysis/AntiCollision.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Design well
const raw = JSON.parse(readFileSync(join(__dirname, '../data/example-well.json'), 'utf8'));
const designWell = Survey.fromJSON(raw);

// Simulated offset: wellhead 57 m to the north-west, drilled 5° further east so the paths converge
const offsetWell = new Survey({
  name: 'OFFSET-01',
  origin: { north: 40, east: -40 }          // surface position, same frame as the design well
});
offsetWell.setStations(raw.stations.map(s => ({ md: s.md, inc: s.inc, azi: s.azi + 5 })));

const offsetWells = [{
  name:    'OFFSET-01',
  results: offsetWell.getAll(),
  radius:  0.15
}];

const options = { designRadius: 0.15, k: 1, warningSF: 1.5, criticalSF: 1 };

// ── Run the scan ──────────────────────────────────────────────────────────────
console.log('\n=== Anti-Collision Screening ===\n');
const records = scanAntiCollision(designWell, offsetWells, options);

// Print the closest approach at every 500 m of design MD
console.log('MD (design) | MD (offset) | Distance (m) |      SF | Status');
console.log('-'.repeat(62));
for (const r of records.filter(r => r.designMD % 500 === 0)) {
  console.log(
    `${r.designMD.toFixed(0).padStart(11)} | ${r.offsetMD.toFixed(0).padStart(11)} | ` +
    `${r.distance.toFixed(2).padStart(12)} | ${r.sf.toFixed(3).padStart(7)} | ${r.status}`
  );
}

// ── Minimum SF ────────────────────────────────────────────────────────────────
const { sf, record } = minSeparationFactor(designWell, offsetWells, options);
console.log(`\nMinimum separation factor: ${sf.toFixed(3)} (${record.status})`);
console.log(`  design MD ${record.designMD.toFixed(1)}, offset MD ${record.offsetMD.toFixed(1)}, ` +
  `distance ${record.distance.toFixed(2)} m`);
if (record.atOffsetEnd) console.log('  Closest point is at the end of the offset survey.');

// ── Uncertainty radius ────────────────────────────────────────────────────────
console.log('\n=== Simplified uncertainty radius (not ISCWSA) ===\n');
for (const md of [500, 1000, 2000, 3000, 4000, 5000]) {
  if (md > designWell.get(-1).md) break;
  console.log(`  MD ${md}: ${uncertaintyRadius(designWell.atMD(md)).toFixed(2)} m`);
}
