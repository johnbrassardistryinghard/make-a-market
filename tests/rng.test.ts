import { describe, expect, it } from 'vitest';
import { createRng, hashSeed, seedFromString } from '../src/engine/rng.ts';

describe('rng', () => {
  it('same seed gives the same sequence', () => {
    const a = createRng(42);
    const b = createRng(42);
    const xs = Array.from({ length: 20 }, () => a.next());
    const ys = Array.from({ length: 20 }, () => b.next());
    expect(xs).toEqual(ys);
    expect(createRng(43).next()).not.toBe(xs[0]);
  });

  it('next() is in [0, 1) with mean near 0.5', () => {
    const rng = createRng(1);
    let s = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const x = rng.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      s += x;
    }
    // SE of the mean of U(0,1) = sqrt(1/12)/sqrt(n) ≈ 0.0009
    expect(Math.abs(s / n - 0.5)).toBeLessThan(0.004);
  });

  it('int(lo, hi) covers every value equally often', () => {
    const rng = createRng(7);
    const counts = new Map<number, number>();
    const n = 60_000;
    for (let i = 0; i < n; i++) {
      const x = rng.int(1, 6);
      counts.set(x, (counts.get(x) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    for (const c of counts.values()) expect(Math.abs(c / n - 1 / 6)).toBeLessThan(0.01);
  });

  it('normal() has mean 0 and sd 1', () => {
    const rng = createRng(3);
    const n = 100_000;
    let s = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) {
      const z = rng.normal();
      s += z;
      s2 += z * z;
    }
    const m = s / n;
    expect(Math.abs(m)).toBeLessThan(0.02);
    expect(Math.abs(Math.sqrt(s2 / n - m * m) - 1)).toBeLessThan(0.02);
  });

  it('hashSeed and seedFromString are deterministic and spread out', () => {
    expect(hashSeed(1, 2)).toBe(hashSeed(1, 2));
    expect(hashSeed(1, 2)).not.toBe(hashSeed(2, 1));
    expect(hashSeed(1, 2)).not.toBe(hashSeed(1, 3));
    expect(seedFromString('2026-12-12')).toBe(seedFromString('2026-12-12'));
    expect(seedFromString('2026-12-12')).not.toBe(seedFromString('2026-12-13'));
  });
});
