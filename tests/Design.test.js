import { TrajectoryDesigner } from '../src/design/TrajectoryDesigner.js';
import { SegmentBuilder } from '../src/design/SegmentBuilder.js';
import { Optimizer } from '../src/design/Optimizer.js';
import { Survey } from '../src/core/Survey.js';
import { validate } from '../src/analysis/Constraints.js';

const design = options => new TrajectoryDesigner({ kop: 500, azimuth: 45, buildRate: 3, ...options }).design();

describe('TrajectoryDesigner', () => {
  test('ends on the target for a range of profiles', () => {
    for (const [tvd, vs, kop, buildRate] of [
      [2000, 800, 500, 3], [3200, 1800, 500, 3], [1500, 0, 500, 3], [3000, 100, 1000, 6],
      [1100, 2500, 400, 3], [2500, 900, 0, 2]
    ]) {
      const end = design({ kop, buildRate, target: { tvd, vs } }).get(-1);
      expect(end.tvd).toBeCloseTo(tvd, 6);
      expect(end.vs).toBeCloseTo(vs, 6);
    }
  });

  test('never exceeds the build rate', () => {
    const survey = design({ target: { tvd: 2000, vs: 800 }, mdStep: 37 });
    expect(survey.stats().maxDLS).toBeLessThanOrEqual(3 + 1e-6);
    expect(validate(survey, { maxDLS: 3 })).toHaveLength(0);
  });

  test('takes the azimuth from a north/east target', () => {
    const survey = new TrajectoryDesigner({ kop: 500, buildRate: 3, target: { tvd: 2000, north: -300, east: 400 } }).design();
    const end = survey.get(-1);
    expect(end.north).toBeCloseTo(-300, 6);
    expect(end.east).toBeCloseTo(400, 6);
    expect(end.tvd).toBeCloseTo(2000, 6);
  });

  test('honours surfaceMD as TVD 0', () => {
    const end = design({ surfaceMD: 100, kop: 600, target: { tvd: 2000, vs: 800 } }).get(-1);
    expect(end.tvd).toBeCloseTo(2000, 6);
  });

  test('refuses targets it cannot reach', () => {
    expect(() => design({ target: { tvd: 400, vs: 100 } })).toThrow(/deeper than the kick-off/);
    expect(() => design({ target: { tvd: 700, vs: 300 }, buildRate: 1 })).toThrow(/cannot be reached/);
    expect(() => design({ target: { tvd: 900, vs: 3000 } })).toThrow(/maxInc/);
    expect(() => design({ target: { tvd: 2000, north: 0, east: 800 } })).toThrow(/misses the target/);
  });
});

describe('SegmentBuilder', () => {
  test('kicks off from vertical straight onto a new azimuth', () => {
    const s = new SegmentBuilder({ mdStep: 100 }).vertical(500).build(30, 3, 90).toSurvey();
    expect(s.get(-1).north).toBeCloseTo(0, 6);
    expect(s.stats().maxDLS).toBeCloseTo(3, 6);
  });

  test('a combined build and turn holds the requested dogleg severity', () => {
    const s = new SegmentBuilder({ mdStep: 20 }).build(40, 3, 10).build(60, 2, 80).toSurvey();
    for (const r of s.getAll()) expect(r.dls).toBeLessThanOrEqual(3 + 1e-6);
    expect(s.get(-1).inc).toBeCloseTo(60, 6);
    expect(s.get(-1).azi).toBeCloseTo(80, 6);
    expect(s.get(-1).dls).toBeCloseTo(2, 6);
  });

  test('changes azimuth even when the inclination does not change', () => {
    const b = new SegmentBuilder().build(45, 3).build(45, 3, 60);
    expect(b.getStations().at(-1).azi).toBeCloseTo(60, 6);
  });

  test('vertical() refuses to drop the angle silently', () => {
    expect(() => new SegmentBuilder().build(40, 3).vertical(100)).toThrow(/drop/);
  });

  test('drop to vertical, then drill vertically', () => {
    const s = new SegmentBuilder().build(30, 3, 20).drop(0, 3).vertical(100).toSurvey();
    expect(s.get(-1).inc).toBeCloseTo(0, 6);
    expect(s.stats().maxDLS).toBeCloseTo(3, 6);
  });

  test('turn to the present azimuth adds nothing', () => {
    const b = new SegmentBuilder({ azimuth: 30 }).build(20, 3);
    const n = b.getStations().length;
    expect(b.turn(390, 3).getStations()).toHaveLength(n);
  });
});

describe('Optimizer', () => {
  const baseOptions = { azimuth: 45, target: { tvd: 3200, vs: 1800 } };
  const neighbour = new Survey({ origin: { north: 600, east: 650 } })
    .setStations([{ md: 0, inc: 0, azi: 0 }, { md: 3500, inc: 0, azi: 0 }]);

  test('every candidate reaches the target and has a finite collision score', () => {
    const { all, knee } = new Optimizer({
      baseOptions, offsetWells: [{ name: 'N', results: neighbour.getAll() }]
    }).run();
    for (const c of all) {
      expect(c.survey.get(-1).tvd).toBeCloseTo(3200, 5);
      expect(c.collision).toBeGreaterThan(0);
      expect(c.collision).toBeLessThan(Infinity);
    }
    expect(all).toContain(knee);
  });

  test('works with a north/east target and no azimuth', () => {
    const { all } = new Optimizer({ baseOptions: { target: { tvd: 3000, north: 700, east: 700 } } }).run();
    expect(all[0].params.azimuth).toBeCloseTo(45, 6);
  });

  test('says why when nothing can be designed', () => {
    expect(() => new Optimizer({ baseOptions: { target: { tvd: 100, vs: 10 } } }).run()).toThrow(/kick-off/);
  });
});
