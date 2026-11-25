# Changelog

## 2.0.0

### ⚠️ Safety notice for 1.0.0

**Do not rely on anti-collision or designed-trajectory results from 1.0.0. Re-run them.**

- Distance was measured only between survey stations. Two wells crossing 0.1 m apart were
  reported 100 m apart (SF 333).
- `sf` was distance divided by hole radii, with the design radius fixed at 0.15. Wells 1 m
  apart gave SF 3.33.
- The option called ISCWSA was a simplified three-term estimate, not the ISCWSA model.
- `TrajectoryDesigner` did not reach its target: asked for TVD 2000 / VS 800, it ended at
  TVD 2500 / VS 756. A north/east target without an azimuth ignored the east value.
- A survey starting below surface was placed at TVD 0.
- Blank station values were read as 0.

This release remains a screening tool. The uncertainty model is not ISCWSA and results are
not verified against certified anti-collision software.

### Breaking changes

Anti-collision
- `sf` now includes positional uncertainty by default
  (`distance / (rD + rO + k·(uD + uO))`), so values are much lower than in 1.0.0.
- `scanAntiCollision` returns records every `designStep` of MD plus refined minima, not one
  per design station.
- `useIscwsa` is deprecated; `sfIscwsa`, when requested, now equals `sf`.
- `separationFactor` includes uncertainty unless `useUncertainty: false`.
- An offset without complete results throws instead of being skipped.

Surveys and files
- Invalid, blank or decreasing station values throw. Azimuth is wrapped to 0–360.
- Without `origin.tvd`, a survey starting below MD 0 is tied in from surface.
- `toJSON()` includes `origin` only if one was given.
- CSV and LAS readers no longer treat `Dip` as inclination, and throw on partly blank rows.

Design
- `TrajectoryDesigner.design()` throws for unreachable targets.
- `SegmentBuilder.build` follows a single arc at the given dogleg severity, so a combined
  build and turn is longer than before. `vertical()` throws if the well is inclined.
- The optimizer's collision objective is the sum of 1 / minimum SF per offset.

Analysis
- `validate` checks the horizontal target only when `targetNorth` or `targetEast` is given,
  and reports build/drop rates only when `maxBuildRate` / `maxDropRate` are given.

### Fixed

- `require('welltraj')` returned an empty object. The CommonJS build is now
  `dist/welltraj.cjs`.
- Interpolation between stations follows the minimum-curvature arc (it was off by more than
  12 m in the middle of a 300 m, 3D turning interval).
- `atTVD` / `atVS` find values reached inside a curved interval.
- `closestPlanPoint` and `distanceProfile` search the whole path, not only stations.
- Kicking off from vertical onto a new azimuth no longer sweeps through other headings.
- LAS `NULL` values are no longer read as measurements.

### Added

- Anti-collision options for radii, `k`, status limits and search spacing; record fields
  `status`, `uDesign`, `uOffset`, `atOffsetEnd`, `isMinimum`.
- `extrapolated` flag on projected points and comparison rows.
- Tests for anti-collision, design and file reading.

## 1.0.0

Initial release.
