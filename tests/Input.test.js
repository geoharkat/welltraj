import { Survey } from '../src/core/Survey.js';
import { compute, tangent } from '../src/core/MinCurvature.js';
import { atVS } from '../src/core/Interpolation.js';
import { parseCSV, parseLAS } from '../src/io/Parser.js';
import { jsonReport } from '../src/io/Reporter.js';
import { compareSurveys, closestPlanPoint } from '../src/analysis/Comparison.js';
import { validate } from '../src/analysis/Constraints.js';

describe('station checks', () => {
  test('blank or non-numeric values throw instead of becoming zero', () => {
    for (const inc of ['', null, undefined, 'abc', NaN]) {
      expect(() => new Survey().setStations([{ md: 0, inc: 0, azi: 0 }, { md: 100, inc, azi: 0 }])).toThrow(/inc/);
    }
  });

  test('measured depth must not go backwards', () => {
    expect(() => new Survey().setStations([{ md: 100, inc: 0, azi: 0 }, { md: 50, inc: 0, azi: 0 }])).toThrow(/less than/);
  });

  test('a rejected addStation leaves the survey unchanged', () => {
    const s = new Survey().setStations([{ md: 0, inc: 0, azi: 0 }, { md: 100, inc: 0, azi: 0 }]);
    expect(() => s.addStation(50, 0, 0)).toThrow();
    expect(s.length).toBe(2);
  });

  test('azimuth is wrapped into 0–360', () => {
    expect(new Survey().setStations([{ md: 0, inc: 0, azi: -90 }]).get(0).azi).toBe(270);
  });
});

describe('position of the first station', () => {
  const deep = [{ md: 2000, inc: 0, azi: 0 }, { md: 2100, inc: 0, azi: 0 }];

  test('a survey starting below surface is tied in, not placed at TVD 0', () => {
    expect(new Survey().setStations(deep).get(0).tvd).toBeCloseTo(2000, 6);
  });

  test('origin with tvd is the first station', () => {
    expect(new Survey({ origin: { tvd: 1900, north: 5, east: 6 } }).setStations(deep).get(0).tvd).toBe(1900);
  });

  test('origin without tvd is the surface location', () => {
    const first = new Survey({ origin: { north: 5, east: 6 } }).setStations(deep).get(0);
    expect(first.tvd).toBeCloseTo(2000, 6);
    expect(first.north).toBeCloseTo(5, 6);
    expect(first.closure).toBeCloseTo(Math.hypot(5, 6), 6);
  });

  test('JSON round trip keeps the position, and old default origins are ignored', () => {
    const s = new Survey({ origin: { north: 5 } }).setStations(deep);
    expect(Survey.fromJSON(s.toJSON()).get(0).tvd).toBeCloseTo(2000, 6);
    const old = { origin: { tvd: 0, north: 0, east: 0 }, stations: deep };
    expect(Survey.fromJSON(old).get(0).tvd).toBeCloseTo(2000, 6);
  });

  test('an explicit zero origin survives a round trip', () => {
    const s = new Survey({ origin: { tvd: 0, north: 0, east: 0 } }).setStations(deep);
    expect(Survey.fromJSON(s.toJSON()).get(0).tvd).toBe(0);
    expect(Survey.fromJSON(jsonReport(s)).get(0).tvd).toBe(0);
  });
});

