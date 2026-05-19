import { dogleg, doglegSeverity, ratioFactor, segment, compute, stats } from '../src/core/MinCurvature.js';

describe('dogleg', () => {
  test('zero dogleg when orientations are identical', () => {
    expect(dogleg(30, 45, 30, 45)).toBeCloseTo(0, 6);
  });

  test('pure inclination change', () => {
    // inc changes from 0 to 10, same azi — dogleg = 10°
    expect(dogleg(0, 0, 10, 0)).toBeCloseTo(10, 4);
  });

  test('clamps to valid acos range', () => {
    expect(() => dogleg(0, 0, 0, 180)).not.toThrow();
  });
});

describe('doglegSeverity', () => {
  test('returns 0 for zero interval', () => {
    expect(doglegSeverity(0, 0, 10, 0, 0)).toBe(0);
  });

  test('3°/30m build rate over 30m segment', () => {
    // 3° dogleg over 30m = exactly 3°/30m DLS
    expect(doglegSeverity(0, 0, 3, 0, 30)).toBeCloseTo(3, 4);
  });
});

describe('ratioFactor', () => {
  test('RF → 1 as dogleg → 0', () => {
    expect(ratioFactor(0)).toBeCloseTo(1, 6);
    expect(ratioFactor(0.0001)).toBeCloseTo(1, 4);
  });

  test('RF is between 1 and π/2 for 0–90° dogleg', () => {
    for (const dl of [1, 10, 45, 89]) {
      const rf = ratioFactor(dl);
      expect(rf).toBeGreaterThanOrEqual(1);
      expect(rf).toBeLessThanOrEqual(Math.PI / 2);
    }
  });
});

describe('segment', () => {
  test('vertical segment — no lateral displacement', () => {
    const seg = segment({ md: 0, inc: 0, azi: 0 }, { md: 100, inc: 0, azi: 0 });
    expect(seg.dTVD).toBeCloseTo(100, 4);
    expect(seg.dNorth).toBeCloseTo(0, 6);
    expect(seg.dEast).toBeCloseTo(0, 6);
  });

  test('horizontal segment (inc=90) — no TVD change', () => {
    const seg = segment({ md: 0, inc: 90, azi: 0 }, { md: 100, inc: 90, azi: 0 });
    expect(seg.dTVD).toBeCloseTo(0, 4);
    expect(seg.dNorth).toBeCloseTo(100, 2);
  });

  test('returns zero for zero-length segment', () => {
    const seg = segment({ md: 100, inc: 30, azi: 45 }, { md: 100, inc: 30, azi: 45 });
    expect(seg.dTVD).toBe(0);
  });
});

describe('compute', () => {
  const stations = [
    { md: 0,   inc: 0,  azi: 0 },
    { md: 500, inc: 0,  azi: 0 },
    { md: 800, inc: 30, azi: 45 },
    { md: 1200, inc: 60, azi: 47 }
  ];

  const results = compute(stations);

  test('returns same number of results as input stations', () => {
    expect(results.length).toBe(stations.length);
  });

  test('first result has zero-offset from origin', () => {
    expect(results[0].tvd).toBe(0);
    expect(results[0].north).toBe(0);
    expect(results[0].east).toBe(0);
    expect(results[0].dls).toBe(0);
  });

  test('TVD increases monotonically for standard profile', () => {
    for (let i = 1; i < results.length; i++) {
      expect(results[i].tvd).toBeGreaterThan(results[i - 1].tvd);
    }
  });

  test('vertical section = north when vsAzimuth = 0', () => {
    const r = compute([
      { md: 0, inc: 0, azi: 0 },
      { md: 1000, inc: 90, azi: 0 }
    ], 0);
    const last = r[r.length - 1];
    expect(last.vs).toBeCloseTo(last.north, 4);
  });

  test('respects non-zero origin', () => {
    const r = compute([{ md: 0, inc: 0, azi: 0 }, { md: 100, inc: 0, azi: 0 }], 0, { tvd: 50, north: 10, east: 20 });
    expect(r[0].tvd).toBe(50);
    expect(r[0].north).toBe(10);
    expect(r[0].east).toBe(20);
    expect(r[1].tvd).toBeCloseTo(150, 3);
  });
});

describe('stats', () => {
  test('returns null for < 2 stations', () => {
    expect(stats([])).toBeNull();
    expect(stats([{ md: 0, inc: 0, azi: 0, tvd: 0, north: 0, east: 0, vs: 0, dls: 0, dl: 0, closure: 0, closureAzi: 0 }])).toBeNull();
  });

  test('detects KOP when inc > 2', () => {
    const r = compute([
      { md: 0,    inc: 0,  azi: 0 },
      { md: 500,  inc: 0,  azi: 0 },
      { md: 600,  inc: 5,  azi: 0 },
      { md: 1000, inc: 30, azi: 0 }
    ]);
    const s = stats(r);
    expect(s.kopMD).not.toBeNull();
    expect(s.kopMD).toBeGreaterThan(500);
  });
});
