import { Survey } from '../src/core/Survey.js';

const STATIONS = [
  { md: 0,    inc: 0,  azi: 45 },
  { md: 500,  inc: 0,  azi: 45 },
  { md: 800,  inc: 30, azi: 45 },
  { md: 1200, inc: 60, azi: 47 }
];

describe('Survey construction', () => {
  test('creates with defaults', () => {
    const s = new Survey();
    expect(s.name).toBe('Unnamed Well');
    expect(s.vsAzimuth).toBe(0);
    expect(s.length).toBe(0);
  });

  test('setStations computes results', () => {
    const s = new Survey({ vsAzimuth: 45 });
    s.setStations(STATIONS);
    expect(s.length).toBe(4);
  });

  test('addStation grows results', () => {
    const s = new Survey();
    s.setStations(STATIONS.slice(0, 2));
    const before = s.length;
    s.addStation(1000, 45, 45);
    expect(s.length).toBe(before + 1);
  });

  test('get(-1) returns last result', () => {
    const s = new Survey().setStations(STATIONS);
    expect(s.get(-1).md).toBe(1200);
  });

  test('get returns null for out-of-bounds', () => {
    const s = new Survey().setStations(STATIONS);
    expect(s.get(99)).toBeNull();
  });
});

describe('Survey interpolation', () => {
  const s = new Survey({ vsAzimuth: 45 });
  s.setStations(STATIONS);

  test('atMD returns exact value at known MD', () => {
    const r = s.atMD(500);
    expect(r.md).toBe(500);
    expect(r.inc).toBeCloseTo(0, 4);
  });

  test('atMD interpolates between stations', () => {
    const r = s.atMD(650);
    expect(r.md).toBe(650);
    expect(r.inc).toBeGreaterThan(0);
    expect(r.inc).toBeLessThan(30);
  });

  test('atTVD finds matching station', () => {
    const exact = s.get(1);  // MD=500, TVD≈500
    const r = s.atTVD(exact.tvd);
    expect(r).not.toBeNull();
    expect(r.tvd).toBeCloseTo(exact.tvd, 3);
  });
});

describe('Survey CSV round-trip', () => {
  const original = new Survey({ name: 'Test', vsAzimuth: 45 });
  original.setStations(STATIONS);

  test('toCSV and fromCSV produce same TVD', () => {
    const csv = original.toCSV();
    const reloaded = Survey.fromCSV(csv, { name: 'Test', vsAzimuth: 45 });
    const a = original.get(-1);
    const b = reloaded.get(-1);
    expect(Math.abs(a.tvd - b.tvd)).toBeLessThan(0.01);
  });
});

describe('Survey JSON round-trip', () => {
  const original = new Survey({ name: 'JSON Test', vsAzimuth: 30 });
  original.setStations(STATIONS);

  test('toJSON and fromJSON preserve coordinates', () => {
    const json = original.toJSON();
    const reloaded = Survey.fromJSON(json);
    expect(reloaded.name).toBe('JSON Test');
    expect(reloaded.vsAzimuth).toBe(30);
    const a = original.get(-1);
    const b = reloaded.get(-1);
    expect(Math.abs(a.tvd - b.tvd)).toBeLessThan(0.001);
  });
});

describe('Survey.stats', () => {
  test('returns stats object', () => {
    const s = new Survey().setStations(STATIONS);
    const st = s.stats();
    expect(st).not.toBeNull();
    expect(st.maxInc).toBeGreaterThan(0);
    expect(st.totalMD).toBe(1200);
  });
});
