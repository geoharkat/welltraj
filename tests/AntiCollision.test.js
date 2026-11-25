import { Survey } from '../src/core/Survey.js';
import {
  scanAntiCollision, minSeparationFactor, uncertaintyRadius, separationFactor, distanceProfile
} from '../src/analysis/AntiCollision.js';

const well = (stations, options) => new Survey(options).setStations(stations);
const horizontalNorth = () => well([{ md: 0, inc: 90, azi: 0 }, { md: 1000, inc: 90, azi: 0 }]);
// Horizontal eastwards, passing `below` units under the design well at north = 500
const crossing = below => well(
  [{ md: 0, inc: 90, azi: 90 }, { md: 1000, inc: 90, azi: 90 }],
  { origin: { tvd: below, north: 500, east: -500 } }
);
const offset = (survey, extra) => ({ name: 'OFF', results: survey.getAll(), ...extra });

/** Brute-force minimum distance between two surveys. */
function brute(a, b, step) {
  const points = s => {
    const out = [], end = s.get(-1).md;
    for (let md = s.get(0).md; md <= end; md += step) out.push(s.atMD(md));
    return out;
  };
  const pb = points(b);
  let best = Infinity;
  for (const p of points(a)) {
    for (const q of pb) best = Math.min(best, Math.hypot(p.north - q.north, p.east - q.east, p.tvd - q.tvd));
  }
  return best;
}

describe('closest approach', () => {
  test('finds a crossing between survey stations', () => {
    const { record } = minSeparationFactor(horizontalNorth(), [offset(crossing(0.1))]);
    expect(record.distance).toBeCloseTo(0.1, 2);
    expect(record.designMD).toBeCloseTo(500, 1);
    expect(record.offsetMD).toBeCloseTo(500, 1);
    expect(record.status).toBe('CRITICAL');
  });

  test('refines a minimum that falls between evaluation points', () => {
    const records = scanAntiCollision(horizontalNorth(), [offset(crossing(0.3))], { designStep: 73 });
    const closest = records.reduce((a, b) => (b.distance < a.distance ? b : a));
    expect(closest.distance).toBeCloseTo(0.3, 2);
    expect(closest.isMinimum).toBe(true);
  });

  test('agrees with brute force on curved 3D wells', () => {
    const design = well([
      { md: 0, inc: 0, azi: 0 }, { md: 300, inc: 0, azi: 0 },
      { md: 900, inc: 55, azi: 40 }, { md: 1800, inc: 80, azi: 110 }
    ]);
    const other = well([
      { md: 0, inc: 0, azi: 0 }, { md: 500, inc: 10, azi: 90 }, { md: 1700, inc: 65, azi: 20 }
    ], { origin: { north: 120, east: 60 } });
    const records = scanAntiCollision(design, [offset(other)]);
    const found = Math.min(...records.map(r => r.distance));
    expect(Math.abs(found - brute(design, other, 0.5))).toBeLessThan(0.05);
  });

  test('records stay in design-MD order and include every design station', () => {
    const design = horizontalNorth();
    const records = scanAntiCollision(design, [offset(crossing(30))]);
    for (let i = 1; i < records.length; i++) expect(records[i].designMD).toBeGreaterThanOrEqual(records[i - 1].designMD);
    expect(records.some(r => r.designMD === 0)).toBe(true);
    expect(records.some(r => r.designMD === 1000)).toBe(true);
  });

  test('flags a closest point at the end of the offset survey', () => {
    const short = well([{ md: 0, inc: 0, azi: 0 }, { md: 100, inc: 0, azi: 0 }], { origin: { north: 50 } });
    const deep = well([{ md: 0, inc: 0, azi: 0 }, { md: 1000, inc: 0, azi: 0 }]);
    const records = scanAntiCollision(deep, [offset(short)]);
    expect(records.at(-1).atOffsetEnd).toBe(true);
    expect(records[0].atOffsetEnd).toBe(false);
  });
});

describe('separation factor', () => {
  const design = () => well([{ md: 0, inc: 0, azi: 0 }, { md: 2000, inc: 0, azi: 0 }]);
  const neighbour = apart => well(
    [{ md: 0, inc: 0, azi: 0 }, { md: 2000, inc: 0, azi: 0 }], { origin: { north: apart } }
  );

  test('uses both radii, including the design radius', () => {
    const options = { useUncertainty: false, designRadius: 0.5 };
    const { sf } = minSeparationFactor(design(), [offset(neighbour(10), { radius: 1.5 })], options);
    expect(sf).toBeCloseTo(5, 6);
  });

  test('includes uncertainty by default: wells 1 m apart are not safe', () => {
    const records = scanAntiCollision(design(), [offset(neighbour(1))]);
    const deepest = records.at(-1);
    const u = uncertaintyRadius({ md: 2000, inc: 0 });
    expect(deepest.sf).toBeCloseTo(1 / (0.3 + 2 * u), 6);
    expect(deepest.status).toBe('CRITICAL');
  });

  test('applies the multiplier k', () => {
    const one = minSeparationFactor(design(), [offset(neighbour(100))]).sf;
    const three = minSeparationFactor(design(), [offset(neighbour(100))], { k: 3 }).sf;
    expect(three).toBeLessThan(one);
  });

  test('deprecated useIscwsa still fills sfIscwsa with the safe value', () => {
    const records = scanAntiCollision(design(), [offset(neighbour(20))], { useIscwsa: true, useUncertainty: false });
    expect(records.at(-1).sfIscwsa).toBe(records.at(-1).sf);
    expect(records.at(-1).uDesign).toBeGreaterThan(0);
  });

  test('separationFactor of two points', () => {
    const a = { md: 0, inc: 0, north: 0, east: 0, tvd: 0 };
    const b = { md: 0, inc: 0, north: 3, east: 0, tvd: 0 };
    expect(separationFactor(a, b)).toBeCloseTo(10, 6);
    expect(separationFactor(a, b, 1, 2, { useUncertainty: false })).toBeCloseTo(1, 6);
  });

  test('minSeparationFactor with no offsets', () => {
    const result = minSeparationFactor(design(), []);
    expect(result.sf).toBe(Infinity);
    expect(result.record).toBeNull();
  });
});

describe('bad input', () => {
  test('an offset that cannot be checked throws instead of being skipped', () => {
    expect(() => scanAntiCollision(horizontalNorth(), [{ name: 'EMPTY', results: [] }])).toThrow(/EMPTY/);
    expect(() => scanAntiCollision(horizontalNorth(), [{ name: 'PARTIAL', results: [{ md: 0, north: 0, east: 0, tvd: 0 }] }]))
      .toThrow(/PARTIAL/);
  });

  test('invalid parameters throw', () => {
    expect(() => scanAntiCollision(horizontalNorth(), [offset(crossing(5))], { designStep: 0 })).toThrow(/designStep/);
    expect(() => scanAntiCollision(horizontalNorth(), [offset(crossing(5))], { designRadius: -1 })).toThrow(/designRadius/);
  });
});

describe('distanceProfile', () => {
  test('gives the true closest distance and keeps duplicate names apart', () => {
    const profile = distanceProfile(horizontalNorth(), [offset(crossing(20)), offset(crossing(40))]);
    expect(Object.keys(profile[0].distances)).toEqual(['OFF', 'OFF (2)']);
    expect(profile[0].distances.OFF).toBeCloseTo(Math.hypot(500, 20), 2);
  });
});
