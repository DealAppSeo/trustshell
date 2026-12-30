/**
 * The offer ceiling is the one number on /ask that states the user's exposure. Two rules, and a
 * list of examples would not cover either, so the first test is the INVARIANT over a swept range
 * and the named cases are regressions under it.
 *
 * Both rules come from real defects on #819, found in that order:
 *   - toFixed(2) rounds DOWN, so 0.015 printed as $0.01 and understated a screen saying "at most".
 *   - Math.ceil alone is value-dependent, because 0.07 * 100 is 7.000000000000001, so a whole-cent
 *     7c ceiling printed as $0.08 while 0.29 (28.999999999999996) came out right.
 */
import { ceilingUsd } from '../lib/paid-consent';

describe('ceilingUsd', () => {
  it('NEVER displays less than the real ceiling, swept across the plausible range', () => {
    const under: string[] = [];
    // every whole cent to $5, then finer steps where a ceiling actually lands
    for (let c = 0; c <= 500; c++) {
      const n = c / 100;
      if (Number(ceilingUsd(n)) < n - 1e-12) under.push(`${n} -> ${ceilingUsd(n)}`);
    }
    for (let i = 0; i <= 2000; i++) {
      const n = i / 2000 * 2; // 0 .. 2.00 in 0.001 steps
      if (Number(ceilingUsd(n)) < n - 1e-12) under.push(`${n} -> ${ceilingUsd(n)}`);
    }
    expect(under).toEqual([]);
  });

  it('is EXACT on a whole cent — the float-error case that printed 7c as $0.08', () => {
    for (let c = 0; c <= 500; c++) {
      const n = c / 100;
      expect(ceilingUsd(n)).toBe((c / 100).toFixed(2));
    }
    expect(ceilingUsd(0.07)).toBe('0.07');
    expect(ceilingUsd(0.29)).toBe('0.29');
    expect(ceilingUsd(0.57)).toBe('0.57');
  });

  it('rounds a sub-cent ceiling UP, because overstating a maximum is the safe direction', () => {
    expect(ceilingUsd(0.015)).toBe('0.02');
    expect(ceilingUsd(0.0101)).toBe('0.02');
    expect(ceilingUsd(0.005)).toBe('0.01');
    expect(ceilingUsd(0.0001)).toBe('0.01');
  });

  it('does not print a number for a value that is not one', () => {
    expect(ceilingUsd(Number.NaN)).toBe('0.00');
    expect(ceilingUsd(Number.POSITIVE_INFINITY)).toBe('0.00');
    expect(ceilingUsd(-1)).toBe('0.00');
  });

  it('survives the classic float sum', () => {
    expect(Number(ceilingUsd(0.1 + 0.2))).toBeGreaterThanOrEqual(0.1 + 0.2 - 1e-12);
    expect(ceilingUsd(0.1 + 0.2)).toBe('0.30');
  });
});
