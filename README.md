# welltraj

Full well trajectory design and analysis library for oil & gas directional drilling.

[![npm](https://img.shields.io/npm/v/welltraj)](https://www.npmjs.com/package/welltraj)
[![license](https://img.shields.io/npm/l/welltraj)](./LICENSE)

> **Upgrading from 1.x? Re-run any anti-collision or trajectory-design results.**
> Version 1 could report colliding wells as safe, and `TrajectoryDesigner` did not end on
> its target. See the [changelog](./CHANGELOG.md).

## Features

- **Minimum curvature method** — industry-standard survey computation (MD/INC/AZI → TVD/N/E/VS)
- **Survey interpolation** — interpolate along the minimum-curvature arc at any MD, TVD, or VS; marked extrapolation
- **Trajectory design** — build-and-hold profiles from KOP, build rate, and target (TVD + VS or N/E)
- **Segment builder** — fluent API: `.vertical().build().hold().drop().turn()`
- **Multi-objective Pareto optimization** — minimize MD, tortuosity, and collision risk simultaneously; knee-point selection
- **Survey vs plan comparison** — left/right, above/below, ahead/behind, centre-to-centre distance
- **Anti-collision screening** — continuous closest approach, separation factor, simplified positional uncertainty (not ISCWSA)
- **Constraint validation** — max DLS, max inclination, max MD, target tolerance
- **I/O** — parse CSV, JSON, LAS 2.0 and tab-delimited text; export CSV, JSON, Markdown reports
- **Visualization** — 2D/3D Plotly.js charts (plan view, vertical section, DLS profile, Pareto front) and Three.js 3D renderer
- **ES6 modules** — tree-shakeable ESM + CJS + UMD builds

---

## Installation

```bash
npm install welltraj
```

Optional visualization peer dependencies:

```bash
npm install plotly.js-dist   # for PlotlyRenderer
npm install three             # for ThreeRenderer
```

---

Both module styles work: `import { Survey } from 'welltraj'` and
`const { Survey } = require('welltraj')`. In a page, load
`https://cdn.jsdelivr.net/npm/welltraj@2/dist/welltraj.umd.js` and use `WellTraj`.

**Units:** dogleg severity and build rates are per 30 units of measured depth, and the
default radii and error terms are in metres. Use metres.

---

## Quick Start

```js
import { Survey } from 'welltraj';

const survey = new Survey({ name: 'DEMO-01', vsAzimuth: 45 });
survey.setStations([
  { md:    0, inc:  0, azi: 45 },
  { md:  500, inc:  0, azi: 45 },
  { md: 1200, inc: 30, azi: 45 },
  { md: 2000, inc: 60, azi: 47 },
  { md: 3000, inc: 90, azi: 47 },
]);

// Computed coordinates
console.log(survey.get(-1));      // last station
console.log(survey.atMD(1600));   // interpolated at MD 1600
console.log(survey.stats());      // summary statistics
console.log(survey.toCSV());      // export
```

---

## API Reference

### Core

#### `new Survey(options?)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `name` | string | `'Unnamed Well'` | Well name |
| `vsAzimuth` | number | `0` | Vertical section reference azimuth (°) |
| `origin` | `{tvd?, north?, east?}` | surface at 0, 0 | Position of the well (see below) |

**Positioning a well.** With `origin.tvd`, `origin` is the position of the first station.
Without it, `origin.north` / `origin.east` are the surface location, and a survey whose
first station is below MD 0 is tied in assuming a vertical station at MD 0.

Station values must be numbers, inclination 0–180°, and measured depth must not decrease;
otherwise an error is thrown.

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `setStations(stations)` | `Survey` | Replace all stations (chainable) |
| `addStation(md, inc, azi)` | `Survey` | Append one station |
| `get(i)` | `SurveyResult` | Get result at index (negative = from end) |
| `getAll()` | `SurveyResult[]` | All computed results |
| `atMD(md)` | `SurveyResult` | Interpolate at measured depth |
| `atTVD(tvd)` | `SurveyResult` | Find point at TVD |
| `atVS(vs)` | `SurveyResult` | Find point at vertical section |
| `stats()` | `Object` | Trajectory statistics |
| `toCSV(options?)` | `string` | Export as CSV |
| `toJSON()` | `Object` | Export as JSON |
| `Survey.fromCSV(text, options?)` | `Survey` | Parse CSV |
| `Survey.fromJSON(data, options?)` | `Survey` | Parse JSON |

**`SurveyResult` fields:** `md`, `inc`, `azi`, `tvd`, `north`, `east`, `vs`, `dls`, `dl`, `closure`, `closureAzi`

`atMD` outside the surveyed interval projects straight along the end tangent and sets
`extrapolated: true` on the result. `atTVD` and `atVS` return `null` if the value is
never reached.

---

### Design

#### `SegmentBuilder`

```js
import { SegmentBuilder } from 'welltraj';

const survey = new SegmentBuilder({ azimuth: 45, mdStep: 10 })
  .vertical(500)          // drill straight to 500m MD
  .build(90, 3)           // build to 90° at 3°/30m
  .hold(1500)             // 1500m horizontal section
  .toSurvey({ name: 'My Well' });
```

**Methods:** `.vertical(length)` · `.build(targetInc, buildRate)` · `.drop(targetInc, dropRate)` · `.hold(length)` · `.turn(targetAzi, turnRate)` · `.station(md, inc, azi)` · `.toSurvey(options?)` · `.getStations()`

`build` and `drop` follow one circular arc to the new inclination (and azimuth, if given)
with that dogleg severity. `turn` changes azimuth at the given azimuth rate while holding
inclination. `vertical` throws if the well is still inclined.

#### `TrajectoryDesigner`

```js
import { TrajectoryDesigner } from 'welltraj';

const survey = new TrajectoryDesigner({
  kop: 500, azimuth: 45, buildRate: 3,
  target: { tvd: 3200, vs: 1800 }
}).design();   // ends at TVD 3200, VS 1800
```

The profile is vertical → build → hold. Give the target as `{ tvd, vs }` (horizontal
distance along `azimuth`) or `{ tvd, north, east }` (the azimuth is then worked out if you
omit it). `design()` throws if the target cannot be reached with that KOP, build rate and
`maxInc`.

#### `Optimizer`

```js
import { Optimizer } from 'welltraj';

const { front, knee, all } = new Optimizer({
  baseOptions: { azimuth: 45, target: { tvd: 3200, vs: 1800 } },
  buildRates:  [2, 3, 4, 5],
  kopValues:   [300, 500, 700, 1000]
}).run();

console.log(`Knee point: KOP=${knee.params.kop}, buildRate=${knee.params.buildRate}`);
```

Combinations that cannot reach the target are left out. With `offsetWells`, the collision
objective is the sum of 1 / minimum separation factor over the offsets; pass scan settings
as `antiCollision`.

---

### Analysis

#### Survey vs Plan Comparison

```js
import { compareSurveys, landingAccuracy } from 'welltraj';

const cmp = compareSurveys(actualSurvey, planSurvey);
// cmp[i].leftRight, .aboveBelow, .aheadBehind, .ctc, .extrapolated (plan does not cover this depth)

const accuracy = landingAccuracy(actualSurvey, { tvd: 3200, north: 1200, east: 1200 });
```

#### Anti-Collision

> **Screening only.** The uncertainty estimate is a simplified three-term model, **not**
> the ISCWSA error model, and results have not been verified against certified
> anti-collision software. Do not base drilling decisions on them.

```js
import { Survey, scanAntiCollision, minSeparationFactor } from 'welltraj';

// Both wells in one coordinate system
const design = new Survey().setStations(designStations);
const offset = new Survey({ origin: { north: 40, east: -25 } }).setStations(offsetStations);
const offsetWells = [{ name: 'OFFSET-01', results: offset.getAll(), radius: 0.15 }];

const records = scanAntiCollision(design, offsetWells, { designRadius: 0.15, k: 1 });
const { sf, record } = minSeparationFactor(design, offsetWells);
console.log(sf.toFixed(2), record.status, record.designMD, record.distance);
```

`SF = distance / (design radius + offset radius + k × (design uncertainty + offset uncertainty))`

The design well is evaluated every `designStep` and at its stations, the closest point is
searched along the whole offset path, and each local minimum is refined. Nothing is
extrapolated: check `atOffsetEnd`, which marks a closest point at the end of an offset
survey.

| Option | Default | Meaning |
|--------|---------|---------|
| `designRadius` | 0.15 | Design borehole radius |
| `offsetRadius` | 0.15 | Used for offsets without `radius` |
| `useUncertainty` | `true` | Include uncertainty in SF. `false` only compares distance with hole size |
| `k` | 1 | Multiplier on the uncertainty radii; use what your procedure requires |
| `mwdErrors` | `{depthFactor: 0.0035, incError: 0.2, aziError: 0.5}` | Uncertainty terms (angles in °) |
| `warningSF` / `criticalSF` | 1.5 / 1 | Status limits |
| `designStep` / `pathStep` | 5 / 2 | Search spacing in measured depth |

Each record has `designMD`, `offsetMD`, `distance`, `sf`, `uDesign`, `uOffset`, `status`,
`atOffsetEnd`, `isMinimum` and `wellName`.

#### Constraints

```js
import { validate, passes } from 'welltraj';

const violations = validate(survey, {
  maxDLS: 5,        // °/30m
  maxInc: 92,       // °
  maxMD:  6000,
  targetTVD: 3200,
  targetTolerance: 20
});
```

Add `targetNorth` / `targetEast` to check the horizontal position too. `maxBuildRate` and
`maxDropRate` limit the rate of inclination change.

---

### I/O

```js
import { parse, surveyTable, statsSummary } from 'welltraj';

// Auto-detect format
const survey = parse(csvOrJsonString, { name: 'My Well', vsAzimuth: 45 });

// Reports
console.log(surveyTable(survey));
console.log(statsSummary(survey));
```

CSV and LAS readers find MD, inclination and azimuth by column name (a `Dip` column is not
read as inclination). Rows with no values are skipped; a row with only some of the three is
an error.

---

### Visualization

```js
import Plotly from 'plotly.js-dist';
import { PlotlyRenderer } from 'welltraj';

const r = new PlotlyRenderer(Plotly);
r.plot3D('container-id', [survey]);
r.plotVerticalSection('vs-div', [actualSurvey, planSurvey]);
r.plotDLS('dls-div', [survey], { maxDLS: 5 });
```

---

## Low-level functions

All core computations are also exported as standalone functions:

```js
import { dogleg, doglegSeverity, ratioFactor, segment, compute } from 'welltraj';

const dl  = dogleg(0, 45, 30, 47);          // degrees
const dls = doglegSeverity(0, 45, 30, 47, 300); // °/30m
const seg = segment({ md: 0, inc: 0, azi: 0 }, { md: 300, inc: 30, azi: 45 });
// seg: { dTVD, dNorth, dEast, dls, dl }
```

---

## Examples

```bash
node examples/01-basic-survey.js
node examples/02-trajectory-design.js
node examples/03-anti-collision.js
node examples/04-pareto-optimization.js
```

---

## Tests

```bash
npm test
```

---

## Build

```bash
npm run build   # produces dist/welltraj.esm.js, .cjs.js, .umd.js
```

---

## License

MIT © [Ismail Harkat](mailto:geoharkat@gmail.com)
