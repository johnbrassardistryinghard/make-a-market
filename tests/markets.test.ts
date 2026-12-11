import { describe, expect, it } from 'vitest';
import { totalProbability } from '../src/engine/distribution.ts';
import {
  MARKETS,
  coinHeads,
  diceProduct,
  diceSum,
  fairValue,
  highCard,
  revealSteps,
  revealedAt,
  sixes,
  stdDev,
} from '../src/engine/markets.ts';
import { createRng } from '../src/engine/rng.ts';

const card = (rank: number, suit = 0): number => (rank - 2) * 4 + suit;

describe('fair value formulas before any reveal', () => {
  it('sum of 3 dice = 3.5 × 3, variance 3 × 35/12', () => {
    expect(fairValue(diceSum, [])).toBeCloseTo(10.5, 12);
    expect(stdDev(diceSum, []) ** 2).toBeCloseTo((3 * 35) / 12, 12);
  });
  it('heads in 10 flips = 10/2, variance 10/4', () => {
    expect(fairValue(coinHeads, [])).toBeCloseTo(5, 12);
    expect(stdDev(coinHeads, []) ** 2).toBeCloseTo(2.5, 12);
  });
  it('sixes in 6 rolls = 6/6, variance 6 × 1/6 × 5/6', () => {
    expect(fairValue(sixes, [])).toBeCloseTo(1, 12);
    expect(stdDev(sixes, []) ** 2).toBeCloseTo(5 / 6, 12);
  });
  it('product of 2 dice = 3.5², variance (91/6)² − 3.5⁴', () => {
    expect(fairValue(diceProduct, [])).toBeCloseTo(12.25, 12);
    expect(stdDev(diceProduct, []) ** 2).toBeCloseTo((91 / 6) ** 2 - 3.5 ** 4, 10);
  });
  it('highest of 3 cards matches P(max ≤ v) = C(4(v−1), 3) / C(52, 3)', () => {
    const c3 = (n: number): number => (n * (n - 1) * (n - 2)) / 6;
    let ev = 0;
    for (let v = 2; v <= 14; v++) ev += v * ((c3(4 * (v - 1)) - c3(4 * (v - 2))) / c3(52));
    expect(fairValue(highCard, [])).toBeCloseTo(ev, 12);
  });
});

describe('fair value after reveals (hand-computed)', () => {
  it('dice: known sum + 3.5 per die left', () => {
    expect(fairValue(diceSum, [6])).toBeCloseTo(13, 12);
    expect(fairValue(diceSum, [6, 2])).toBeCloseTo(11.5, 12);
    expect(stdDev(diceSum, [6, 2]) ** 2).toBeCloseTo(35 / 12, 12);
  });
  it('coins: known heads + half the flips left', () => {
    expect(fairValue(coinHeads, [1, 1, 0])).toBeCloseTo(2 + 3.5, 12);
  });
  it('sixes: known sixes + 1/6 per roll left', () => {
    expect(fairValue(sixes, [6, 3, 6, 1])).toBeCloseTo(2 + 2 / 6, 12);
  });
  it('product: first die × 3.5', () => {
    expect(fairValue(diceProduct, [4])).toBeCloseTo(14, 12);
    expect(stdDev(diceProduct, [4])).toBeCloseTo(4 * Math.sqrt(35 / 12), 12);
  });
  it('cards: two 2s shown, one card left from 50 → (2·2 + 4·(3+…+14)) / 50', () => {
    expect(fairValue(highCard, [card(2, 0), card(2, 1)])).toBeCloseTo(412 / 50, 12);
  });
  it('cards: K and 2 shown → 13 unless the last card is an Ace (4/50)', () => {
    expect(fairValue(highCard, [card(13), card(2)])).toBeCloseTo(13 + 4 / 50, 12);
  });
  it('cards: an Ace shown fixes the value at 14', () => {
    expect(fairValue(highCard, [card(14)])).toBe(14);
    expect(stdDev(highCard, [card(14)])).toBe(0);
  });
});

describe.each(MARKETS.map((m) => [m.name, m] as const))('%s', (_name, m) => {
  it('distributions sum to 1 at every reveal step', () => {
    const rng = createRng(11);
    for (let i = 0; i < 50; i++) {
      const items = m.generate(rng);
      for (let step = 0; step <= revealSteps(m); step++) {
        expect(totalProbability(m.distribution(revealedAt(m, items, step)))).toBeCloseTo(1, 10);
      }
    }
  });

  it('settles to the value implied by every item, and full reveal is exact', () => {
    const rng = createRng(12);
    for (let i = 0; i < 200; i++) {
      const items = m.generate(rng);
      expect(items).toHaveLength(m.itemCount);
      expect(fairValue(m, items)).toBeCloseTo(m.settle(items), 12);
      expect(stdDev(m, items)).toBeCloseTo(0, 12);
    }
  });

  it('100,000 simulated rounds average out to the fair value and its sd', () => {
    const rng = createRng(2026);
    const n = 100_000;
    const fair = fairValue(m, []);
    const sd = stdDev(m, []);
    let s = 0;
    let s2 = 0;
    // The fair value at each reveal step should also average to the starting fair value
    // (a martingale: on average, new information doesn't move the price).
    const stepSums = new Array<number>(revealSteps(m) + 1).fill(0);
    for (let i = 0; i < n; i++) {
      const items = m.generate(rng);
      const v = m.settle(items);
      s += v;
      s2 += v * v;
      if (i < 20_000) {
        for (let step = 1; step <= revealSteps(m); step++) {
          stepSums[step] = (stepSums[step] ?? 0) + fairValue(m, revealedAt(m, items, step));
        }
      }
    }
    const mean = s / n;
    const se = sd / Math.sqrt(n);
    expect(Math.abs(mean - fair)).toBeLessThan(4 * se);
    expect(Math.sqrt(s2 / n - mean * mean)).toBeCloseTo(sd, 1);
    for (let step = 1; step <= revealSteps(m); step++) {
      expect(Math.abs((stepSums[step] ?? 0) / 20_000 - fair)).toBeLessThan(4 * (sd / Math.sqrt(20_000)));
    }
  });

  it('reveals grow one step at a time and stop short of everything', () => {
    const items = m.generate(createRng(5));
    let prev = 0;
    for (let step = 0; step <= revealSteps(m); step++) {
      const r = revealedAt(m, items, step);
      expect(r).toEqual(items.slice(0, r.length));
      expect(r.length).toBeGreaterThanOrEqual(prev);
      prev = r.length;
    }
    expect(prev).toBeLessThan(m.itemCount);
  });
});

describe('cards', () => {
  it('are drawn without replacement and format as rank + suit', () => {
    const rng = createRng(9);
    for (let i = 0; i < 1000; i++) {
      const items = highCard.generate(rng);
      expect(new Set(items).size).toBe(3);
      for (const c of items) expect(c >= 0 && c < 52).toBe(true);
    }
    expect(highCard.formatItem(card(14, 1))).toBe('A♥');
    expect(highCard.formatItem(card(10, 0))).toBe('10♠');
  });
});
