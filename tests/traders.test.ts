import { describe, expect, it } from 'vitest';
import { createRng } from '../src/engine/rng.ts';
import {
  type Quote,
  arrive,
  informedTrader,
  noiseTradeProbability,
  noiseTrader,
} from '../src/engine/traders.ts';

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

const q = (bid: number, ask: number, size = 1): Quote => ({ bid, ask, size });

describe('noise traders', () => {
  it('trade more often against tighter quotes, clamped to [0.1, 0.9]', () => {
    expect(noiseTradeProbability(1, 4)).toBeCloseTo(0.75, 12);
    expect(noiseTradeProbability(2, 4)).toBeCloseTo(0.5, 12);
    expect(noiseTradeProbability(4, 4)).toBeCloseTo(0.1, 12);
    expect(noiseTradeProbability(0.2, 4)).toBeCloseTo(0.9, 12);
  });

  it('trade at that rate, buying and selling equally often', () => {
    const rng = createRng(1);
    const n = 50_000;
    let buys = 0;
    let sells = 0;
    for (let i = 0; i < n; i++) {
      const a = noiseTrader(rng, q(9, 10), 4); // width 1 → 0.75
      if (a === 'buy') buys++;
      if (a === 'sell') sells++;
    }
    expect((buys + sells) / n).toBeCloseTo(0.75, 2);
    expect(buys / (buys + sells)).toBeCloseTo(0.5, 1);
  });
});

describe('informed traders', () => {
  it('with sigma = 0, never trade when the true value is within edge of the quote', () => {
    const rng = createRng(2);
    const edge = 0.5;
    for (let v = 8.5; v <= 12.5; v += 0.25) {
      expect(informedTrader(rng, q(9, 12), v, 0, edge)).toBe('pass');
    }
  });

  it('with sigma = 0, trade in the right direction when the quote is wrong', () => {
    const rng = createRng(3);
    expect(informedTrader(rng, q(9, 12), 12.75, 0, 0.5)).toBe('buy');
    expect(informedTrader(rng, q(9, 12), 8.25, 0, 0.5)).toBe('sell');
  });

  it('with sigma > 0, trade at the normal-tail rate', () => {
    const rng = createRng(4);
    const [bid, ask, v, sigma, edge] = [9, 12, 11, 1.5, 0.5];
    const n = 50_000;
    let buys = 0;
    let sells = 0;
    for (let i = 0; i < n; i++) {
      const a = informedTrader(rng, q(bid, ask), v, sigma, edge);
      if (a === 'buy') buys++;
      if (a === 'sell') sells++;
    }
    const pBuy = 1 - phi((ask + edge - v) / sigma);
    const pSell = phi((bid - edge - v) / sigma);
    expect(buys / n).toBeCloseTo(pBuy, 2);
    expect(sells / n).toBeCloseTo(pSell, 2);
  });
});

describe('arrivals', () => {
  it('are noise traders with probability pNoise', () => {
    const rng = createRng(5);
    const n = 50_000;
    let noise = 0;
    for (let i = 0; i < n; i++) if (arrive(rng, 0.7) === 'noise') noise++;
    expect(noise / n).toBeCloseTo(0.7, 2);
  });
});
