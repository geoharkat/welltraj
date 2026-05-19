import { Survey } from '../src/core/Survey.js';
import { compareSurveys, comparePoints, landingAccuracy } from '../src/analysis/Comparison.js';

const PLAN_STATIONS = [
  { md: 0,    inc: 0,  azi: 45 },
  { md: 500,  inc: 0,  azi: 45 },
  { md: 1000, inc: 45, azi: 45 },
  { md: 1500, inc: 90, azi: 45 }
];

const ACTUAL_STATIONS = [
  { md: 0,    inc: 0,  azi: 45 },
  { md: 500,  inc: 0,  azi: 45 },
  { md: 1000, inc: 45, azi: 47 },  // 2° right turn
  { md: 1500, inc: 90, azi: 47 }
];

describe('compareSurveys', () => {
  const plan   = new Survey({ vsAzimuth: 45 }).setStations(PLAN_STATIONS);
  const actual = new Survey({ vsAzimuth: 45 }).setStations(ACTUAL_STATIONS);

  test('returns one record per actual station', () => {
    const cmp = compareSurveys(actual, plan);
    expect(cmp.length).toBe(actual.length);
  });

  test('zero offset at surface (same point)', () => {
    const cmp = compareSurveys(actual, plan);
    expect(cmp[0].ctc).toBeCloseTo(0, 4);
    expect(cmp[0].leftRight).toBeCloseTo(0, 4);
  });

  test('diverges at lower stations due to azimuth offset', () => {
    const cmp = compareSurveys(actual, plan);
    const last = cmp[cmp.length - 1];
    expect(last.ctc).toBeGreaterThan(0);
  });
});

describe('comparePoints', () => {
  test('perfect match = zero offset', () => {
    const pt = { md: 1000, inc: 45, azi: 45, tvd: 700, north: 200, east: 200, vs: 0, dls: 2, dl: 5, closure: 0, closureAzi: 0 };
    const r = comparePoints(pt, pt);
    expect(r.leftRight).toBeCloseTo(0, 6);
    expect(r.aboveBelow).toBeCloseTo(0, 6);
    expect(r.ctc).toBeCloseTo(0, 6);
  });

  test('above/below sign convention: smaller TVD = above', () => {
    const plan   = { md: 1000, inc: 0, azi: 0, tvd: 1000, north: 0, east: 0, vs: 0, dls: 0, dl: 0, closure: 0, closureAzi: 0 };
    const actual = { ...plan, tvd: 980 };  // 20m shallower
    const r = comparePoints(actual, plan);
    expect(r.aboveBelow).toBeGreaterThan(0);  // + = above
  });
});

describe('landingAccuracy', () => {
  test('reports zero error when TD is exactly on target', () => {
    const s = new Survey().setStations(PLAN_STATIONS);
    const last = s.get(-1);
    const acc = landingAccuracy(s, { tvd: last.tvd, north: last.north, east: last.east });
    expect(acc.totalError).toBeCloseTo(0, 3);
  });

  test('reports non-zero error for off-target TD', () => {
    const s = new Survey().setStations(PLAN_STATIONS);
    const acc = landingAccuracy(s, { tvd: 9999, north: 0, east: 0 });
    expect(acc.totalError).toBeGreaterThan(0);
  });
});
