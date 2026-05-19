import { Survey } from '../src/core/Survey.js';
import { validate, passes, summarize } from '../src/analysis/Constraints.js';

const HIGH_DLS_STATIONS = [
  { md: 0,   inc: 0,  azi: 0 },
  { md: 100, inc: 0,  azi: 0 },
  { md: 110, inc: 15, azi: 0 },  // 15° in 10m = 45°/30m DLS
  { md: 500, inc: 15, azi: 0 }
];

const NORMAL_STATIONS = [
  { md: 0,    inc: 0,  azi: 0 },
  { md: 500,  inc: 0,  azi: 0 },
  { md: 1000, inc: 30, azi: 45 },
  { md: 2000, inc: 30, azi: 45 }
];

describe('validate', () => {
  test('no violations for a compliant survey', () => {
    const s = new Survey().setStations(NORMAL_STATIONS);
    const v = validate(s, { maxDLS: 10, maxInc: 90 });
    expect(v.filter(x => x.severity === 'error')).toHaveLength(0);
  });

  test('detects MAX_DLS violation', () => {
    const s = new Survey().setStations(HIGH_DLS_STATIONS);
    const v = validate(s, { maxDLS: 5 });
    const errors = v.filter(x => x.type === 'MAX_DLS');
    expect(errors.length).toBeGreaterThan(0);
  });

  test('detects MAX_INC violation', () => {
    const s = new Survey().setStations([
      { md: 0, inc: 0, azi: 0 },
      { md: 100, inc: 50, azi: 0 }
    ]);
    const v = validate(s, { maxInc: 45 });
    expect(v.some(x => x.type === 'MAX_INC')).toBe(true);
  });

  test('detects MAX_MD violation', () => {
    const s = new Survey().setStations(NORMAL_STATIONS);
    const v = validate(s, { maxMD: 100 });
    expect(v.some(x => x.type === 'MAX_MD')).toBe(true);
  });

  test('detects TARGET_MISS', () => {
    const s = new Survey().setStations(NORMAL_STATIONS);
    const v = validate(s, { targetTVD: 5000, targetTolerance: 10 });
    expect(v.some(x => x.type === 'TARGET_MISS')).toBe(true);
  });

  test('warning threshold (WARN_DLS) is severity=warning not error', () => {
    const s = new Survey().setStations(HIGH_DLS_STATIONS);
    const v = validate(s, { warnDLS: 5 });
    const warns = v.filter(x => x.type === 'WARN_DLS');
    expect(warns.length).toBeGreaterThan(0);
    expect(warns[0].severity).toBe('warning');
  });
});

describe('passes', () => {
  test('returns true for no errors', () => {
    const s = new Survey().setStations(NORMAL_STATIONS);
    expect(passes(s, { maxDLS: 10, maxInc: 90 })).toBe(true);
  });

  test('returns false when constraints violated', () => {
    const s = new Survey().setStations(HIGH_DLS_STATIONS);
    expect(passes(s, { maxDLS: 5 })).toBe(false);
  });
});

describe('summarize', () => {
  test('returns clean message for no violations', () => {
    expect(summarize([])).toBe('All constraints satisfied.');
  });

  test('counts errors and warnings correctly', () => {
    const msgs = summarize([
      { severity: 'error',   type: 'MAX_DLS', message: 'foo', md: 100, value: 10, limit: 5 },
      { severity: 'warning', type: 'WARN_DLS', message: 'bar', md: 200, value: 7, limit: 5 }
    ]);
    expect(msgs).toContain('1 error(s), 1 warning(s)');
  });
});
