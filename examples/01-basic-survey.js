/**
 * Example 01 — Basic survey computation
 * Run: node examples/01-basic-survey.js
 */

import { Survey } from '../src/core/Survey.js';
import { surveyTable, statsSummary } from '../src/io/Reporter.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Load from JSON data file ──────────────────────────────────────────────────
const raw = JSON.parse(readFileSync(join(__dirname, '../data/example-well.json'), 'utf8'));
const survey = Survey.fromJSON(raw);

console.log('\n=== Survey Table (first 10 stations) ===\n');
const allResults = survey.getAll().slice(0, 10);
const truncated = new Survey({ name: survey.name + ' (head)', vsAzimuth: survey.vsAzimuth });
truncated.setStations(survey.getStations().slice(0, 10));
console.log(surveyTable(truncated, { decimals: 2 }));

console.log('\n=== Statistics ===\n');
console.log(statsSummary(survey));

// ── Interpolation examples ────────────────────────────────────────────────────
const pt = survey.atMD(2750);
console.log('\n=== Interpolated point at MD 2750 ===');
console.log(`  TVD:   ${pt.tvd.toFixed(2)}`);
console.log(`  North: ${pt.north.toFixed(2)}`);
console.log(`  East:  ${pt.east.toFixed(2)}`);
console.log(`  Inc:   ${pt.inc.toFixed(2)}°`);
console.log(`  Azi:   ${pt.azi.toFixed(2)}°`);

// ── CSV round-trip ────────────────────────────────────────────────────────────
const csv = survey.toCSV({ decimals: 3 });
const reloaded = Survey.fromCSV(csv, { name: 'Reloaded', vsAzimuth: survey.vsAzimuth });
const lastOrig  = survey.get(-1);
const lastRel   = reloaded.get(-1);
console.log('\n=== CSV round-trip check ===');
console.log(`  Original TD:  MD=${lastOrig.md}, TVD=${lastOrig.tvd.toFixed(3)}`);
console.log(`  Reloaded TD:  MD=${lastRel.md}, TVD=${lastRel.tvd.toFixed(3)}`);
console.log(`  Match: ${Math.abs(lastOrig.tvd - lastRel.tvd) < 0.01 ? 'PASS ✓' : 'FAIL ✗'}`);
