import { compute } from '../src/core/MinCurvature.js';
import { atMD, atTVD, atVS } from '../src/core/Interpolation.js';

const stations = [
  { md: 0,    inc: 0,  azi: 0 },
  { md: 500,  inc: 0,  azi: 0 },
  { md: 1000, inc: 30, azi: 45 },
  { md: 1500, inc: 60, azi: 47 },
  { md: 2000, inc: 90, azi: 47 }
];
const results = compute(stations, 47);

describe('atMD', () => {
  test('returns null for empty results', () => {
    expect(atMD([], 100)).toBeNull();
  });

  test('exact station match', () => {
    const r = atMD(results, 500);
    expect(r.md).toBe(500);
    expect(r.inc).toBeCloseTo(0, 4);
  });

  test('interpolates MD between stations', () => {
    const r = atMD(results, 750);
    expect(r.md).toBe(750);
    expect(r.inc).toBeGreaterThan(0);
    expect(r.inc).toBeLessThan(30);
  });

  test('extrapolates beyond last station', () => {
    const r = atMD(results, 2500);
    expect(r).not.toBeNull();
    expect(r.md).toBe(2500);
    // Should continue horizontal (inc≈90, no TVD gain)
    expect(r.inc).toBeCloseTo(90, 2);
  });

  test('extrapolates before first station', () => {
    const r = atMD(results, -50);
    expect(r).not.toBeNull();
    expect(r.md).toBe(-50);
  });
});

describe('atTVD', () => {
  test('returns null when TVD not in range', () => {
    const r = atTVD(results, 9999);
    expect(r).toBeNull();
  });

  test('finds station at known TVD', () => {
    const first = results[0];
    const r = atTVD(results, first.tvd);
    expect(r).not.toBeNull();
    expect(r.tvd).toBeCloseTo(first.tvd, 3);
  });
});

describe('atVS', () => {
  test('returns null when VS not in range', () => {
    expect(atVS(results, 99999)).toBeNull();
  });

  test('finds known VS', () => {
    const last = results[results.length - 1];
    const r = atVS(results, last.vs);
    expect(r).not.toBeNull();
    expect(r.vs).toBeCloseTo(last.vs, 2);
  });
});
