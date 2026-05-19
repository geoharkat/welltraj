/**
 * Example 03 — Anti-collision analysis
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

// Simulate an offset well (slightly shifted position, same profile)
const offsetStations = raw.stations.map(s => ({
  md:  s.md,
  inc: s.inc,
  azi: s.azi + 5  // 5° azimuth offset
}));
const offsetWell = new Survey({ name: 'OFFSET-01', vsAzimuth: raw.vsAzimuth });
offsetWell.setStations(offsetStations);

const offsetWells = [{
  name:    'OFFSET-01',
  results: offsetWell.getAll(),
  radius:  0.15
}];

// ── Run anti-collision scan ───────────────────────────────────────────────────
console.log('\n=== Anti-Collision Scan ===\n');
const records = scanAntiCollision(designWell, offsetWells);

// Print closest approach at every 500m MD
const sampled = records.filter(r => r.designMD % 500 === 0);
console.log('MD (design) | MD (offset) | Distance (m) | SF');
console.log('-'.repeat(52));
for (const r of sampled) {
  console.log(
    `${String(r.designMD).padStart(11)} | ${String(r.offsetMD).padStart(11)} | ` +
    `${r.distance.toFixed(2).padStart(12)} | ${r.sf.toFixed(3)}`
  );
}

// ── Minimum SF ────────────────────────────────────────────────────────────────
const { sf, record } = minSeparationFactor(designWell, offsetWells);
console.log(`\nMinimum separation factor: ${sf.toFixed(3)} at design MD ${record.designMD}`);
console.log(sf >= 1.5 ? 'Status: SAFE (SF ≥ 1.5)' : 'Status: WARNING (SF < 1.5)');

// ── ISCWSA uncertainty radius ─────────────────────────────────────────────────
console.log('\n=== ISCWSA Uncertainty Radius at selected MDs ===\n');
const checkMDs = [500, 1000, 2000, 3000, 4000, 5000];
for (const md of checkMDs) {
  const pt = designWell.atMD(md);
  if (!pt) continue;
  const r = uncertaintyRadius(pt);
  console.log(`  MD ${md}: uncertainty radius = ${r.toFixed(2)} m`);
}