describe('interpolation follows the minimum-curvature arc', () => {
  const stations = [{ md: 0, inc: 60, azi: 0 }, { md: 300, inc: 60, azi: 90 }];
  const survey = new Survey({ vsAzimuth: 30 }).setStations(stations);

  test('adding the interpolated point as a station does not move the end', () => {
    const mid = survey.atMD(137);
    const split = compute([stations[0], mid, stations[1]], 30);
    const end = survey.get(-1), other = split.at(-1);
    expect(other.north).toBeCloseTo(end.north, 6);
    expect(other.east).toBeCloseTo(end.east, 6);
    expect(other.tvd).toBeCloseTo(end.tvd, 6);
  });

  test('interpolated direction lies on the arc', () => {
    const mid = survey.atMD(150);
    const t = tangent(mid.inc, mid.azi);
    expect(t[0]).toBeCloseTo(t[1], 6);        // halfway between north and east headings
  });

  test('extrapolation is marked', () => {
    expect(survey.atMD(400).extrapolated).toBe(true);
    expect(survey.atMD(150).extrapolated).toBeUndefined();
  });

  test('atTVD finds a depth reached inside a curved interval', () => {
    const dip = new Survey().setStations([{ md: 0, inc: 60, azi: 0 }, { md: 600, inc: 120, azi: 0 }]);
    const deepest = dip.atMD(300).tvd;
    const hit = dip.atTVD(deepest - 1);
    expect(hit.tvd).toBeCloseTo(deepest - 1, 5);
    expect(hit.md).toBeLessThan(300);
  });

  test('atVS works without being told the azimuth', () => {
    const results = survey.getAll();
    expect(atVS(results, results[1].vs / 2).vs).toBeCloseTo(results[1].vs / 2, 5);
  });
});

describe('comparison', () => {
  const plan = new Survey().setStations([{ md: 0, inc: 0, azi: 0 }, { md: 1000, inc: 0, azi: 0 }]);

  test('closestPlanPoint searches between stations', () => {
    const hit = closestPlanPoint(plan, { north: 5, east: 0, tvd: 500 });
    expect(hit.distance).toBeCloseTo(5, 6);
    expect(hit.md).toBeCloseTo(500, 6);
  });

  test('stations beyond the plan are marked as extrapolated', () => {
    const actual = new Survey().setStations([{ md: 0, inc: 0, azi: 0 }, { md: 1200, inc: 0, azi: 0 }]);
    expect(compareSurveys(actual, plan).map(r => r.extrapolated)).toEqual([false, true]);
  });
});

describe('constraints', () => {
  const s = new Survey().setStations([{ md: 0, inc: 0, azi: 0 }, { md: 300, inc: 40, azi: 0 }]);

  test('a target given by TVD only checks TVD', () => {
    expect(validate(s, { targetTVD: s.get(-1).tvd })).toHaveLength(0);
  });

  test('a DLS limit is reported once; build rate only when asked for', () => {
    expect(validate(s, { maxDLS: 3 }).map(v => v.type)).toEqual(['MAX_DLS']);
    expect(validate(s, { maxBuildRate: 3 }).map(v => v.type)).toEqual(['MAX_BUILD_RATE']);
  });
});

describe('file readers', () => {
  test('CSV: units row skipped, semicolons and decimal commas accepted', () => {
    const s = parseCSV('MD (m);Inclination (deg);Grid Azimuth\nm;deg;deg\n0;0;0\n100,5;1,5;45');
    expect(s.get(-1).md).toBe(100.5);
    expect(s.get(-1).inc).toBe(1.5);
  });

  test('CSV: a Dip column is not inclination', () => {
    expect(() => parseCSV('MD,Dip,Azi\n0,12,45')).toThrow(/Could not detect/);
    expect(parseCSV('MD,Dip,Inc,Azi\n0,60,3,45').get(0).inc).toBe(3);
  });

  test('CSV: a partly blank row is an error', () => {
    expect(() => parseCSV('MD,INC,AZI\n0,0,0\n100,,45')).toThrow(/line 3/);
  });

  const las = rows => `~Version\nVERS. 2.0 :\n~Well\nNULL.   -9999 : null\n~Curve\nDEPT.M :\nDIP .DEG :\nDEVI.DEG :\nHAZI.DEG :\n~A\n${rows}`;

  test('LAS: honours NULL and ignores dip', () => {
    const s = parseLAS(las('0 70 0 0\n50 70 -9999 -9999\n100 70 2 45'));
    expect(s.length).toBe(2);
    expect(s.get(-1).inc).toBe(2);
  });

  test('LAS: a depth with only one angle is an error', () => {
    expect(() => parseLAS(las('0 70 0 0\n100 70 -9999 45'))).toThrow(/depth 100/);
  });
});
